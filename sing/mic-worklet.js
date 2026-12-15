// Only the mic input is read. The output buffer stays silent (no echo/monitoring).
class SingerProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.block = new Float32Array(2048)
    this.used = 0
    this.mode = 'ready'
    this.port.onmessage = ({ data }) => {
      // Keep partial buffers on the correct side of a pause or countdown.
      this.flush()
      this.mode = data
      if (data === 'stop') this.port.postMessage('done')
    }
  }

  flush() {
    if (!this.used) return
    const samples = this.block.subarray(0, this.used)
    this.port.postMessage({ samples, recording: this.mode === 'record' }, [samples.buffer])
    this.block = new Float32Array(2048)
    this.used = 0
  }

  process(inputs) {
    const channel = inputs[0][0]
    if (!channel || this.mode === 'pause' || this.mode === 'stop') return true
    let offset = 0
    while (offset < channel.length) {
      const count = Math.min(this.block.length - this.used, channel.length - offset)
      const slice = count === channel.length ? channel : channel.subarray(offset, offset + count)
      this.block.set(slice, this.used)
      this.used += count
      offset += count
      if (this.used === this.block.length) this.flush()
    }
    return true
  }
}

registerProcessor('singer-capture', SingerProcessor)
