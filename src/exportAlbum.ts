import type { AlbumPhoto } from './album'

const width = 960
const photoWidth = 736
const maxHeight = 8192
const paper = '#f7f1e5'
const ink = '#173d30'
const brass = '#aa8b54'
const serif = '"Songti SC", "STSong", "Noto Serif CJK SC", Georgia, serif'
const handwriting = '"Kaiti SC", "STKaiti", KaiTi, "Noto Serif CJK SC", serif'

function splitCaption(ctx: CanvasRenderingContext2D, caption: string): string[] {
  const rows: string[] = []
  for (const paragraph of caption.split(/\r?\n/)) {
    let line = ''
    for (const char of paragraph) {
      if (line && ctx.measureText(line + char).width > photoWidth - 20) {
        rows.push(line)
        line = ''
      }
      line += char
    }
    rows.push(line)
  }
  return rows
}

function postmark(ctx: CanvasRenderingContext2D) {
  ctx.save()
  ctx.translate(805, 94)
  ctx.rotate(0.12)
  ctx.strokeStyle = '#a75847'
  ctx.fillStyle = '#a75847'
  ctx.lineWidth = 2
  for (const radius of [43, 37]) {
    ctx.beginPath()
    ctx.arc(0, 0, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.textAlign = 'center'
  ctx.font = '13px Georgia, serif'
  ctx.fillText('DEC', 0, -8)
  ctx.font = 'italic 29px Georgia, serif'
  ctx.fillText('25', 0, 21)
  ctx.globalAlpha = 0.65
  for (const y of [-10, 2, 14]) {
    ctx.beginPath()
    ctx.moveTo(-105, y)
    ctx.bezierCurveTo(-86, y - 12, -77, y + 10, -58, y)
    ctx.bezierCurveTo(-50, y - 5, -46, y - 5, -39, y)
    ctx.stroke()
  }
  ctx.restore()
}

function decoration(ctx: CanvasRenderingContext2D, y: number) {
  ctx.fillStyle = brass
  ctx.beginPath()
  ctx.moveTo(width / 2, y - 6)
  ctx.lineTo(width / 2 + 4, y)
  ctx.lineTo(width / 2, y + 6)
  ctx.lineTo(width / 2 - 4, y)
  ctx.closePath()
  ctx.fill()
  ctx.fillRect(width / 2 - 59, y, 42, 1)
  ctx.fillRect(width / 2 + 17, y, 42, 1)
}

async function loadPhoto(source: string) {
  const image = new Image()
  image.src = source
  try {
    await image.decode()
    return image
  } catch {
    throw new Error('有一张照片没能打开，请检查图片后再保存。')
  }
}

function escaped(value: string) {
  return value.replace(/[&<>"']/g, char =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

// Large albums remain one portable file without relying on a huge mobile canvas.
function offlineAlbum(photos: AlbumPhoto[]) {
  const prints = photos.map(photo => `<figure><img src="${escaped(photo.src)}" alt="${escaped(photo.alt ?? '')}"><figcaption>${escaped(photo.caption)}</figcaption></figure>`).join('\n')
  return new Blob([`<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><title>冬日邮局 · 圣诞相册</title>
<style>*{box-sizing:border-box}body{max-width:760px;margin:auto;padding:28px clamp(16px,6vw,48px);background:#f7f1e5;color:#173d30;font:18px/1.65 Georgia,'Songti SC',serif}header{padding:15px 0;text-align:center;border-bottom:1px solid #aa8b54}small{color:#765e39}h1{font-weight:500;margin:7px}figure{margin:36px auto;padding:4% 4% 20px;background:#fffdf7;border:1px solid #dcd1bc}img{display:block;width:100%;height:auto}figcaption{padding-top:16px;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere}</style>
<header><small>冬日邮局 · 2026.12.25</small><h1>圣诞相册</h1></header><main>${prints}</main></html>`], { type: 'text/html;charset=utf-8' })
}

export async function renderAlbum(embedded: AlbumPhoto[]): Promise<{ blob: Blob; extension: 'jpg' | 'html' }> {
  const photos = [...embedded]
  const firstCard = photos.findIndex(photo => photo.id === 'taotao-postcard')
  if (firstCard > 0) photos.unshift(...photos.splice(firstCard, 1))
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('浏览器无法生成相册长图，请用 Safari 或 Chrome 打开。')
  ctx.font = '40px ' + handwriting
  const gap = 44
  const headerHeight = 238
  const prints = []
  let height = headerHeight + 62
  // Lay out the prints first so only one full-size image needs decoding at a time.
  for (const photo of photos) {
    let ratio = photo.ratio
    if (!ratio || ratio < 0 || !Number.isFinite(ratio)) {
      const image = await loadPhoto(photo.src)
      ratio = image.naturalWidth / image.naturalHeight
    }
    const imageHeight = Math.max(1, Math.round(photoWidth / ratio))
    const rows = photo.caption ? splitCaption(ctx, photo.caption) : []
    const frameHeight = 19 + imageHeight + 23 + 55 * rows.length + 20
    height += frameHeight + gap
    if (height > maxHeight) return { blob: offlineAlbum(photos), extension: 'html' }
    prints.push({ photo, imageHeight, frameHeight, rows })
  }

  canvas.width = width
  canvas.height = height
  ctx.fillStyle = paper
  ctx.fillRect(0, 0, width, height)
  ctx.strokeStyle = '#cbbd9e'
  ctx.strokeRect(20.5, 20.5, width - 41, height - 41)
  ctx.fillStyle = ink
  ctx.font = '44px ' + serif
  ctx.fillText('圣诞相册', 79, 122)
  ctx.fillStyle = '#705d43'
  ctx.font = '23px ' + serif
  ctx.fillText('冬日邮局  ·  2026.12.25', 80, 170)
  ctx.fillStyle = brass
  ctx.fillRect(80, 202, width - 160, 1)
  postmark(ctx)

  const left = (width - photoWidth) / 2
  let y = headerHeight
  for (const { photo, imageHeight, frameHeight, rows } of prints) {
    const image = await loadPhoto(photo.src)
    ctx.fillStyle = '#ded5c2'
    ctx.fillRect(left - 15, y + 4, photoWidth + 36, frameHeight)
    ctx.fillStyle = '#fffdf7'
    ctx.fillRect(left - 18, y, photoWidth + 36, frameHeight)
    ctx.strokeStyle = '#c9bea7'
    ctx.strokeRect(left - 17.5, y + .5, photoWidth + 35, frameHeight - 1)
    ctx.drawImage(image, left, y + 19, photoWidth, imageHeight)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.font = '40px ' + handwriting
    ctx.fillStyle = ink
    rows.forEach((line, j) => ctx.fillText(line, width / 2, y + 19 + imageHeight + 48 + j * 55))
    y += frameHeight + gap
  }
  decoration(ctx, y + 10)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', .92))
  // Release the backing bitmap, which can otherwise outlive a repeated export on iOS.
  canvas.width = canvas.height = 1
  if (!blob) return { blob: offlineAlbum(photos), extension: 'html' }
  return { blob, extension: 'jpg' }
}
