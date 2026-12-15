// File-only import. No live audio graph, playback or microphone permission needed.
const MAX_SECONDS = 600
const MiB = 1024 * 1024
const tooLong = '录音超过 10 分钟了，请剪短后再选。'
const tooLarge = '这段录音太大了，请先剪短或转成 M4A 再试。'
const unsupported = '手机没能解码这段录音，请换成 M4A、MP3 或 WAV 文件再试。'

async function read(blob) {
  try {
    if (blob.arrayBuffer) return await blob.arrayBuffer()
    return await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(reader.result)
      reader.onerror = reader.onabort = reject
      reader.readAsArrayBuffer(blob)
    })
  } catch {
    throw new Error('无法读取这段录音，请先保存到手机，再重新选择。')
  }
}

// Native decoders allocate all channels at once. Reject long compressed files
// before decoding when the WebView can supply metadata without playing them.
async function durationOf(file) {
  if (typeof Audio !== 'function' || !globalThis.URL?.createObjectURL) return 0
  const audio = new Audio()
  const url = URL.createObjectURL(file)
  let timer
  try {
    return await new Promise(resolve => {
      audio.preload = 'metadata'
      audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0)
      audio.onerror = () => resolve(0)
      // Some iOS WebViews skip metadata loading until a play gesture.
      timer = setTimeout(() => resolve(0), 2000)
      audio.src = url
    })
  } finally {
    clearTimeout(timer)
    audio.onloadedmetadata = audio.onerror = null
    audio.removeAttribute('src')
    URL.revokeObjectURL(url)
  }
}

function mono(buffer, duration) {
  const { sampleRate, numberOfChannels } = buffer
  let length = buffer.length
  if (!length || !numberOfChannels || !sampleRate) throw new Error('这段录音里没有可用的声音。')
  if (length > sampleRate * MAX_SECONDS) {
    // WebKit can expose AAC padding outside the container's 10:00 timeline.
    if (!duration || duration > MAX_SECONDS || length > sampleRate * (MAX_SECONDS + 0.1)) throw new Error(tooLong)
    length = sampleRate * MAX_SECONDS
  }
  // The decoded AudioBuffer is private to this import. Reuse channel zero
  // rather than allocating a third full-length channel for stereo recordings.
  const channels = Array.from({ length: numberOfChannels }, (_, i) => buffer.getChannelData(i))
  const samples = channels[0].subarray(0, length)
  for (let i = 0; i < length; i++) {
    let sum = samples[i]
    for (let ch = 1; ch < numberOfChannels; ch++) sum += channels[ch][i]
    samples[i] = Math.max(-1, Math.min(1, sum / numberOfChannels)) || 0
  }
  return { samples, sampleRate }
}

async function decode(file) {
  if (file.size > 64 * MiB) throw new Error(tooLarge)
  const duration = await durationOf(file).catch(() => 0)
  if (duration > MAX_SECONDS + 0.1) throw new Error(tooLong)
  const data = await read(file)
  const Offline = globalThis.OfflineAudioContext || globalThis.webkitOfflineAudioContext
  const Live = globalThis.AudioContext || globalThis.webkitAudioContext
  let context, timer, decoded
  try {
    if (Offline) {
      try { context = new Offline(1, 1, 48000) } catch { /* legacy WebViews */ }
    }
    if (!context && Live) context = new Live()
    if (!context) throw new Error()
    decoded = await new Promise((resolve, reject) => {
      timer = setTimeout(reject, 45000)
      // Older WebKit accepts callbacks only. Handle both return conventions.
      context.decodeAudioData(data, resolve, reject)?.then(resolve, reject)
    })
  } catch {
    throw new Error(unsupported)
  } finally {
    clearTimeout(timer)
    try { await context?.close?.() } catch { /* offline contexts have no close */ }
  }
  return mono(decoded, duration)
}

// PCM WAV is common for system recordings. Reading it in blocks also works
// without Web Audio and avoids a second full-size 10-minute stereo buffer.
function waveInfo(header, fileSize) {
  const v = new DataView(header)
  if (v.byteLength < 12 || v.getUint32(0) !== 0x52494646 || v.getUint32(8) !== 0x57415645) return
  let format, channels, rate, stride, bits
  for (let p = 12; p + 8 <= v.byteLength;) {
    const tag = v.getUint32(p), size = v.getUint32(p + 4, true)
    p += 8
    if (tag === 0x666d7420 && size >= 16 && p + size <= v.byteLength) { // fmt
      format = v.getUint16(p, true)
      channels = v.getUint16(p + 2, true)
      rate = v.getUint32(p + 4, true)
      stride = v.getUint16(p + 12, true)
      bits = v.getUint16(p + 14, true)
      if (format === 0xfffe && size >= 40) format = v.getUint16(p + 24, true)
    }
    if (tag === 0x64617461 && format) { // data
      if (channels < 1 || channels > 8 || !stride || stride !== channels * bits / 8) return
      if (!(format === 1 && [8, 16, 24, 32].includes(bits)) && !(format === 3 && bits === 32)) return
      if (rate < 8000 || rate > 48000) return
      const bytes = size === 0xffffffff ? fileSize - p : size
      if (!bytes || p + bytes > fileSize || bytes % stride) throw new Error('这段 WAV 录音不完整，请重新选择。')
      const frames = bytes / stride
      if (frames > MAX_SECONDS * rate) throw new Error(tooLong)
      return { offset: p, frames, stride, bits, format, channels, sampleRate: rate }
    }
    p += size + (size & 1)
  }
}

async function readWave(file, { offset, frames, stride, bits, format, channels, sampleRate }) {
  const samples = new Float32Array(frames)
  const block = Math.floor(MiB / stride)
  const value = format === 3 ? (v, p) => v.getFloat32(p, true)
    : bits === 8 ? (v, p) => (v.getUint8(p) - 128) / 128
    : bits === 16 ? (v, p) => v.getInt16(p, true) / 32768
    : bits === 24 ? (v, p) => (v.getUint16(p, true) + v.getInt8(p + 2) * 65536) / 8388608
    : (v, p) => v.getInt32(p, true) / 2147483648
  for (let i = 0; i < frames; i += block) {
    const count = Math.min(block, frames - i)
    const start = offset + i * stride
    const view = new DataView(await read(file.slice(start, start + count * stride)))
    if (view.byteLength !== count * stride) throw new Error('这段 WAV 录音不完整，请重新选择。')
    for (let j = 0; j < count; j++) {
      let sum = 0
      for (let c = 0; c < channels; c++) sum += value(view, j * stride + c * bits / 8)
      samples[i + j] = Math.max(-1, Math.min(1, sum / channels)) || 0
    }
  }
  return { samples, sampleRate }
}

export async function importVoice(file) {
  if (!file?.size || !file.slice) throw new Error('没有读到录音，请选一个有声音的文件。')
  if (file.size > 256 * MiB) throw new Error(tooLarge)
  try {
    const info = waveInfo(await read(file.slice(0, 65536)), file.size)
    return info ? await readWave(file, info) : await decode(file)
  } catch (error) {
    if (/[\u4e00-\u9fff]/.test(error?.message)) throw error
    throw new Error('无法处理这段录音，请换一段短些的录音再试。')
  }
}
