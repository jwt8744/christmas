const issues = {
  NotAllowedError: '请允许使用麦克风。若之前点过拒绝，请在手机设置里检查应用的麦克风权限。',
  SecurityError: '无法申请麦克风权限，请检查应用权限，或选择已有的录音。',
  NotFoundError: '没有找到可用的麦克风，请检查设备后重试。',
  NotReadableError: '麦克风暂时不可用，请结束通话或关闭占用麦克风的应用。',
  AbortError: '麦克风启动中断，请再试一次。',
}
const inApp = () => !!window.WeixinJSBridge || /MicroMessenger|WeChat|Weixin|XWEB|QQ\/|;\s*wv\)/i.test(navigator.userAgent)
const aborted = () => new DOMException('已取消录音', 'AbortError')
const stopTracks = stream => stream?.getTracks().forEach(track => track.stop())

function bounded(task, ms, message) {
  let timer
  return Promise.race([task, new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), ms)
  })]).finally(() => clearTimeout(timer))
}

async function wake(context) {
  if (context.state === 'running') return
  await bounded(context.resume(), 1500, '请保持页面在前台，再点一次试试。')
  if (context.state !== 'running') throw new Error('请回到录音页面，再点一次试试。')
}

// Give an OS permission sheet time to dismiss. Never begin recording in the background.
async function foreground() {
  if (!document.hidden) return
  let check
  try {
    await bounded(new Promise(resolve => {
      check = () => { if (!document.hidden) resolve() }
      document.addEventListener('visibilitychange', check)
    }), 8000, '请回到录音页面，再点一次开始录音。')
  } finally { document.removeEventListener('visibilitychange', check) }
}

async function getStream() {
  const media = navigator.mediaDevices
  if (media?.getUserMedia) {
    const opts = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    try {
      return await media.getUserMedia({ audio: opts, video: false })
    } catch (err) {
      if (!['OverconstrainedError','TypeError','NotSupportedError'].includes(err.name)) throw err
      return media.getUserMedia({audio: true, video: false})
    }
  }
  const legacy = navigator.getUserMedia || navigator.webkitGetUserMedia
  if (legacy) return new Promise((ok, fail) => legacy.call(navigator, {audio:true,video:false}, ok, fail))
  throw new Error('这里暂时无法调用麦克风，可以用手机录音或选择已有的录音。')
}

export class SingerMic {
  constructor({ onLevel = () => {}, onInterrupted = () => {}, onStatus = () => {} } = {}) {
    this.onLevel = onLevel
    this.onInterrupted = onInterrupted
    this.onStatus = onStatus
    this.state = 'closed'
    this.parts = []
    this.frames = 0
    this.handleVisibility = () => {
      if (document.hidden) this.interrupt('切到后台了，录音已暂停。')
    }
  }

  get duration() {
    if (this.native) return (this.elapsed + (this.since == null ? 0 : performance.now() - this.since)) / 1000
    return this.frames / (this.sampleRate || 48000)
  }

  // Both the permission request and audio unlock happen on the initial user gesture.
  async open() {
    this.close()
    const session = this.session = {}
    const current = () => { if (session !== this.session) throw aborted() }
    this.state = 'opening'
    try {
      const request = getStream().then(stream => {
        // A permission response may arrive long after a timeout or a manual cancel.
        if (this.session !== session) { stopTracks(stream); throw aborted() }
        this.stream = stream
        return stream
      })
      const Context = window.AudioContext || window.webkitAudioContext
      try {
        this.context = new Context()
        this.context.resume()?.catch(() => {})
      } catch { /* MediaRecorder can capture a live track without Web Audio. */ }
      const stream = await bounded(request, 14000, '没有收到麦克风授权结果，请重试或改用手机录音。')
      current()
      this.onStatus('麦克风已授权，正在连接')
      await foreground()
      current()
      this.track = stream.getAudioTracks()[0]
      if (!this.track || this.track.readyState !== 'live') throw new Error('麦克风没有接通，请重试。')
      const context = this.context
      try {
        if (!context) throw new Error('无法启动音频处理。')
        this.source = context.createMediaStreamSource(stream)
        this.sampleRate = context.sampleRate
        await wake(context)
        current()
        // WeChat can stall while fetching an AudioWorklet after permission.
        // Its local processor path needs no network and keeps the original PCM.
        const localFirst = inApp() && !!context.createScriptProcessor
        if (!localFirst && context.audioWorklet && window.AudioWorkletNode) {
          try {
            await bounded(context.audioWorklet.addModule(new URL('./mic-worklet.js?v=wx4', import.meta.url)), 1200, '录音模块加载超时')
            current()
            await this.connectProcessor(context, true)
          } catch { current(); this.detachProcessor() }
        }
        if (!this.node) await this.connectProcessor(context, false)
        current()
        if (this.broken) throw new Error('音频处理未启动。')
        context.onstatechange = () => {
          if (context === this.context && context.state !== 'running') this.interrupt('录音被打断了，已为你暂停。')
        }
      } catch (reason) {
        current()
        this.detachProcessor()
        this.broken = false
        this.onStatus('正在切换录音方式')
        if (!window.MediaRecorder) throw reason
        try { this.native = new MediaRecorder(stream, {audioBitsPerSecond:192000}) }
        catch { this.native = new MediaRecorder(stream) }
        this.elapsed = 0
        this.since = null
        this.native.ondataavailable = e => {
          if (session === this.session && e.data?.size) this.parts.push(e.data)
        }
        this.native.onerror = () => this.interrupt('手机录音中断，可以先保存已录的部分。')
      }
      current()
      this.track.onended = () => this.interrupt('麦克风已断开，可以先保存已录的部分。')
      this.track.onmute = () => this.interrupt('麦克风暂时不可用，录音已暂停。')
      document.addEventListener('visibilitychange', this.handleVisibility)
      this.state = 'ready'
    } catch (error) {
      if (this.session !== session) throw aborted()
      this.close()
      if (issues[error.name]) throw new DOMException(issues[error.name], error.name)
      throw error
    }
  }

  async connectProcessor(context, worklet) {
    const node = this.node = worklet
      ? new AudioWorkletNode(context, 'singer-capture', {
          channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
        })
      : context.createScriptProcessor(2048, 1, 1)
    // Don't claim the mic is ready until buffers really reach this page.
    const first = new Promise((resolve, reject) => {
      const deliver = (samples, recording) => {
        if (this.node !== node || !samples?.length) return
        this.consume(samples, recording)
        resolve()
      }
      if (worklet) {
        node.port.onmessage = ({ data }) => {
          if (this.node !== node) return
          if (data === 'done') this.finishFlush?.()
          else deliver(data.samples, data.recording)
        }
        node.onprocessorerror = () => {
          if (node !== this.node) return
          reject(new Error('音频处理未启动。'))
          if (this.state === 'opening') return
          this.broken = true
          this.interrupt('音频处理被中断了，可以先保存已录的部分。')
        }
      } else {
        node.onaudioprocess = event => deliver(event.inputBuffer.getChannelData(0),this.state === 'recording')
      }
    })
    this.source.connect(node)
    node.connect(context.destination)
    await bounded(first, 1600, '麦克风已授权，但没有收到声音数据。')
  }

  detachProcessor() {
    if (!this.node) return
    if (this.node.port) {
      this.node.onprocessorerror = this.node.port.onmessage = null
      this.node.port.close()
    } else this.node.onaudioprocess = null
    this.source?.disconnect()
    this.node.disconnect()
    this.node = null
  }
  consume(samples, recording) {
    if (!recording && !['ready','opening'].includes(this.state)) return
    let peak = 0
    // Keep 16-bit PCM chunks until export (about 5.8 MB/minute at 48 kHz).
    const part = recording ? new Int16Array(samples.length) : null
    for (let i = 0; i < samples.length; i++) {
      const value = samples[i]
      peak = Math.max(peak, Math.abs(value))
      if (part) part[i] = Math.max(-32768, Math.min(32767, Math.round(value * 32768)))
    }
    if (part) {
      if (peak > 0) this.hasSignal = true
      this.parts.push(part)
      this.frames += part.length
      this.lastBlock = performance.now()
    }
    if (this.state === 'recording' || this.state === 'ready') {
      this.onLevel(Math.max(0, Math.min(1, 1 + Math.log10(peak) / 3)))
    }
  }

  start() {
    if (!['ready','paused'].includes(this.state)) throw new Error('请先打开麦克风。')
    if (this.broken || this.track.readyState !== 'live') throw new Error('麦克风连接已断开。')
    if (document.hidden || this.track.muted || (!this.native && this.context.state !== 'running')) {
      throw new Error('请回到录音页面，等麦克风恢复后再试。')
    }
    if (this.native) {
      if (this.state === 'paused') this.native.resume()
      else this.native.start(500)
      this.since = performance.now()
    } else {
      // Detect an initially muted mic and a muted track after a resume separately.
      this.signalStart = this.duration
      this.hasSignal = false
      this.node.port?.postMessage('record')
      this.lastBlock = performance.now()
      this.watchdog = setInterval(() => {
        if (performance.now() - this.lastBlock > 2000) this.interrupt('没有收到麦克风信号，录音已暂停。')
      }, 800)
    }
    this.state = 'recording'
  }

  pause() {
    if (this.state !== 'recording') return
    if (this.native) {
      if (this.native.state === 'recording') this.native.pause()
      this.elapsed += performance.now() - this.since
      this.since = null
    } else this.node.port?.postMessage('pause')
    this.state = 'paused'
    clearInterval(this.watchdog)
    this.onLevel(0)
  }

  interrupt(reason) {
    if (this.state !== 'recording') return
    this.pause()
    this.onInterrupted(reason)
  }

  async resume() {
    if (this.state !== 'paused') return
    const session = this.session
    if (!this.native) await wake(this.context)
    if (session === this.session && this.state === 'paused') this.start()
  }

  async stop() {
    if (!['recording', 'paused', 'ready'].includes(this.state)) throw new Error('录音已经结束。')
    this.state = 'stopping'
    clearInterval(this.watchdog)
    const { context, native, session } = this
    if (native) {
      if (native.state !== 'inactive') {
        await bounded(new Promise(resolve => {
          native.onstop = resolve
          native.stop()
        }), 4000, '手机录音未能完成，请改用系统录音。')
      }
      if (this.session !== session) throw aborted()
      const blob = new Blob(this.parts, {type: this.parts[0]?.type || native.mimeType})
      this.close()
      if (!blob.size) throw new Error('手机没有返回音频，请改用系统录音。')
      return { blob }
    }
    if (this.node.port && context.state === 'running' && !this.broken) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 350)
        this.finishFlush = () => { clearTimeout(timer); resolve() }
        this.node.port.postMessage('stop')
      })
    }
    if (this.session !== session) throw aborted()
    const { parts, frames, sampleRate } = this
    this.close()
    const samples = new Float32Array(frames)
    let offset = 0
    let lastYield = performance.now()
    for (let index = 0; index < parts.length; index++) {
      const part = parts[index]
      for (let i = 0; i < part.length; i++) samples[offset++] = part[i] / 32768
      parts[index] = null
      if (index % 32 === 31 && performance.now() - lastYield > 8) {
        await new Promise(resolve => setTimeout(resolve, 0))
        lastYield = performance.now()
      }
    }
    return { samples, sampleRate }
  }

  close() {
    this.state = 'closed'
    this.session = null
    clearInterval(this.watchdog)
    document.removeEventListener('visibilitychange', this.handleVisibility)
    this.finishFlush?.()
    this.finishFlush = null
    if (this.track) this.track.onmute = this.track.onended = null
    if (this.native) {
      this.native.ondataavailable = this.native.onstop = this.native.onerror = null
      if (this.native.state !== 'inactive') this.native.stop()
    }
    this.detachProcessor()
    stopTracks(this.stream)
    if (this.context) {
      this.context.onstatechange = null
      this.context.close()?.catch(() => {})
    }
    this.context = this.stream = this.track = this.source = this.native = null
    this.parts = []
    this.frames = 0
    this.hasSignal = this.broken = false
  }
}
