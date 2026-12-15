const issues = {
  NotAllowedError: '请在浏览器的网站设置里允许使用麦克风，再试一次。',
  SecurityError: '浏览器限制了麦克风访问，请用 Safari 或 Chrome 打开。',
  NotFoundError: '没有找到可用的麦克风，请检查设备后重试。',
  NotReadableError: '麦克风暂时不可用，请结束通话或关闭占用麦克风的应用。',
  AbortError: '麦克风启动中断，请再试一次。',
}

function stopTracks(stream) {
  stream?.getTracks().forEach(track => track.stop())
}

async function wake(context) {
  if (context.state === 'running') return
  // Some mobile browsers leave resume() pending until another user gesture.
  await Promise.race([context.resume(), new Promise(resolve => setTimeout(resolve, 1800))])
  if (context.state !== 'running') throw new Error('请回到录音页面，再点一次试试。')
}

export class SingerMic {
  constructor({ onLevel = () => {}, onInterrupted = () => {} } = {}) {
    this.onLevel = onLevel
    this.onInterrupted = onInterrupted
    this.state = 'closed'
    this.parts = []
    this.frames = 0
    this.handleVisibility = () => {
      if (document.hidden) this.interrupt('切到后台了，录音已暂停。')
    }
  }

  get duration() {
    return this.frames / (this.sampleRate || 48000)
  }

  // Call directly from a tap to unlock audio on iOS, before awaiting permission.
  async open() {
    this.close()
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context || !navigator.mediaDevices?.getUserMedia) {
      throw new Error('无法使用麦克风，请在 Safari 或 Chrome 里打开 HTTPS 链接。')
    }

    const context = this.context = new Context()
    this.state = 'opening'
    try {
      context.resume().catch(() => {})
      const stream = await navigator.mediaDevices.getUserMedia({
        video: false,
        audio: {
          channelCount: 1,
          sampleRate: 48000,
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      })
      // The user may cancel or reopen while the permission prompt is visible.
      if (this.context !== context) {
        stopTracks(stream)
        throw new DOMException('已取消录音', 'AbortError')
      }
      this.stream = stream
      this.track = stream.getAudioTracks()[0]
      this.source = context.createMediaStreamSource(stream)
      this.sampleRate = context.sampleRate

      let node
      if (context.audioWorklet && window.AudioWorkletNode) {
        try {
          await context.audioWorklet.addModule(new URL('./mic-worklet.js', import.meta.url))
          node = new AudioWorkletNode(context, 'singer-capture', {
            channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
          })
        } catch {
          // Older WebViews can expose audioWorklet but reject module loading.
        }
      }
      if (this.context !== context) throw new DOMException('已取消录音', 'AbortError')
      if (node) {
        node.port.onmessage = ({ data }) => {
          if (this.context !== context) return
          if (data === 'done') this.finishFlush?.()
          else this.consume(data.samples, data.recording)
        }
        node.onprocessorerror = () => {
          this.broken = true
          this.interrupt('音频处理被中断了，可以先保存已录的部分。')
        }
      } else {
        node = context.createScriptProcessor(2048, 1, 1)
        node.onaudioprocess = event => {
          if (this.context === context) {
            this.consume(event.inputBuffer.getChannelData(0), this.state === 'recording')
          }
        }
      }
      this.node = node
      this.source.connect(node)
      node.connect(context.destination)
      await wake(context)
      if (this.context !== context) throw new DOMException('已取消录音', 'AbortError')
      this.track.onended = () => this.interrupt('麦克风已断开，可以先保存已录的部分。')
      this.track.onmute = () => this.interrupt('麦克风暂时不可用，录音已暂停。')
      context.onstatechange = () => {
        if (context.state !== 'running') this.interrupt('录音被打断了，已为你暂停。')
      }
      document.addEventListener('visibilitychange', this.handleVisibility)
      this.state = 'ready'
    } catch (error) {
      if (this.context === context) this.close()
      if (issues[error.name]) throw new DOMException(issues[error.name], error.name)
      throw error
    }
  }

  consume(samples, recording) {
    if (!recording && this.state !== 'ready') return
    let peak = 0
    // Keep 16-bit PCM chunks until export (about 5.8 MB/minute at 48 kHz).
    const part = recording ? new Int16Array(samples.length) : null
    for (let i = 0; i < samples.length; i++) {
      const value = samples[i]
      peak = Math.max(peak, Math.abs(value))
      if (part) part[i] = Math.max(-32768, Math.min(32767, Math.round(value * 32768)))
    }
    if (part) {
      this.parts.push(part)
      this.frames += part.length
      this.lastBlock = performance.now()
    }
    if (this.state === 'recording' || this.state === 'ready') {
      this.onLevel(Math.max(0, Math.min(1, 1 + Math.log10(peak) / 3)))
    }
  }

  start() {
    if (this.state !== 'ready' && this.state !== 'paused') throw new Error('请先打开麦克风。')
    if (this.broken || this.track.readyState !== 'live') {
      throw new Error('麦克风连接已断开，可以先保存已录的部分。')
    }
    if (document.hidden || this.track.muted || this.context.state !== 'running') {
      throw new Error('请回到录音页面，等麦克风恢复后再试。')
    }
    this.state = 'recording'
    this.node.port?.postMessage('record')
    this.lastBlock = performance.now()
    this.watchdog = setInterval(() => {
      if (performance.now() - this.lastBlock > 2000) this.interrupt('没有收到麦克风信号，录音已暂停。')
    }, 1000)
  }

  pause() {
    if (this.state !== 'recording') return
    this.state = 'paused'
    clearInterval(this.watchdog)
    this.node.port?.postMessage('pause')
    this.onLevel(0)
  }

  interrupt(reason) {
    if (this.state !== 'recording') return
    this.pause()
    this.onInterrupted(reason)
  }

  async resume() {
    if (this.state !== 'paused') return
    const context = this.context
    await wake(context)
    if (this.context === context && this.state === 'paused') this.start()
  }

  async stop() {
    if (!['recording', 'paused', 'ready'].includes(this.state)) throw new Error('录音已经结束。')
    this.state = 'stopping'
    clearInterval(this.watchdog)
    const context = this.context
    if (this.node.port && context.state === 'running' && !this.broken) {
      // Drain the final partial block. A suspended worklet may never reply.
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 350)
        this.finishFlush = () => { clearTimeout(timer); resolve() }
        this.node.port.postMessage('stop')
      })
    }
    if (this.context !== context) throw new DOMException('已取消录音', 'AbortError')
    const { parts, frames, sampleRate } = this
    this.close()
    const samples = new Float32Array(frames)
    let offset = 0
    for (const part of parts) {
      for (let i = 0; i < part.length; i++) samples[offset++] = part[i] / 32768
    }
    return { samples, sampleRate }
  }

  close() {
    this.state = 'closed'
    clearInterval(this.watchdog)
    document.removeEventListener('visibilitychange', this.handleVisibility)
    this.finishFlush?.()
    this.finishFlush = null
    if (this.context) {
      this.context.onstatechange = null
      if (this.track) this.track.onmute = this.track.onended = null
      if (this.node?.port) {
        this.node.onprocessorerror = this.node.port.onmessage = null
        this.node.port.close()
      } else if (this.node) this.node.onaudioprocess = null
      this.source?.disconnect()
      this.node?.disconnect()
      stopTracks(this.stream)
      this.context.close().catch(() => {})
    }
    this.context = this.stream = this.track = this.source = this.node = null
    this.parts = []
    this.frames = 0
    this.broken = false
  }
}
