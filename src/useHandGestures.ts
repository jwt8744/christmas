import { useCallback, useEffect, useRef, useState } from 'react'
import type { HandLandmarker } from '@mediapipe/tasks-vision'
import simdLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.js?url'
import simdBinary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_internal.wasm?url'
import scalarLoader from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.js?url'
import scalarBinary from '../node_modules/@mediapipe/tasks-vision/wasm/vision_wasm_nosimd_internal.wasm?url'

type Status = 'off' | 'loading' | 'active' | 'error'
type Pose = 'open' | 'fist' | 'pinch' | 'neutral'
type Point = { x: number; y: number; z: number }
type Actions = {
  onScatter: (scattered: boolean) => void
  onPinch: () => void
  onMove: (x: number, y: number) => void
}

type Session = {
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
  switch (error instanceof Error ? error.name : '') {
    case 'SecurityError':
    case 'NotAllowedError': return '摄像头权限未开启。可以在浏览器的网站设置里允许访问，然后重试。'
    case 'NotFoundError':
    case 'OverconstrainedError': return '没有找到可用的摄像头。连接摄像头后可以再试一次。'
    case 'AbortError':
    case 'NotReadableError': return '摄像头暂时无法读取。请关闭其他占用摄像头的应用，再试一次。'
    default: return '摄像头启动失败。请在手机或电脑浏览器里重新打开。'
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
    const session: Session = {}
    current.current = session
    const live = () => current.current === session
    const fail = (reason: string) => {
      if (!live()) return
      cancel()
      setMessage(reason)
      setStatus('error')
    }
    if (!window.isSecureContext) return fail('请通过 HTTPS 或 localhost 打开礼物，再开启摄像头。')
    if (!navigator.mediaDevices?.getUserMedia) return fail('当前浏览器无法使用摄像头，请在 Safari 或 Chrome 中打开。')
    setStatus('loading')
    setMessage('请允许访问前置摄像头。')
    let stage: 'camera' | 'model' = 'camera'
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'user' }, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } },
        audio: false,
      })
      if (!live()) { stream.getTracks().forEach(track => track.stop()); return }
      session.stream = stream
      for (const track of stream.getVideoTracks()) {
        track.addEventListener('ended', () => fail('摄像头连接已中断，可以重新开启手势。'), { once: true })
      }
      const video = document.createElement('video')
      session.video = video
      video.muted = true
      video.playsInline = true
      video.setAttribute('aria-hidden', 'true')
      video.style.cssText = 'position:fixed;width:1px;height:1px;top:0;left:0;pointer-events:none;opacity:0;'
      document.body.appendChild(video)
      video.srcObject = stream
      session.timeout = window.setTimeout(() => fail('摄像头未能及时启动，请重新开启手势。'), 18000)
      await video.play()
      if (!live()) return
      window.clearTimeout(session.timeout)
      stage = 'model'
      setMessage('正在载入手势识别模型。')
      session.timeout = window.setTimeout(() => fail('手势模型载入超时，请检查连接后重试。'), 60000)
      const { HandLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision')
      const simd = await FilesetResolver.isSimdSupported()
      if (!live()) return
      const model = await HandLandmarker.createFromOptions({
        wasmLoaderPath: simd ? simdLoader : scalarLoader,
        wasmBinaryPath: simd ? simdBinary : scalarBinary,
      }, {
        baseOptions: { modelAssetPath: new URL('hand/hand_landmarker.task', document.baseURI).href },
        runningMode: 'VIDEO', numHands: 1, minHandDetectionConfidence: 0.6,
        minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.55,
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
      fail(stage === 'camera' ? cameraError(error) : '手势模型载入失败。请刷新页面，或换用新版 Safari 或 Chrome。')
    }
  }, [cancel])

  return { status, message, start, stop }
}
