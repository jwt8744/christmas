import { useCallback, useEffect, useRef, useState } from 'react'
import type { HandLandmarker } from '@mediapipe/tasks-vision'
import simdLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import scalarLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import { loadHandAssets } from './handAssets'

type Status = 'off' | 'loading' | 'active' | 'error'
type Pose = 'open' | 'fist' | 'pinch' | 'neutral'
type Point = { x: number; y: number; z: number }
type Actions = {
  onScatter: (scattered: boolean) => void
  onPinch: () => void
  onMove: (x: number, y: number) => void
}

type Session = {
  controller: AbortController
  stream?: MediaStream
  video?: HTMLVideoElement
  model?: HandLandmarker
  frame?: number
  timeout?: number
}

function distance(a: Point, b: Point) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)
}

function classify(hand: Point[], holdingPinch: boolean): Pose {
  const palm = Math.max(0.0001, distance(hand[5], hand[17]), distance(hand[0], hand[9]))
  let straight = 0
  let curled = 0
  for (const base of [5, 9, 13, 17]) {
    const joint = hand[base + 1]
    const tip = hand[base + 3]
    const segments = distance(hand[base], joint) + distance(joint, tip)
    const extension = distance(hand[base], tip) / Math.max(0.0001, segments)
    const reach = (distance(tip, hand[0]) - distance(joint, hand[0])) / palm
    if (extension > 0.88 && reach > 0.14) straight++
    if (extension < 0.77 || reach < 0.03) curled++
  }

  const fingersTogether = distance(hand[4], hand[8]) / palm < (holdingPinch ? 0.43 : 0.26)
  const indexAwayFromPalm = distance(hand[8], hand[9]) / palm > 0.52
  if (fingersTogether && (straight > 0 || indexAwayFromPalm)) return 'pinch'
  if (straight >= 3 && curled === 0) return 'open'
  if (curled >= 3 && straight === 0) return 'fist'
  return 'neutral'
}

function release(session: Session) {
  session.controller.abort()
  if (session.frame !== undefined) cancelAnimationFrame(session.frame)
  window.clearTimeout(session.timeout)
  session.stream?.getTracks().forEach(track => track.stop())
  if (session.video) {
    session.video.pause()
    session.video.srcObject = null
    session.video.remove()
  }
  session.model?.close()
}

function cameraError(error: unknown) {
  const name = error && typeof error === 'object' && 'name' in error ? error.name : undefined
  switch (name) {
    case 'SecurityError':
    case 'NotAllowedError': return /MicroMessenger/i.test(navigator.userAgent)
      ? '请在系统设置中允许微信使用摄像头，或在手机浏览器中打开后重试。'
      : '请在浏览器的网站设置中允许使用摄像头，然后重试。'
    case 'NotFoundError':
    case 'OverconstrainedError': return '没有找到可用的摄像头。连接摄像头后可以再试一次。'
    case 'AbortError':
    case 'NotReadableError': return '摄像头暂时无法读取。请关闭其他占用摄像头的应用，再试一次。'
    default: return '摄像头启动失败。请在手机或电脑浏览器里重新打开。'
  }
}

async function createLandmarker(
  engine: typeof HandLandmarker,
  simd: boolean,
  { wasm, model }: Awaited<ReturnType<typeof loadHandAssets>>,
  signal: AbortSignal,
  onRetry: () => void,
) {
  const loader = new URL(simd ? simdLoader : scalarLoader, document.baseURI)
  const wasmURL = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' }))
  let script: HTMLScriptElement | undefined
  const dispose = () => {
    script?.remove()
    URL.revokeObjectURL(wasmURL)
  }
  signal.addEventListener('abort', dispose, { once: true })
  try {
    for (let attempt = 0; ; attempt++) {
      try {
        const pending = engine.createFromOptions({
          wasmLoaderPath: loader.href,
          wasmBinaryPath: wasmURL,
        }, {
          baseOptions: { modelAssetBuffer: model },
          runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.6,
          minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.55,
        })
        // MediaPipe appends its own classic script synchronously and leaves it in the DOM.
        const node = document.body.lastElementChild
        if (node instanceof HTMLScriptElement && node.src === loader.href) script = node
        return await pending
      } catch (error) {
        if (signal.aborted || attempt || !(error instanceof Event) || error.type !== 'error') throw error
        script?.remove()
        loader.searchParams.set('retry', '1')
        onRetry()
      }
    }
  } finally {
    signal.removeEventListener('abort', dispose)
    if (!signal.aborted) dispose()
  }
}

export function useHandGestures(actions: Actions) {
  const [status, setStatus] = useState<Status>('off')
  const [message, setMessage] = useState('')
  const callbacks = useRef(actions)
  const current = useRef<Session | null>(null)
  useEffect(() => { callbacks.current = actions }, [actions])

  const cancel = useCallback(() => {
    const session = current.current
    current.current = null
    if (session) {
      release(session)
      callbacks.current.onMove(0, 0)
    }
  }, [])

  const stop = useCallback(() => {
    cancel()
    setStatus('off')
    setMessage('')
  }, [cancel])

  useEffect(() => {
    const hidden = () => { if (document.hidden && current.current) stop() }
    document.addEventListener('visibilitychange', hidden)
    window.addEventListener('pagehide', stop)
    return () => {
      document.removeEventListener('visibilitychange', hidden)
      window.removeEventListener('pagehide', stop)
      cancel()
    }
  }, [cancel, stop])

  const start = useCallback(async () => {
    if (current.current) return
    if (typeof AbortController === 'undefined' || typeof WebAssembly === 'undefined') {
      setMessage('当前环境不支持手势识别，请在新版 Safari 或 Chrome 中打开。')
      setStatus('error')
      return
    }
    const session: Session = { controller: new AbortController() }
    current.current = session
    const live = () => current.current === session
    const fail = (reason: string) => {
      if (!live()) return
      cancel()
      setMessage(reason)
      setStatus('error')
    }
    if (window.isSecureContext === false) return fail('请通过 HTTPS 或 localhost 打开礼物，再开启摄像头。')
    if (!window.crypto?.subtle) return fail('当前环境无法校验手势模型，请在新版 Safari 或 Chrome 中打开。')
    if (!navigator.mediaDevices?.getUserMedia) return fail('当前浏览器无法使用摄像头，请在 Safari 或 Chrome 中打开。')
    setStatus('loading')
    setMessage('请允许访问前置摄像头。')
    let failure: string | undefined
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
        audio: false,
      })
      if (!live()) { stream.getTracks().forEach(track => track.stop()); return }
      session.stream = stream
      failure = '摄像头画面未能打开，请在手机或电脑浏览器中重试。'
      setMessage('正在启动摄像头…')
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => fail('摄像头连接已中断，可以重新开启手势。'), { once: true })
      }
      const video = document.createElement('video')
      session.video = video
      video.autoplay = true
      video.muted = true
      video.playsInline = true
      video.setAttribute('webkit-playsinline', 'true')
      video.setAttribute('x5-playsinline', 'true')
      video.setAttribute('aria-hidden', 'true')
      video.style.cssText = 'position:fixed;width:1px;height:1px;top:0;left:0;pointer-events:none;opacity:0;'
      document.body.appendChild(video)
      video.srcObject = stream
      session.timeout = window.setTimeout(() => fail('摄像头未能及时启动，请重新开启手势。'), 18000)
      await video.play()
      if (!live()) return
      window.clearTimeout(session.timeout)
      failure = '手势识别程序未能载入。请检查网络，刷新页面后重试。'
      setMessage('正在载入手势识别程序…')
      session.timeout = window.setTimeout(() => fail('手势识别程序连接超时，请刷新页面后重试。'), 75000)
      const { HandLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
      if (!live()) return
      const simd = await FilesetResolver.isSimdSupported()
      if (!live()) return
      // The downloader tracks stalled transfers. A slow but progressing download has no deadline.
      window.clearTimeout(session.timeout)
      failure = '手势模型下载失败。请检查网络后再点「开启手势」。'
      const { signal } = session.controller
      setMessage('正在下载手势模型…')
      const assets = await loadHandAssets(simd, signal, percent => {
        if (live()) setMessage(`正在下载手势模型 ${Math.round(percent)}%`)
      })
      if (!live()) return
      failure = '手势识别未能启动。请重试，或在 Safari 或 Chrome 中打开。'
      setMessage('正在启动手势识别…')
      session.timeout = window.setTimeout(() => fail('手势识别启动超时，请在手机或电脑浏览器中重试。'), 75000)
      const model = await createLandmarker(HandLandmarker, simd, assets, signal, () => {
        setMessage('正在重新下载手势识别程序…')
      })
      if (!live()) { model.close(); return }
      session.model = model
      window.clearTimeout(session.timeout)
      setMessage('将一只手举到镜头前。')
      setStatus('active')

      let candidate: Pose = 'neutral'
      let latched: Pose = 'neutral'
      let since = 0
      let lastFrame = -Infinity
      let videoTime = -1
      let lastSeen = -Infinity
      let wasVisible = false
      let x = 0
      let y = 0
      const tick = (now: number) => {
        if (!live()) return
        if (now - lastFrame >= 75 && video.readyState >= 2 && video.currentTime !== videoTime) {
          lastFrame = now
          videoTime = video.currentTime
          try {
            const { landmarks, worldLandmarks } = model.detectForVideo(video, now)
            const image = landmarks[0]
            const hand = worldLandmarks[0]
            if (image && hand) {
              // The middle palm follows the mirrored front-camera view. Smooth model jitter.
              const cx = (image[0].x + image[5].x + image[9].x + image[17].x) / 4
              const cy = (image[0].y + image[5].y + image[9].y + image[17].y) / 4
              x += (Math.max(-1, Math.min(1, (0.5 - cx) * 2.8)) - x) * 0.35
              y += (Math.max(-1, Math.min(1, (cy - 0.5) * 2.4)) - y) * 0.35
              callbacks.current.onMove(x, y)
              lastSeen = now
              if (!wasVisible) { wasVisible = true; setMessage('已看到你的手。') }
              const pose = classify(hand, latched === 'pinch' || candidate === 'pinch')
              if (pose !== candidate) { candidate = pose; since = now }
              const hold = pose === 'neutral' ? 180 : pose === 'pinch' ? 125 : 240
              if (now - since >= hold && latched !== pose) {
                latched = pose
                if (pose === 'open' || pose === 'fist') callbacks.current.onScatter(pose === 'open')
                if (pose === 'pinch') callbacks.current.onPinch()
              }
            } else if (wasVisible && now - lastSeen > 400) {
              candidate = latched = 'neutral'
              wasVisible = false
              x = y = 0
              callbacks.current.onMove(0, 0)
              setMessage('将一只手举到镜头前。')
            } else {
              since = now
            }
          } catch { fail('手势识别已中断，可以重新开启摄像头。'); return }
        }
        if (live()) session.frame = requestAnimationFrame(tick)
      }
      session.frame = requestAnimationFrame(tick)
    } catch (error) {
      fail(failure ?? cameraError(error))
    }
  }, [cancel])

  return { status, message, start, stop }
}
