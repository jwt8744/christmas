import { useEffect, useState } from 'react'
import { renderAlbum } from './exportAlbum'

export type AlbumPhoto = { id: string; src: string; caption: string; alt: string; ratio: number }

const postcard: AlbumPhoto = {
  id: 'taotao-postcard',
  src: import.meta.env.BASE_URL + 'photos/taotao-postcard.jpg?v=wenkai',
  caption: '我们的第一个圣诞',
  alt: '涛涛的圣诞明信片：宝宝，这是我们一起过的第一个圣诞！爱你～　涛涛',
  ratio: 1,
}

type AlbumStatus = 'loading' | 'ready' | 'invalid' | 'error'

// Only the digest is used in the request. The key stays in the link fragment.
async function openGift(keyText: string, signal: AbortSignal): Promise<AlbumPhoto[]> {
  const base64 = keyText.replaceAll('-', '+').replaceAll('_', '/') + '='
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  const id = Array.from(digest, byte => byte.toString(16).padStart(2, '0')).join('')
  const response = await fetch(import.meta.env.BASE_URL + 'albums/' + id + '.bin', { signal })
  if (!response.ok) throw new Error('相册未加载')
  const sealed = new Uint8Array(await response.arrayBuffer())
  const key = await crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['decrypt'])
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.subarray(0, 12) }, key, sealed.subarray(12))
  const { photos } = JSON.parse(new TextDecoder().decode(plain)) as { photos: AlbumPhoto[] }
  if (!Array.isArray(photos) || !photos.length || photos.some(photo =>
    !photo.src.startsWith('data:image/webp;base64,') || !(photo.ratio > 0)
  )) throw new Error('相册格式有误')
  return [postcard, ...photos]
}

async function embedPhoto(photo: AlbumPhoto): Promise<AlbumPhoto> {
  if (photo.src.startsWith('data:')) return photo
  const response = await fetch(photo.src)
  if (!response.ok) throw new Error('明信片没能加载，请再试一次。')
  const blob = await response.blob()
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('明信片没能读到，请再试一次。'))
    reader.readAsDataURL(blob)
  })
  return { ...photo, src }
}

export function useAlbum() {
  const key = new URLSearchParams(location.hash.slice(1)).get('g')
  const [photos, setPhotos] = useState([postcard])
  const [attempt, setAttempt] = useState(0)
  const [status, setStatus] = useState<AlbumStatus>(key === null ? 'ready' : 'loading')
  useEffect(() => {
    if (key === null) return
    if (!/^[a-zA-Z0-9_-]{43}$/.test(key)) {
      setStatus('invalid')
      return
    }
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 30000)
    let active = true
    openGift(key, controller.signal).then(album => {
      if (!active) return
      setPhotos(album)
      setStatus('ready')
    }).catch(() => {
      if (active) setStatus('error')
    }).finally(() => window.clearTimeout(timeout))
    return () => {
      active = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [key, attempt])

  function retry() {
    setStatus('loading')
    setAttempt(value => value + 1)
  }

  async function exportAlbum() {
    const result = await renderAlbum(await Promise.all(photos.map(embedPhoto)))
    const href = URL.createObjectURL(result.blob)
    const download = document.createElement('a')
    download.href = href
    download.download = '冬日邮局-圣诞相册.' + result.extension
    document.body.append(download)
    download.click()
    download.remove()
    window.setTimeout(() => URL.revokeObjectURL(href), 60_000)
    return result
  }

  return { photos, exportAlbum, status, retry }
}
