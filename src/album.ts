import { useCallback, useEffect, useMemo, useState } from 'react'

export type AlbumPhoto = { id: string; src: string; caption: string; alt?: string }
type Overrides = Record<string, Pick<AlbumPhoto, 'src' | 'caption'>>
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
  ['parcel', '这一份，偷偷给你留的。'],
  ['forest', '明年还想和你一起踩新雪。'],
].map(([id, caption]): AlbumPhoto => ({ id, src: resolvePhotoSource('photos/' + id + '.jpg'), caption }))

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
      return [[id, { src: resolvePhotoSource(entry.src), caption: entry.caption.slice(0, 80) }]]
    }))
  } catch {
    return {}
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

  const photos = useMemo(() => basePhotos.map(photo => {
    const edit = Object.hasOwn(overrides, photo.id) ? overrides[photo.id] : null
    if (!edit) return photo
    return { ...photo, ...edit, alt: edit.src === photo.src ? photo.alt : undefined }
  }), [basePhotos, overrides])
  const updatePhoto = useCallback((id: string, src: string, caption: string) => {
    const next = { ...overrides, ...readOverrides(), [id]: { src: resolvePhotoSource(src), caption: caption.trim().slice(0, 80) } }
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      throw new Error('浏览器存储空间不足或已被关闭，请换用较小的照片或允许本地存储后再保存。')
    }
    setOverrides(next)
  }, [overrides])

  async function exportAlbum() {
    const embedded = await Promise.all(photos.map(async photo => {
      if (embeddedPhoto.test(photo.src)) return photo
      const response = await fetch(photo.src)
      if (!response.ok) throw new Error('有一张照片没能读到，请再试一次。')
      return { ...photo, src: await readDataUrl(await response.blob()) }
    }))
    const download = document.createElement('a')
    const href = URL.createObjectURL(new Blob([JSON.stringify({ photos: embedded })], { type: 'application/json' }))
    download.href = href
    download.download = 'christmas-album.json'
    document.body.append(download)
    download.click()
    download.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
  }

  return { photos, updatePhoto, exportAlbum }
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
