import { ArrayBufferTarget, Muxer } from './vendor/muxer.js'

const FPS = 24
const AAC_WORKER = new URL('./vendor/aac.js', import.meta.url)
const MOVIE_WORKER = new URL('./vendor/movie-worker.js', import.meta.url)
const COVER_WORKER = new URL('./vendor/cover-worker.js?v=2', import.meta.url)

/**
 * Snapshot the pixels now so the caller can release its full-size canvas.
 * Cache this Promise by photo + crop revision, never by dimensions alone.
 */
export async function prepareCover(canvas, onProgress = () => {}) {
  const { width, height } = canvas
  if (!width || !height || width % 2 || height % 2) throw new Error('封面尺寸不正确。')
  onProgress(0, '正在读取照片')
  const rgba = canvas.getContext('2d').getImageData(0, 0, width, height).data
  onProgress(0.15, '正在加载封面编码器')
  const worker = new Worker(COVER_WORKER)
  let timer
  const cover = await new Promise((resolve, reject) => {
    function timeout(message) {
      clearTimeout(timer)
      timer = setTimeout(() => reject(new Error(message)), 15000)
    }
    timeout('封面编码器加载超时，请检查网络后重试，或先保存原声。')
    worker.onerror = worker.onmessageerror = () => reject(new Error('封面编码器加载失败，请检查网络后重试。'))
    worker.onmessage = ({ data }) => {
      if (data.type === 'progress') {
        timeout('封面处理超时，可以重新合成或先保存原声。')
        onProgress(data.ratio, data.text)
      } else if (data.error) reject(new Error(data.error))
      else {
        try {
          resolve(data.type === 'avc' ?
            {key: data.key, description: withColorInfo(data.description)} : readCover(data))
        } catch (error) {
          reject(error)
        }
      }
    }
    worker.postMessage({ width, height, rgba, protocol: 2 }, [rgba.buffer])
  }).finally(() => {
    clearTimeout(timer)
    worker.terminate()
  })
  onProgress(1, '封面已就绪')
  return { width, height, ...cover }
}

// Read the two payloads from our own single-frame encoder output. Search for
// avcC only in moov, never in the much larger arbitrary compressed image.
function readCover(file) {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength)
  let key, description
  for (let i = 0; i + 8 <= file.length;) {
    const size = view.getUint32(i)
    if (size < 8 || size > file.length - i) break
    const type = view.getUint32(i + 4)
    if (type === 0x6d646174) key = file.subarray(i + 8, i + size) // mdat
    if (type === 0x6d6f6f76) { // moov
      for (let j = i + 8; j + 8 < i + size; j++) {
        if (view.getUint32(j + 4) !== 0x61766343) continue // avcC
        description = file.slice(j + 8, j + view.getUint32(j))
        break
      }
    }
    i += size
  }
  // minih264 baseline, 4-byte NAL lengths, SPS id 0, 5-bit frame_num, POC 2.
  if (!key?.length || !description || description[1] !== 66 ||
      description[4] !== 255 || (description[12] & 0xfe) !== 0xa6) {
    throw new Error('封面编码失败，请换一张照片再试。')
  }
  return { key, description: withColorInfo(description) }
}

// Some hardware decoders infer an HD matrix unless the H.264 stream itself
// carries color metadata. minih264 omits VUI, so replace its final flag and
// trailing bits with the same color information stored in the MP4 colr box.
function withColorInfo(avcc) {
  const size = (avcc[6] << 8) | avcc[7]
  const sps = avcc.subarray(8, 8 + size)
  const bits = Array.from(sps, x => x.toString(2).padStart(8, '0')).join('')
  if (!/01[0]{0,7}$/.test(bits)) return avcc
  const vui = '100110101' + '00000001' + '00001101' + '00000110' + '0000001'
  const updated = bits.replace(/010*$/, vui)
  const bytes = updated.match(/.{1,8}/g).map(x => parseInt(x.padEnd(8, '0'), 2))
  return Uint8Array.of(...avcc.subarray(0, 6), 0, bytes.length, ...bytes, ...avcc.subarray(8 + size))
}

// Each predicted picture skips every macroblock, preserving the exact decoded
// photograph. The fixed baseline SPS/PPS above permits 32 frame numbers. This
// avoids encoding thousands of duplicate canvas frames or recording in real time.
function holdFrame(number, blocks) {
  const value = (blocks + 1).toString(2)
  const run = '0'.repeat(value.length - 1) + value // unsigned Exp-Golomb mb_skip_run
  // Single P slice, PPS 0, default reference list, QP delta 0, deblocking off.
  const bits = '0001010' + run + '1'
  const nal = [0x61, 0xe0 | number]
  for (let i = 0; i < bits.length; i += 8) {
    const byte = parseInt(bits.slice(i, i + 8).padEnd(8, '0'), 2)
    if (byte < 4 && !nal[nal.length - 1] && !nal[nal.length - 2]) nal.push(3)
    nal.push(byte)
  }
  return Uint8Array.of(0, 0, 0, nal.length, ...nal)
}

function encodeAudio(samples, sampleRate, progress) {
  const worker = new Worker(AAC_WORKER)
  let timer
  return new Promise((resolve, reject) => {
    const packets = []
    let ctx, frameSize, extradata, pos = 0, sent = 0, received = 0, id = 0
    const send = (type, data, transfer = []) =>
      worker.postMessage({ id: id++, command: { type, data } }, transfer)
    function watchdog() {
      clearTimeout(timer)
      timer = setTimeout(() => reject(new Error('声音处理超时，请重试。')), ctx ? 30000 : 15000)
    }

    function fillQueue() {
      // A bounded queue keeps the worker busy without duplicating a long take.
      while (pos < samples.length && sent - received < 32) {
        const block = new Float32Array(frameSize)
        block.set(samples.subarray(pos, pos + frameSize))
        send('encode', { ctx, timestamp: pos, audioData: block.buffer }, [block.buffer])
        pos += frameSize
        sent++
      }
    }

    worker.onerror = () => reject(new Error('声音处理模块加载失败，请检查网络后重试。'))
    worker.onmessage = ({ data: message }) => {
      if (!message.success) return reject(new Error('声音编码失败，请点「重新合成」。'))
      const result = message.data
      if (result.type === 'init') {
        ctx = result.ctx
        frameSize = result.frameSize
        extradata = result.extradata
        fillQueue()
        return
      }
      for (const packet of result.packets) packets.push(new Uint8Array(packet.encodedData))
      if (result.type === 'flush') {
        resolve({ packets, frameSize, extradata })
        return
      }
      received++
      if (received % 32 === 0) {
        watchdog()
        progress(Math.min(1, received * frameSize / samples.length))
      }
      if (pos < samples.length) fillQueue()
      else if (received === sent) send('flush', { ctx })
    }
    watchdog()
    send('init', { numberOfChannels: 1, sampleRate, bitrate: Math.min(160000, sampleRate * 4) })
  }).finally(() => {
    clearTimeout(timer)
    worker.terminate()
  })
}

// Preload the actual worker (including its AAC import) while recording. A
// speculative fetch alone might not populate an embedded worker's cache.
let standby, expiry
export function releaseMovie() {
  clearTimeout(expiry)
  standby?.terminate()
  standby = null
}
export function primeMovie() {
  if (standby) return
  try {
    const worker = standby = new Worker(MOVIE_WORKER)
    worker.onerror = e => {
      e.preventDefault()
      if (worker === standby) releaseMovie()
    }
    expiry = setTimeout(releaseMovie, 660000)
  } catch { releaseMovie() }
}
// Only two PCM batches can be in flight. Recycle their storage and keep the
// original take intact for replay, WAV export and a possible compatibility retry.
function renderMovie(options, samples, onProgress) {
  const worker = standby || new Worker(MOVIE_WORKER)
  standby = null
  clearTimeout(expiry)
  let timer
  return new Promise((resolve, reject) => {
    let offset = 0, frameSize = 0
    function watchdog() {
      clearTimeout(timer)
      timer = setTimeout(() => reject(new Error('合成超时')), frameSize ? 30000 : 15000)
    }
    function push(buffer) {
      if (offset >= samples.length) return
      const count = Math.min(samples.length - offset, 128 * frameSize)
      const size = Math.ceil(count / frameSize) * frameSize
      const batch = buffer && buffer.byteLength === size * 4 ? new Float32Array(buffer) : new Float32Array(size)
      batch.set(samples.subarray(offset, offset + count))
      if (count < size) batch.fill(0, count)
      offset += count
      worker.postMessage({buffer: batch.buffer, last: offset === samples.length}, [batch.buffer])
    }
    worker.onerror = reject
    worker.onmessageerror = reject
    worker.onmessage = ({data}) => {
      watchdog()
      if (data.type === 'ready') {
        frameSize = data.frameSize
        onProgress(0.15, '正在合成歌声和照片')
        push()
        push()
      } else if (data.type === 'more') {
        onProgress(0.15 + 0.78 * data.timestamp / samples.length, '正在合成歌声和照片')
        push(data.buffer)
      } else if (data.type === 'done' && data.blob?.size) resolve(data.blob)
      else reject(new Error('当前环境需要兼容模式'))
    }
    watchdog()
    worker.postMessage({...options, type: 'init', fps: FPS, length: samples.length})
  }).finally(() => {
    clearTimeout(timer)
    worker.terminate()
  })
}

async function standardRate(samples, sampleRate) {
  if ([48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000].includes(sampleRate)) {
    return { samples, sampleRate }
  }
  const Context = window.OfflineAudioContext || window.webkitOfflineAudioContext
  const converter = new Context(1, Math.ceil(samples.length * 48000 / sampleRate), 48000)
  const source = converter.createBufferSource()
  source.buffer = converter.createBuffer(1, samples.length, sampleRate)
  source.buffer.copyToChannel(samples, 0)
  source.connect(converter.destination)
  source.start()
  const result = await converter.startRendering()
  return { samples: result.getChannelData(0), sampleRate: result.sampleRate }
}

/** Accept a fresh canvas or the resolved/pending result of prepareCover. */
export async function makeVideo(source, samples, sampleRate, onProgress = () => {}) {
  if (!samples.length || !(sampleRate > 0)) throw new Error('没有录到声音，请再唱一次。')
  let fraction = 0
  const progress = (ratio, text) => {
    fraction = Math.max(fraction, ratio)
    onProgress(fraction, text)
  }
  const fresh = typeof source?.getContext === 'function'
  if (!fresh && source?.then) progress(0.02, '正在等待封面就绪')
  const cover = fresh ? prepareCover(source, (p, text) => progress(0.02 + 0.09 * p, text)) : source
  const [prepared, pcm] = await Promise.all([cover, standardRate(samples, sampleRate)])
  const { width, height, key, description } = prepared
  if (!width || !height || !key?.length || !description?.length) throw new Error('封面读取失败，请重新选择照片。')
  progress(0.12, '正在启动声音编码器')
  // Canvas pixels are sRGB. The bundled encoder converts them with the limited
  // range BT.601 matrix, even at HD resolutions where players may infer BT.709.
  const colorSpace = { primaries: 'bt709', transfer: 'iec61966-2-1', matrix: 'smpte170m', fullRange: false }
  const blocks = Math.ceil(width / 16) * Math.ceil(height / 16)
  const holds = Array.from({ length: 32 }, (_, i) => holdFrame(i, blocks))
  try {
    const blob = await renderMovie({width, height, key, holds, description, colorSpace, sampleRate: pcm.sampleRate},
      pcm.samples, progress)
    progress(1, '视频已生成')
    return blob
  } catch {
    // Some embedded browsers cannot import modules inside a dedicated Worker.
    // Keep the original encoder and muxer path for those environments.
  }
  progress(0.13, '正在切换到兼容模式')
  const audio = await encodeAudio(pcm.samples, pcm.sampleRate, ratio => progress(0.15 + ratio * 0.78, '正在合成歌声和照片'))
  progress(0.94, '正在整理视频文件')
  const { packets, frameSize, extradata } = audio
  if (!packets.length) throw new Error('没有录到声音，请再唱一次。')
  const target = new ArrayBufferTarget()
  const muxer = new Muxer({
    target,
    video: { codec: 'avc', width, height, frameRate: FPS },
    audio: { codec: 'aac', numberOfChannels: 1, sampleRate: pcm.sampleRate },
    fastStart: 'in-memory',
  })
  const audioStep = frameSize * 1e6 / pcm.sampleRate
  const videoStep = 1e6 / FPS
  const gop = 8 * FPS
  let frame = 0
  // Preserve the encoder's initial priming packet and its final padded packet.
  // Match the picture to the complete encoded timeline, including the last note.
  for (let i = 0; i < packets.length; i++) {
    while (frame * videoStep < (i + 1) * audioStep) {
      const isKey = frame % gop === 0
      muxer.addVideoChunkRaw(
        isKey ? key : holds[frame % 32], isKey ? 'key' : 'delta',
        frame * videoStep, videoStep, frame ? undefined : { decoderConfig: { description, colorSpace } },
      )
      frame++
    }
    muxer.addAudioChunkRaw(
      packets[i], 'key', i * audioStep, audioStep, i ? undefined : { decoderConfig: { description: extradata } },
    )
  }
  muxer.finalize()
  const blob = new Blob([target.buffer], { type: 'video/mp4' })
  progress(1, '视频已生成')
  return blob
}
