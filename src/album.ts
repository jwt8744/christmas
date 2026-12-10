import { useCallback, useEffect, useMemo, useState } from 'react'
import { renderAlbum } from './exportAlbum'

export type AlbumPhoto = { id: string; src: string; caption: string; alt?: string }
type Overrides = Record<string, Pick<AlbumPhoto, 'src' | 'caption' | 'alt'> & { imported?: boolean }>
const albumUrl = new URL(import.meta.env.BASE_URL + 'christmas-album.json', document.baseURI)
const storageKey = 'christmas.polaroids.v1:' + albumUrl.pathname
const embeddedPhoto = /^data:image\/(?:jpeg|png|webp);base64,[\da-z+/=]+$/i

function resolvePhotoSource(source: string): string {
  if (embeddedPhoto.test(source)) return source
  const url = new URL(source, albumUrl)
  if (url.origin !== albumUrl.origin || !['http:', 'https:'].includes(url.protocol)) {
    throw new Error('照片需要和网页放在同一个站点。')
  }
  return url.href
}

const defaults = [
  ['cottage', '雪下得再大，也有人给你留着灯。'],
  ['cocoa', '再坐一会儿吧，可可还热着。'],
  ['postbox', '要是雪花也能寄信，就好啦。'],
  ['taotao-postcard', '我们的第一个圣诞', '涛涛的圣诞明信片：宝宝，这是我们一起过的第一个圣诞！爱你～　涛涛'],
  ['parcel', '这一份，偷偷给你留的。'],
  ['forest', '明年还想和你一起踩新雪。'],
].map(([id, caption, alt]): AlbumPhoto => ({ id, src: resolvePhotoSource('photos/' + id + '.jpg'), caption, alt }))

function parseAlbum(json: unknown): AlbumPhoto[] {
  if (!json || typeof json !== 'object' || !('photos' in json) || !Array.isArray(json.photos)) {
    throw new Error('相册格式有误。')
  }
  const seen = new Set<string>()
  const photos = json.photos.map((photo): AlbumPhoto => {
    if (!photo || typeof photo.id !== 'string' || !/^[\w-]{1,64}$/.test(photo.id) || seen.has(photo.id) ||
        typeof photo.caption !== 'string' || typeof photo.src !== 'string') {
      throw new Error('相册里的照片格式有误。')
    }
    seen.add(photo.id)
    return { id: photo.id, src: resolvePhotoSource(photo.src), caption: photo.caption.slice(0, 80), alt: typeof photo.alt === 'string' ? photo.alt : undefined }
  })
  if (!photos.length) throw new Error('相册空了。')
  return photos
}

function readOverrides(): Overrides {
  try {
    const raw = JSON.parse(localStorage.getItem(storageKey) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(Object.entries(raw).flatMap(([id, entry]) => {
      if (!entry || typeof entry !== 'object' || !('src' in entry) || typeof entry.src !== 'string' ||
          !('caption' in entry) || typeof entry.caption !== 'string') return []
      return [[id, { src: resolvePhotoSource(entry.src), caption: entry.caption.slice(0, 80),
        alt: 'alt' in entry && typeof entry.alt === 'string' ? entry.alt : undefined,
        imported: 'imported' in entry && entry.imported === true }]]
    }))
  } catch {
    return {}
  }
}

function saveOverrides(next: Overrides) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next))
  } catch {
    throw new Error('浏览器存储空间不足或已被关闭，请换用较小的照片或允许本地存储后再保存。')
  }
}

function readDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('没能读取这张照片，请重新选择。'))
    reader.readAsDataURL(blob)
  })
}

export function useAlbum() {
  const [basePhotos, setBasePhotos] = useState(defaults)
  const [overrides, setOverrides] = useState(readOverrides)
  useEffect(() => {
    const controller = new AbortController()
    fetch(albumUrl, { signal: controller.signal, cache: 'no-cache' })
      .then(response => {
        if (!response.ok) throw new Error('相册未找到')
        return response.json()
      })
      .then(value => setBasePhotos(parseAlbum(value)))
      .catch(() => { /* A failed fetch leaves the bundled album available. */ })
    return () => controller.abort()
  }, [])

  const photos = useMemo(() => {
    const resolved = basePhotos.map(photo => {
      const edit = Object.hasOwn(overrides, photo.id) ? overrides[photo.id] : null
      if (!edit) return photo
      return { ...photo, src: edit.src, caption: edit.caption, alt: edit.alt ?? (edit.src === photo.src ? photo.alt : undefined) }
    })
    const ids = new Set(basePhotos.map(photo => photo.id))
    for (const [id, edit] of Object.entries(overrides)) {
      if (edit.imported && !ids.has(id)) resolved.push({ id, src: edit.src, caption: edit.caption, alt: edit.alt })
    }
    return resolved
  }, [basePhotos, overrides])
  const updatePhoto = useCallback((id: string, src: string, caption: string) => {
    const next = { ...overrides, ...readOverrides() }
    const previous = Object.hasOwn(next, id) ? next[id] : undefined
    next[id] = { src: resolvePhotoSource(src), caption: caption.trim().slice(0, 80), imported: previous?.imported, alt: previous?.src === src ? previous.alt : undefined }
    saveOverrides(next)
    setOverrides(next)
  }, [overrides])

  async function importAlbum(file: File) {
    let input: unknown
    try {
      input = JSON.parse((await file.text()).replace(/^\uFEFF/, ''))
    } catch {
      throw new Error('请选之前导出的 christmas-album.json 备份。')
    }
    const imported = parseAlbum(input)
    const next: Overrides = Object.assign(Object.create(null), overrides, readOverrides())
    for (const photo of imported) {
      if (!embeddedPhoto.test(photo.src)) throw new Error('请选择包含照片的 JSON 备份。')
      const check = new Image()
      check.src = photo.src
      try { await check.decode() } catch { throw new Error('备份里有一张无法打开的照片。') }
      next[photo.id] = { src: photo.src, caption: photo.caption, alt: photo.alt, imported: true }
    }
    saveOverrides(next)
    setOverrides(next)
  }

  async function exportAlbum(format: 'photo' | 'json' = 'photo') {
    const embedded = await Promise.all(photos.map(async photo => {
      if (embeddedPhoto.test(photo.src)) return photo
      const response = await fetch(photo.src)
      if (!response.ok) throw new Error('有一张照片没能读到，请再试一次。')
      const src = await readDataUrl(await response.blob())
      if (!embeddedPhoto.test(src)) throw new Error('有一张图片格式不受支持，请换成 JPG、PNG 或 WebP。')
      return { ...photo, src }
    }))
    const download = document.createElement('a')
    const result = format === 'json'
      ? { blob: new Blob([JSON.stringify({ photos: embedded })], { type: 'application/json' }), extension: 'json' as const }
      : await renderAlbum(embedded)
    const href = URL.createObjectURL(result.blob)
    download.href = href
    download.download = result.extension === 'json' ? 'christmas-album.json' : '冬日邮局-圣诞相册.' + result.extension
    document.body.append(download)
    download.click()
    download.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
    return result
  }

  return { photos, updatePhoto, exportAlbum, importAlbum }
}

export async function preparePhoto(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('请选择一张照片。')
  if (file.size > 25 * 1024 * 1024) throw new Error('照片太大了，请选择 25 MB 以内的图片。')
  const image = new Image()
  const objectUrl = URL.createObjectURL(file)
  try {
    image.src = objectUrl
    await image.decode()
    const canvas = document.createElement('canvas')
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    const size = Math.min(800, side)
    canvas.width = canvas.height = size
    const context = canvas.getContext('2d')
    if (!context || !size) throw new Error('图片无法解码。')
    context.fillStyle = '#f5ecdd'
    context.fillRect(0, 0, size, size)
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, size, size)
    return canvas.toDataURL('image/jpeg', 0.80)
  } catch {
    throw new Error('浏览器暂时打不开这张照片，请换一张 JPG、PNG 或 WebP 图片。')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
