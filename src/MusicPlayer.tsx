import { useEffect, useRef, useState } from 'react'
import './music.css'

const playerUrl = 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F1393125511&auto_play=false'
const trackLabel = 'Christmas List · Anson Seabra'
type Widget = {
  play(): void
  pause(): void
  bind(event: string, handler: (data?: { currentPosition?: number }) => void): void
  unbind(event: string): void
}
type WidgetAPI = {
  (frame: HTMLIFrameElement): Widget
  Events: Record<'READY' | 'PLAY' | 'PAUSE' | 'FINISH' | 'ERROR' | 'PLAY_PROGRESS', string>
}
type MusicWindow = Window & { SC?: { Widget: WidgetAPI } }
let apiPromise: Promise<WidgetAPI> | undefined

function loadWidgetAPI(): Promise<WidgetAPI> {
  const soundCloud = (window as MusicWindow).SC
  if (soundCloud?.Widget) return Promise.resolve(soundCloud.Widget)
  if (apiPromise) return apiPromise
  apiPromise = new Promise<WidgetAPI>((resolve, reject) => {
    const script = document.createElement('script')
    const fail = () => {
      window.clearTimeout(timeout)
      script.remove()
      reject(new Error('音乐暂时无法连接'))
    }
    const timeout = window.setTimeout(fail, 18000)
    script.async = true
    script.src = 'https://w.soundcloud.com/player/api.js'
    script.onerror = fail
    script.onload = () => {
      const api = (window as MusicWindow).SC?.Widget
      if (!api) { fail(); return }
      window.clearTimeout(timeout)
      resolve(api)
    }
    document.head.append(script)
  }).catch(error => {
    apiPromise = undefined
    throw error
  })
  return apiPromise
}

export default function MusicPlayer() {
  const frame = useRef<HTMLIFrameElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const toggle = useRef<() => void>(() => {})
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<'paused' | 'playing' | 'error'>('paused')

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let alive = true
    let ready = false
    let failed = false
    let shouldPlay = true
    let playing = false
    let hasStarted = false
    let lastPosition = 0
    let widget: Widget | undefined
    const bound: string[] = []
    const fail = () => {
      if (!alive) return
      failed = true
      playing = false
      setState('error')
    }
    const deadline = window.setTimeout(fail, 22000)
    const playWhenVisible = () => {
      if (alive && ready && !failed && shouldPlay && !document.hidden) widget?.play()
    }
    const firstGesture = (event: Event) => {
      if (!event.isTrusted || hasStarted || button.current?.contains(event.target as Node)) return
      playWhenVisible()
    }
    const visibility = () => {
      if (document.hidden) widget?.pause()
      else playWhenVisible()
    }
    toggle.current = () => {
      if (failed) { setState('paused'); setAttempt(count => count + 1); return }
      shouldPlay = !playing
      if (shouldPlay) playWhenVisible()
      else widget?.pause()
    }

    document.addEventListener('pointerup', firstGesture, true)
    document.addEventListener('keydown', firstGesture, true)
    document.addEventListener('visibilitychange', visibility)
    void loadWidgetAPI().then(api => {
      if (!alive) return
      widget = api(element)
      const bind = (event: keyof WidgetAPI['Events'], handler: (data?: { currentPosition?: number }) => void) => {
        bound.push(api.Events[event])
        widget!.bind(api.Events[event], data => { if (alive) handler(data) })
      }
      bind('READY', () => {
        window.clearTimeout(deadline)
        ready = true
        failed = false
        setState('paused')
        playWhenVisible()
      })
      bind('PLAY', () => {
        if (!shouldPlay || document.hidden) widget?.pause()
      })
      bind('PLAY_PROGRESS', data => {
        if (!shouldPlay || document.hidden) { widget?.pause(); return }
        const position = data?.currentPosition ?? 0
        const moved = position > lastPosition
        lastPosition = position
        if (moved && !playing) {
          playing = true
          hasStarted = true
          setState('playing')
        }
      })
      bind('PAUSE', () => { playing = false; setState('paused') })
      bind('FINISH', () => { playing = false; shouldPlay = false; setState('paused') })
      bind('ERROR', fail)
    }).catch(fail)
    return () => {
      alive = false
      window.clearTimeout(deadline)
      document.removeEventListener('pointerup', firstGesture, true)
      document.removeEventListener('keydown', firstGesture, true)
      document.removeEventListener('visibilitychange', visibility)
      for (const event of bound) widget?.unbind(event)
      toggle.current = () => {}
    }
  }, [attempt])

  const playing = state === 'playing'
  const label = state === 'error' ? '重试配乐' : playing ? '暂停配乐' : '播放配乐'
  return <div className="post-music">
    <button type="button" ref={button} className="small-round music-trigger" onClick={() => toggle.current()}
      aria-label={label} aria-pressed={playing} title={label + ' · ' + trackLabel}>
      <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 16.5V6l11-2.5V14M9 9.5l11-2.4" />
        <ellipse cx="6.5" cy="17.5" rx="2.6" ry="2" transform="rotate(-20 6.5 17.5)" />
        <ellipse cx="17.5" cy="15.2" rx="2.6" ry="2" transform="rotate(-20 17.5 15.2)" />
        {!playing && <path className="music-slash" d="m3 3 18 18" />}
      </svg>
    </button>
    <iframe key={attempt} ref={frame} className="music-engine" src={playerUrl} title={trackLabel + ' · SoundCloud'}
      tabIndex={-1} aria-hidden="true" allow="autoplay" referrerPolicy="strict-origin-when-cross-origin" />
  </div>
}
