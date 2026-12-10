import type { CSSProperties } from 'react'

const icons = {
  photo: <><rect x="3.5" y="3.5" width="16" height="16" rx="2" transform="rotate(-8 11 11)"/><path d="m6.5 14 3.1-4 2.5 2.6 2-2 2.9 3.4M7 16.5l10-1.4"/><circle cx="13.9" cy="7.5" r="1"/></>,
  hand: <path d="M7.3 12.4V6.6a1.45 1.45 0 0 1 2.9 0v4.6-6.6a1.45 1.45 0 0 1 2.9 0v6.3-5.2a1.4 1.4 0 0 1 2.8 0v5.6-3.7a1.4 1.4 0 0 1 2.8 0v5.7c0 4.8-2.1 7.4-6.1 7.4-2.6 0-4.1-1.1-5.5-3.1l-3.6-5a1.5 1.5 0 0 1 2.3-1.9l2.4 2.7"/>,
  help: <><circle cx="12" cy="12" r="8.7"/><path d="M9.3 9.2c.1-3.5 5.8-3.5 5.8-.1 0 1.8-2.9 2.3-2.9 4.4"/><circle cx="12.15" cy="16.6" r=".85" fill="currentColor" stroke="none"/></>,
  sparkle: <><path d="m10 4 1.45 5.35L16 11l-4.55 1.65L10 18l-1.45-5.35L4 11l4.55-1.65zM17.6 2.8l.7 2.1 2.1.8-2.1.75-.7 2.1-.72-2.1-2.1-.75 2.1-.8z"/><path d="m18.4 14.6.7 2.2 2.1.75-2.1.75-.7 2.2-.7-2.2-2.1-.75 2.1-.75z"/></>,
  tree: <><path d="m12 2-5.1 6.2h2.2l-4.5 5.2H8l-4 4.8h16l-4-4.8h3.4l-4.5-5.2h2.2zM12 18.2v3"/></>,
  eye: <><path d="M2.5 12s3.3-6.1 9.5-6.1 9.5 6.1 9.5 6.1-3.3 6.1-9.5 6.1S2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="2.5"/></>,
  hidden: <><path d="M3 12s1.2-2.2 3.7-3.9m3.2-1.7c.7-.2 1.4-.3 2.1-.3 6.2 0 9.1 5.9 9.1 5.9s-.9 1.7-2.9 3.3m-3.4 2.1c-.9.4-1.8.5-2.8.5-6.2 0-9-5.9-9-5.9M3 3l18 18"/></>,
  close: <path d="m5.5 5.5 13 13m0-13-13 13"/>,
  orbit: <><ellipse cx="12" cy="12" rx="9" ry="4.1" transform="rotate(-26 12 12)"/><path d="M9 6.2c1.2-1.4 2.5-2.1 3.8-1.7 2.2.6 3 4.5 1.8 8.6s-3.8 7-6 6.4c-1.3-.4-2.1-1.9-2.2-4"/></>,
}
export function Icon({name, size=20}: {name:keyof typeof icons;size?:number}) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.45" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{icons[name]}</svg>
}

export function PostalMark() {
  return <svg width="45" height="45" viewBox="0 0 48 48" fill="none" aria-hidden="true">
    <g stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" strokeLinecap="round">
      <path d="m5 19 12.8 3.9 5.1 10.8 15.7-16.1-12.5 3.2-7.5-9.1 1 8.4-8.4-6 3.6 6.7z"/>
      <path d="m17.8 22.9 7.9 2.1 12.9-7.4M23 33.7l2.7-8.7M37.4 15.8l2.4-3.1m-2.1 7.5 4.6.4M23.2 37l-2.3 3.6M13.3 26.5l-6-1.4"/>
      <path d="m35.6 5.5.9 2.9 2.8.9-2.8.9-.9 2.9-.9-2.9-2.8-.9 2.8-.9z" fill="currentColor" stroke="none"/>
    </g>
  </svg>
}

export function Starlight() {
  const stars = Array.from({length:76},(_,i)=>{
    const fraction=(n:number)=>{const v=Math.sin((i+8)*n)*43758.5453;return v-Math.floor(v)}
    const style={left:fraction(127.1)*100+'%',top:fraction(311.7)*100+'%',opacity:.14+fraction(81.1)*.48,'--p':(fraction(25.8)*5+2)+'s'} as CSSProperties
    return <i className={i%12===0?'sky-cross':''} style={style} key={i}/>
  })
  return <div className="starlight" aria-hidden="true">{stars}</div>
}
