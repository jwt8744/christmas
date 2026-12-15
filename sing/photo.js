const formats = {
  auto: { label: '原图比例' },
  wide: { label: '横屏 16:9', ratio: 16 / 9 },
  tall: { label: '竖屏 9:16', ratio: 9 / 16 },
  square: { label: '方形 1:1', ratio: 1 },
}
const clamp = value => Math.max(0, Math.min(1, value))
const even = value => Math.round(value / 2) * 2
const createCanvas = () => document.createElement('canvas')

function release(source) {
  if (!source) return
  if (source.close) source.close()
  else source.width = source.height = 1
}

// Freeze one frame and discard the original full-size phone photograph. Keep
// enough detail to change crops later without holding a raw 48 MP image.
async function readPhoto(file) {
  if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name)) throw new Error()
  const url = URL.createObjectURL(file)
  const img = new Image()
  try {
    await new Promise((resolve, reject) => {
      img.onload = resolve
      img.onerror = reject
      img.src = url
    })
    const w = img.naturalWidth, h = img.naturalHeight
    if (!w || !h) throw new Error()
    const scale = Math.min(1, 4096 / Math.max(w, h), Math.sqrt(5000000 / (w * h)))
    const width = Math.max(1, Math.round(w * scale))
    const height = Math.max(1, Math.round(h * scale))
    if (window.createImageBitmap) {
      try {
        const bitmap = await createImageBitmap(file, {
          imageOrientation: 'from-image', resizeWidth: width, resizeHeight: height, resizeQuality: 'high',
        })
        if (bitmap.width === width && bitmap.height === height) return bitmap
        bitmap.close()
      } catch {
        // Mobile Safari and some Android WebViews only support the image path.
      }
    }
    const surface = createCanvas()
    surface.width = width
    surface.height = height
    const ctx = surface.getContext('2d')
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, height)
    return surface
  } finally {
    img.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

// Use one layout for the square sleeve's image, the draggable preview and MP4.
// Offsets are fractions of the *available travel*, independent of screen size.
function draw(canvas, source, frame, limit = 1920) {
  const { width: w, height: h } = source
  const original = w / h
  const ratio = formats[frame.shape].ratio ?? Math.max(1 / 2.4, Math.min(2.4, original))
  const height = Math.min(1080 / Math.min(1, ratio), limit / Math.max(1, ratio))
  const W = even(height * ratio), H = even(height)
  if (canvas.width !== W) canvas.width = W
  if (canvas.height !== H) canvas.height = H
  const ctx = canvas.getContext('2d', { alpha: false })
  if (!ctx) throw new Error('无法生成画面，请关闭其他页面后重试。')
  const contain = frame.shape === 'auto'
  const padded = contain && (original > 2.4 || original < 1 / 2.4)
  ctx.fillStyle = padded ? '#191817' : '#faf8f3'
  ctx.fillRect(0, 0, W, H)
  ctx.imageSmoothingQuality = 'high'
  if (contain) {
    const scale = Math.min(W / w, H / h)
    const sw = padded ? Math.max(1, Math.round(w * scale)) : W
    const sh = padded ? Math.max(1, Math.round(h * scale)) : H
    ctx.drawImage(source, Math.floor((W - sw) / 2), Math.floor((H - sh) / 2), sw, sh)
    return { padded, x: 0, y: 0 }
  }
  const sw = Math.min(w, h * ratio), sh = Math.min(h, w / ratio)
  ctx.drawImage(source, (w - sw) * frame.x, (h - sh) * frame.y, sw, sh, 0, 0, W, H)
  return { x: (w - sw) / sw, y: (h - sh) / sh }
}

export function initPhoto({ onError, onBusy, onShape, onFrameChange = () => {} }) {
  const byId = id => document.getElementById(id)
  const fileInput = byId('imageFile'), choose = byId('choose'), photo = byId('photo')
  const ratio = byId('ratio'), crop = byId('crop'), note = byId('cropNote')
  const buttons = document.querySelectorAll('#formats [data-shape]')
  let source, draft, travel, drag, busy = false
  let selected = { shape: 'auto', x: 0.5, y: 0.5 }
  let personal = false

  // The built-in picture is already visible in the first response. An
  // optional higher-resolution copy should never delay a recording, replace
  // a chosen photo or change an export which is already under way.
  if (photo.dataset.hd) {
    setTimeout(async () => {
      if (personal || busy) return
      const full = new Image()
      full.fetchPriority = 'low'
      full.src = photo.dataset.hd
      try { await full.decode() } catch { return }
      if (personal || busy || ratio.open ||
          !['idle','opening','counting','recording','paused'].includes(document.body.dataset.stage)) return
      const original = createCanvas()
      original.width = full.naturalWidth
      original.height = full.naturalHeight
      const ctx = original.getContext('2d')
      if (!ctx) return
      ctx.drawImage(full,0,0)
      release(source)
      source = original
      if (selected.shape === 'auto') photo.src = full.src
      onFrameChange()
    }, 350)
  }

  async function ensureSource() {
    if (source) return
    let timer
    try {
      await Promise.race([
        photo.decode(),
        new Promise((_,reject) => { timer = setTimeout(reject,12000) })
      ])
      if (source) return
      const original = createCanvas()
      original.width = photo.naturalWidth
      original.height = photo.naturalHeight
      original.getContext('2d').drawImage(photo, 0, 0)
      source = original
    } catch {
      if (source) return
      throw new Error('晚霞还没加载好，请检查网络后重试。')
    } finally { clearTimeout(timer) }
  }

  function thumbnail(image, frame) {
    const thumb = createCanvas()
    draw(thumb, image, frame, 800)
    const url = thumb.toDataURL('image/jpeg', 0.93)
    release(thumb)
    if (url === 'data:,') throw new Error('照片读取失败，请换一张试试。')
    return url
  }

  choose.addEventListener('click', () => { if (!busy) fileInput.click() })
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0]
    fileInput.value = ''
    if (!file || busy) return
    onBusy(busy = true)
    let next
    try {
      next = await readPhoto(file)
      const frame = { shape: selected.shape, x: 0.5, y: 0.5 }
      photo.src = thumbnail(next, frame)
      photo.alt = '已选择的照片'
      selected = frame
      release(source)
      source = next
      personal = true
      onFrameChange()
      choose.setAttribute('aria-label', '更换照片')
      byId('chooseText').textContent = '更换照片'
    } catch {
      release(next)
      onError('这张照片读不了，请换一张 JPG、PNG 或 WebP 照片试试。')
    } finally {
      onBusy(busy = false)
    }
  })

  function preview() {
    travel = draw(crop, source, draft, 864)
    const movable = travel.x || travel.y
    crop.tabIndex = movable ? 0 : -1
    crop.style.cursor = movable ? 'grab' : 'default'
    crop.setAttribute('aria-label', movable ? '拖动画面或用方向键调整取景' : '视频画面预览')
    note.textContent = travel.padded ? '长图会留边，保留整张照片' :
      movable ? (travel.x ? '左右拖动照片，调整取景' : '上下拖动照片，调整取景') : '保留整张照片'
    for (const button of buttons) {
      button.setAttribute('aria-pressed', String(button.dataset.shape === draft.shape))
    }
  }

  async function openRatio() {
    if (busy || ratio.open) return
    onBusy(busy = true)
    try {
      await ensureSource()
      draft = { ...selected }
      preview()
      ratio.showModal()
    } catch (error) {
      onError(error.message)
    } finally {
      onBusy(busy = false)
    }
  }

  for (const button of buttons) button.addEventListener('click', () => {
    draft.shape = button.dataset.shape
    preview()
  })

  crop.addEventListener('pointerdown', event => {
    if (!event.isPrimary || event.button !== 0 || !(travel.x || travel.y)) return
    const rect = crop.getBoundingClientRect()
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: { ...draft },
      dx: rect.width * travel.x, dy: rect.height * travel.y }
    crop.setPointerCapture(event.pointerId)
    crop.style.cursor = 'grabbing'
  })
  crop.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return
    if (drag.dx) draft.x = clamp(drag.start.x + (drag.x - event.clientX) / drag.dx)
    if (drag.dy) draft.y = clamp(drag.start.y + (drag.y - event.clientY) / drag.dy)
    draw(crop, source, draft, 864)
  })
  crop.addEventListener('lostpointercapture', () => {
    drag = null
    crop.style.cursor = 'grab'
  })
  crop.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return
    event.preventDefault()
    if (travel.x && event.key === 'ArrowLeft') draft.x = clamp(draft.x + 0.05)
    if (travel.x && event.key === 'ArrowRight') draft.x = clamp(draft.x - 0.05)
    if (travel.y && event.key === 'ArrowUp') draft.y = clamp(draft.y + 0.05)
    if (travel.y && event.key === 'ArrowDown') draft.y = clamp(draft.y - 0.05)
    draw(crop, source, draft, 864)
  })
  byId('setRatio').addEventListener('click', () => {
    try {
      photo.src = thumbnail(source, draft)
      selected = { ...draft }
      onFrameChange()
      ratio.close()
      onShape(formats[selected.shape].label)
    } catch {
      onError('画面设置失败，请重试。')
    }
  })
  ratio.addEventListener('close', () => {
    drag = null
    release(crop)
  })

  async function getCanvas() {
    await ensureSource()
    const canvas = createCanvas()
    draw(canvas, source, selected)
    return canvas
  }

  return { openRatio, getCanvas }
}
