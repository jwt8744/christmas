import { useEffect, useRef, useState } from 'react'
import './music.css'

const song = '1999170057'
export const songPage = 'https://music.163.com/song?id=' + song
const audioUrl = 'https://music.163.com/song/media/outer/url?id=' + song + '.mp3'
const trackLabel = 'Christmas List · Anson Seabra'
const labels = {
  paused: '播放配乐',
  loading: '正在加载配乐，点击取消',
  playing: '暂停配乐',
  error: '重试配乐',
}
type Playback = keyof typeof labels

export default function MusicPlayer() {
  const container = useRef<HTMLDivElement>(null)
  const player = useRef<HTMLAudioElement>(null)
  const toggle = useRef<() => void>(() => {})
  const [state, setState] = useState<Playback>('paused')
  const [showError, setShowError] = useState(false)

  useEffect(() => {
    const audio = player.current!
    let intent = true
    let started = false
    let manual = false
    let generation = 0
    let timer: number | undefined
    let notice: number | undefined

    function stop(next: Playback = 'paused') {
      generation++
      intent = false
      window.clearTimeout(timer)
      audio.pause()
      setState(next)
    }
    function failed() {
      if (!intent) return
      stop('error')
      if (manual || started) {
        setShowError(true)
        notice = window.setTimeout(() => setShowError(false), 5500)
      }
    }
    function waiting() {
      if (!intent) return
      if (manual || started) setState('loading')
      window.clearTimeout(timer)
      timer = window.setTimeout(failed, 20000)
    }
    function playing() {
      if (!intent || document.hidden) { audio.pause(); return }
      window.clearTimeout(timer)
      started = true
      setShowError(false)
      setState('playing')
    }
    function paused() {
      // Keep the icon in sync with OS interruptions and external media controls.
      if (audio.paused && !document.hidden && intent && started) stop()
    }
    function play() {
      if (!intent || document.hidden) return
      const attempt = ++generation
      window.clearTimeout(notice)
      setShowError(false)
      if (audio.error) audio.load()
      waiting()
      // Keep play() inside the tap handler. Awaiting a network call loses iOS activation.
      void audio.play().catch(error => {
        if (attempt !== generation) return
        if (error.name === 'NotAllowedError' && !manual) {
          window.clearTimeout(timer)
          setState('paused')
        } else failed()
      })
    }

    toggle.current = () => {
      if (intent && (started || manual)) { stop(); return }
      manual = true
      intent = true
      play()
    }
    const firstGesture = (event: Event) => {
      if (event.isTrusted && !container.current?.contains(event.target as Node)) tryAutoplay()
    }
    const tryAutoplay = () => {
      if (!started && !manual && intent) play()
    }
    const visibility = () => {
      if (document.hidden) {
        generation++
        window.clearTimeout(timer)
        audio.pause()
        setState('paused')
      } else if (intent) play()
    }
    audio.addEventListener('playing', playing)
    audio.addEventListener('waiting', waiting)
    audio.addEventListener('pause', paused)
    audio.addEventListener('error', failed)
    document.addEventListener('WeixinJSBridgeReady', tryAutoplay)
    document.addEventListener('touchend', firstGesture, true)
    document.addEventListener('click', firstGesture, true)
    document.addEventListener('keydown', firstGesture, true)
    document.addEventListener('visibilitychange', visibility)
    tryAutoplay()
    return () => {
      generation++
      window.clearTimeout(timer)
      window.clearTimeout(notice)
      audio.removeEventListener('playing', playing)
      audio.removeEventListener('waiting', waiting)
      audio.removeEventListener('pause', paused)
      audio.removeEventListener('error', failed)
      document.removeEventListener('WeixinJSBridgeReady', tryAutoplay)
      document.removeEventListener('touchend', firstGesture, true)
      document.removeEventListener('click', firstGesture, true)
      document.removeEventListener('keydown', firstGesture, true)
      document.removeEventListener('visibilitychange', visibility)
      audio.pause()
      toggle.current = () => {}
    }
  }, [])

  const playing = state === 'playing'
  const label = labels[state]
  return <div className="post-music" ref={container}>
    <audio ref={player} src={audioUrl} preload="none" playsInline />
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
  </div>
}
