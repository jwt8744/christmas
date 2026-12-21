import { useEffect, useRef, useState } from 'react'
import { Icon } from './Marks'
import './music.css'

const playerUrl = 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F1393125511'
  + '&auto_play=false&show_artwork=false&sharing=false&liking=false&download=false&buying=false&show_comments=false&show_playcount=false'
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
    const timeout = window.setTimeout(fail, 12000)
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

const labels = {
  paused: '播放配乐',
  loading: '正在加载配乐，点击取消',
  playing: '暂停配乐',
  blocked: '收起播放提示',
  error: '重试配乐',
}
type Playback = keyof typeof labels

export default function MusicPlayer() {
  const container = useRef<HTMLDivElement>(null)
  const frame = useRef<HTMLIFrameElement>(null)
  const toggle = useRef<() => void>(() => {})
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Playback>('paused')
  const [showError, setShowError] = useState(false)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    let alive = true
    let ready = false
    let shouldPlay = true
    let manual = attempt > 0
    let hasStarted = false
    let lastPosition = 0
    let playback: Playback = manual ? 'loading' : 'paused'
    let widget: Widget | undefined
    let startTimer: number | undefined
    const bound: string[] = []
    const update = (next: Playback) => {
      playback = next
      setState(next)
    }
    const fail = () => {
      if (!alive || playback === 'error') return
      window.clearTimeout(deadline)
      window.clearTimeout(startTimer)
      shouldPlay = false
      update('error')
      setShowError(manual || hasStarted)
      widget?.pause()
    }
    const deadline = window.setTimeout(fail, 16000)
    // A cross-origin play command can be rejected even after a tap in the parent page.
    // Keep this exact widget mounted so the user can grant playback inside its frame.
    const requestDirectTap = () => {
      if (!manual || !shouldPlay || document.hidden || playback !== 'loading') return
      window.clearTimeout(startTimer)
      update('blocked')
    }
    const playWhenVisible = () => {
      if (!ready || !shouldPlay || document.hidden || playback === 'blocked') return
      if (manual) {
        window.clearTimeout(startTimer)
        startTimer = window.setTimeout(requestDirectTap, 6500)
      }
      widget?.play()
    }
    const pause = () => {
      shouldPlay = false
      manual = false
      window.clearTimeout(startTimer)
      update('paused')
      if (ready) widget?.pause()
    }
    toggle.current = () => {
      if (playback === 'error') {
        setShowError(false)
        update('loading')
        setAttempt(count => count + 1)
      } else if (playback === 'paused') {
        manual = true
        shouldPlay = true
        update('loading')
        playWhenVisible()
      } else {
        pause()
      }
    }
    const firstGesture = (event: Event) => {
      if (!event.isTrusted || container.current?.contains(event.target as Node)) return
      if (playback === 'blocked') pause()
      else if (!hasStarted && !manual) playWhenVisible()
    }
    const visibility = () => {
      if (document.hidden) {
        window.clearTimeout(startTimer)
        if (ready) widget?.pause()
      } else playWhenVisible()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && playback === 'blocked') pause()
    }

    document.addEventListener('pointerup', firstGesture, true)
    document.addEventListener('keydown', firstGesture, true)
    document.addEventListener('keydown', escape)
    document.addEventListener('visibilitychange', visibility)
    void loadWidgetAPI().then(api => {
      if (!alive || playback === 'error') return
      widget = api(element)
      const bind = (event: keyof WidgetAPI['Events'], handler: (data?: { currentPosition?: number }) => void) => {
        bound.push(api.Events[event])
        widget!.bind(api.Events[event], data => { if (alive && playback !== 'error') handler(data) })
      }
      bind('READY', () => {
        window.clearTimeout(deadline)
        ready = true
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
        if (moved && playback !== 'playing') {
          window.clearTimeout(startTimer)
          hasStarted = true
          manual = false
          update('playing')
        }
      })
      bind('PAUSE', () => {
        if (playback === 'playing') update('paused')
        else requestDirectTap()
      })
      bind('FINISH', () => {
        lastPosition = 0
        shouldPlay = false
        update('paused')
      })
      bind('ERROR', fail)
    }).catch(fail)
    return () => {
      alive = false
      window.clearTimeout(deadline)
      window.clearTimeout(startTimer)
      document.removeEventListener('pointerup', firstGesture, true)
      document.removeEventListener('keydown', firstGesture, true)
      document.removeEventListener('keydown', escape)
      document.removeEventListener('visibilitychange', visibility)
      for (const event of bound) widget?.unbind(event)
      toggle.current = () => {}
    }
  }, [attempt])

  useEffect(() => {
    if (!showError) return
    const timeout = window.setTimeout(() => setShowError(false), 5000)
    return () => window.clearTimeout(timeout)
  }, [showError])

  const playing = state === 'playing'
  const blocked = state === 'blocked'
  const label = labels[state]
  return <div className="post-music" ref={container}>
    <button type="button" className="small-round music-trigger" onClick={() => toggle.current()}
      aria-label={label} aria-pressed={playing} title={label + ' · ' + trackLabel}>
      {state === 'loading' ? <span aria-hidden="true" className="music-spinner" /> : (
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M9 16.5V6l11-2.5V14M9 9.5l11-2.4" />
          <ellipse cx="6.5" cy="17.5" rx="2.6" ry="2" transform="rotate(-20 6.5 17.5)" />
          <ellipse cx="17.5" cy="15.2" rx="2.6" ry="2" transform="rotate(-20 17.5 15.2)" />
          {!playing && <path className="music-slash" d="m3 3 18 18" />}
        </svg>
      )}
    </button>
    <div role="status" className="music-feedback">
      {state === 'loading' && '正在加载《Christmas List》…'}
      {showError && '暂时连不上音乐，点音符重试'}
    </div>
    <div className={'music-unlock' + (blocked ? ' is-open' : '')} aria-hidden={!blocked}>
      {blocked && <div className="music-instruction">
        <span role="status">点下方播放键，开启圣诞配乐</span>
        <button type="button" aria-label="关闭播放提示" onClick={() => toggle.current()}><Icon name="close" size={16}/></button>
      </div>}
      <iframe key={attempt} ref={frame} className="music-engine" src={playerUrl} title={trackLabel}
        tabIndex={blocked ? 0 : -1} allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin" />
    </div>
  </div>
}
