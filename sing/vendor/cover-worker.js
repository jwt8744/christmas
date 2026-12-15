// Isolate the WASM heap from the recording page and release it after one frame.
importScripts('./h264.js')

self.onmessage = async ({ data: { width, height, rgba } }) => {
  try {
    const encoder = await HME.createH264MP4Encoder()
    encoder.width = width
    encoder.height = height
    encoder.frameRate = 24
    encoder.quantizationParameter = 18
    encoder.speed = 2
    encoder.initialize()
    encoder.addFrameRgba(rgba)
    encoder.finalize()
    const file = encoder.FS.readFile(encoder.outputFilename)
    encoder.delete()
    self.postMessage(file, [file.buffer])
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
