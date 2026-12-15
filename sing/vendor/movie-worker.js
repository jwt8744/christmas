// Keep the pinned AAC worker unchanged. During its synchronous import, bind
// its standard request/reply protocol to this worker instead of the UI thread.
// This avoids nested workers and a pair of cross-thread messages per AAC frame.
const reply = self.postMessage.bind(self)
let receiveAudio, audioReply
const register = self.addEventListener
try {
  self.addEventListener = function (type, listener, options) {
    if (type === 'message') receiveAudio = listener
    else register.call(self, type, listener, options)
  }
  importScripts('./aac.js')
} finally {
  self.addEventListener = register
}
if (!receiveAudio) throw new Error('AAC worker initialization failed')
self.postMessage = message => audioReply(message)

function command(type, data) {
  return new Promise((resolve, reject) => {
    audioReply = result => result.success ? resolve(result.data) : reject(result.error)
    receiveAudio({data: {id: 0, command: {type, data}}})
  })
}

// Reserve the fast-start header, then stream completed media chunks into
// immutable Blobs. Only the header is rewritten when the muxer finalizes.
function outputSink(StreamTarget) {
  let ftyp, header, position = 0
  const chunks = []
  const target = new StreamTarget({
    onData(data, at) {
      if (!ftyp) {
        ftyp = data
      } else if (!header) {
        position = at + data.length
        header = new Uint8Array(position)
        header.set(ftyp)
        header.set(data, at)
      } else if (at < header.length) {
        header.set(data, at)
      } else {
        if (position !== at) throw new Error('Unexpected MP4 offset')
        chunks.push(new Blob([data]))
        position += data.length
      }
    },
  })
  return {target, finish: () => new Blob([header, ...chunks], {type: 'video/mp4'})}
}

let encoder, muxer, sink, config
let audioFrame = 0, videoFrame = 0, timestamp = 0

async function init(options) {
  config = options
  const {sampleRate, width, height, length, fps} = options
  const {Muxer, StreamTarget} = await import('./muxer.js')
  encoder = await command('init', {numberOfChannels: 1, sampleRate, bitrate: Math.min(160000, sampleRate * 4)})
  const expectedAudioChunks = Math.ceil(length / encoder.frameSize) + 2
  const expectedVideoChunks = Math.ceil(expectedAudioChunks * encoder.frameSize * fps / sampleRate) + 1
  sink = outputSink(StreamTarget)
  muxer = new Muxer({
    target: sink.target, fastStart: {expectedAudioChunks, expectedVideoChunks},
    video: {codec: 'avc', width, height, frameRate: fps},
    audio: {codec: 'aac', numberOfChannels: 1, sampleRate},
  })
  reply({type: 'ready', frameSize: encoder.frameSize})
}

function write(packets) {
  const {fps, key, holds, sampleRate, description, colorSpace} = config
  const audioStep = encoder.frameSize * 1e6 / sampleRate
  const videoStep = 1e6 / fps
  for (const packet of packets) {
    while (videoFrame * videoStep < (audioFrame + 1) * audioStep) {
      const isKey = videoFrame % (8 * fps) === 0
      muxer.addVideoChunkRaw(isKey ? key : holds[videoFrame % 32], isKey ? 'key' : 'delta',
        videoFrame * videoStep, videoStep, videoFrame ? undefined : {decoderConfig: {description, colorSpace}})
      videoFrame++
    }
    muxer.addAudioChunkRaw(new Uint8Array(packet.encodedData), 'key', audioFrame * audioStep, audioStep,
      audioFrame ? undefined : {decoderConfig: {description: encoder.extradata}})
    audioFrame++
  }
}

async function consume({buffer, last}) {
  const {frameSize, ctx} = encoder
  const data = new Float32Array(buffer)
  const block = new Float32Array(frameSize)
  for (let i = 0; i < data.length; i += frameSize) {
    block.set(data.subarray(i, i + frameSize))
    const result = await command('encode', {ctx, timestamp, audioData: block.buffer})
    write(result.packets)
    timestamp += frameSize
  }
  if (!last) return reply({type: 'more', buffer, timestamp}, [buffer])
  write((await command('flush', {ctx})).packets)
  if (!audioFrame) throw new Error('No audio')
  muxer.finalize()
  reply({type: 'done', blob: sink.finish()})
}

// Batches are sent two at a time. Commands to the codec must stay serial.
let queue = Promise.resolve()
self.onmessage = ({data}) => {
  queue = queue.then(() => data.type === 'init' ? init(data) : consume(data))
    .catch(() => reply({type: 'fallback'}))
}
