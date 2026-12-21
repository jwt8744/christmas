import { gunzipSync } from 'fflate'

type Part = { hash: string; size: number }
declare const __HAND_PACKS__: Record<'model' | 'simd' | 'scalar', Part[]>

// Also keep completed parts during a retry in WebViews with storage disabled.
const ready = new Map<string, Uint8Array<ArrayBuffer>>()

function checkCancelled(signal: AbortSignal) {
  if (signal.aborted) throw new DOMException('Cancelled', 'AbortError')
}

async function download(part: Part, signal: AbortSignal, report: (n: number) => void) {
  const cached = ready.get(part.hash)
  if (cached) return cached
  const url = import.meta.env.BASE_URL + 'hand/' + part.hash + '.bin'
  for (let attempt = 0; ; attempt++) {
    checkCancelled(signal)
    const request = new AbortController()
    const abort = () => request.abort()
    signal.addEventListener('abort', abort, { once: true })
    // Slow connections get as long as needed while bytes keep arriving.
    let timer: number
    const reset = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(abort, 25000)
    }
    reset()
    try {
      const response = await fetch(url, {
        signal: request.signal, cache: attempt ? 'reload' : 'force-cache',
      })
      if (!response.ok) throw new Error('Missing hand data')
      const reader = response.body?.getReader?.()
      const data = reader ? new Uint8Array(part.size) : new Uint8Array(await response.arrayBuffer())
      let offset = reader ? 0 : data.length
      if (reader) {
        while (true) {
          const { value, done } = await reader.read()
          if (done) break
          data.set(value, offset)
          offset += value.length
          report(offset)
          reset()
        }
      }
      if (offset !== part.size) throw new Error('Incomplete hand data')
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data))
      if (Array.from(digest, n => n.toString(16).padStart(2, '0')).join('') !== part.hash) {
        throw new Error('Invalid hand data')
      }
      checkCancelled(signal)
      ready.set(part.hash, data)
      return data
    } catch (error) {
      abort()
      if (signal.aborted || attempt >= 2) throw error
    } finally {
      window.clearTimeout(timer!)
      signal.removeEventListener('abort', abort)
    }
  }
}

const byteCount = (parts: Part[]) => parts.reduce((total, part) => total + part.size, 0)

function unpack(parts: Part[]) {
  const packed = new Uint8Array(byteCount(parts))
  let offset = 0
  for (const part of parts) {
    packed.set(ready.get(part.hash)!, offset)
    offset += part.size
  }
  return gunzipSync(packed)
}

export async function loadHandAssets(simd: boolean, signal: AbortSignal, progress: (percent: number) => void) {
  const { model } = __HAND_PACKS__
  const wasm = simd ? __HAND_PACKS__.simd : __HAND_PACKS__.scalar
  const parts = [...wasm, ...model]
  const total = byteCount(parts)
  const group = new AbortController()
  const abort = () => group.abort()
  let next = 0, received = 0, percent = -1
  const worker = async () => {
    while (next < parts.length) {
      checkCancelled(group.signal)
      const part = parts[next++]
      let previous = 0
      const report = (count: number) => {
        if (count <= previous || group.signal.aborted) return
        received += count - previous
        previous = count
        const value = Math.min(99, Math.floor(received * 100 / total))
        if (value > percent) progress(percent = value)
      }
      await download(part, group.signal, report)
      report(part.size)
    }
  }
  checkCancelled(signal)
  signal.addEventListener('abort', abort, { once: true })
  try {
    await Promise.all([worker(), worker(), worker()])
    checkCancelled(signal)
    progress(100)
    return { model: unpack(model), wasm: unpack(wasm) }
  } finally {
    abort()
    signal.removeEventListener('abort', abort)
  }
}
