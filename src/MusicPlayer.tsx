import { useEffect, useId, useRef, useState } from 'react'
import './music.css'

const players = {
  soundcloud: {
    name: 'SoundCloud',
    url: 'https://w.soundcloud.com/player/?url=https%3A%2F%2Fapi.soundcloud.com%2Ftracks%2F1393125511&auto_play=true&color=%23ad8950&show_comments=false&show_reposts=false&show_related=false&visual=false',
    height: 124,
  },
  netease: {
    name: '网易云音乐',
    url: 'https://music.163.com/outchain/player?type=2&id=1999170057&auto=1&height=66',
    height: 86,
  },
}
type Source = keyof typeof players

export default function MusicPlayer() {
  const [source, setSource] = useState<Source|null>(null)
  const [expanded, setExpanded] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const outer = useRef<HTMLDivElement>(null)
  const panelId = useId()
  const player = source ? players[source] : null

  useEffect(() => {
    if (!expanded) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !outer.current?.contains(event.target)) setExpanded(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setExpanded(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [expanded])

  function dismiss(stop: boolean) {
    setExpanded(false)
    if (stop) setSource(null)
    trigger.current?.focus()
  }

  return <div ref={outer} className="post-music">
    <button type="button" className="camera-button music-trigger" ref={trigger}
      aria-expanded={expanded} aria-controls={source ? panelId : undefined}
      aria-label={expanded ? '收起配乐' : '打开配乐 Christmas List'} title="Christmas List · Anson Seabra"
      onClick={() => {
        if (!source) setSource('netease')
        setExpanded(!expanded)
      }}>
      <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M9 16.5V6l11-2.5V14M9 9.5l11-2.4"/>
        <ellipse cx="6.5" cy="17.5" rx="2.6" ry="2" transform="rotate(-20 6.5 17.5)"/>
        <ellipse cx="17.5" cy="15.2" rx="2.6" ry="2" transform="rotate(-20 17.5 15.2)"/>
      </svg><span>听首歌</span>
    </button>
    {source && player && <section className="music-panel" id={panelId} aria-label="圣诞配乐" hidden={!expanded}>
      <div className="music-title">
        <div><h2 lang="en">Christmas List</h2><p lang="en">Anson Seabra</p></div>
        <button type="button" className="music-link" onClick={() => dismiss(false)}>收起</button>
      </div>
      <iframe key={source} title={player.name + ' 播放器 · Christmas List'} src={player.url} height={player.height}
        allow="autoplay; encrypted-media" referrerPolicy="strict-origin-when-cross-origin"/>
      <div className="music-links">
        <button type="button" className="music-link" onClick={() => setSource(source === 'netease' ? 'soundcloud' : 'netease')}>
          换用 {source === 'netease' ? 'SoundCloud' : '网易云'}
        </button>
        <a href="https://music.163.com/song?id=1999170057" target="_blank" rel="noopener noreferrer">歌曲原页</a>
        <button type="button" className="music-link music-stop" onClick={() => dismiss(true)}>停止配乐</button>
      </div>
    </section>}
  </div>
}
