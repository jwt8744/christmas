import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import type { AlbumPhoto } from './album'
import './album.css'

type Props = {
  photo: AlbumPhoto
  position: number
  total: number
  origin?: { x: number; y: number }
  closing?: boolean
  onAfterClose?: () => void
  onClose: () => void
  onNext: () => void
  onPrevious: () => void
  onExport: () => Promise<{ blob: Blob; extension: 'jpg' | 'html' }>
}

function AlbumIcon({ kind }: { kind: 'left' | 'right' | 'close' | 'download' }) {
  const paths = {
    left: 'm14.5 5-7 7 7 7',
    right: 'm9.5 5 7 7-7 7',
    close: 'm6 6 12 12M18 6 6 18',
    download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  }
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={paths[kind]} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

export default function PhotoDialog({
  photo, position, total, origin, closing = false, onClose, onAfterClose, onNext, onPrevious, onExport,
}: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const flight = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)
  const transition = useRef({ origin, onAfterClose })
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState('')
  const previewBack = useRef<HTMLButtonElement>(null)
  const exportButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    if (!preview) return
    dialog.current?.scrollTo(0, 0)
    previewBack.current?.focus({ preventScroll: true })
    return () => URL.revokeObjectURL(preview)
  }, [preview])

  function dismiss() {
    if (closing) return
    if (!preview) {
      onClose()
      return
    }
    setPreview('')
    requestAnimationFrame(() => exportButton.current?.focus())
  }

  async function saveAlbum() {
    setNotice('')
    setExporting(true)
    try {
      const result = await onExport()
      if (!dialog.current?.open) return
      if (result.extension === 'jpg') setPreview(URL.createObjectURL(result.blob))
      else setNotice('已保存为离线相册网页，用浏览器打开即可查看。')
    } catch (cause) {
      setNotice(cause instanceof Error ? cause.message : '没能生成相册长图，请再试一次。')
    } finally {
      setExporting(false)
    }
  }

  useLayoutEffect(() => {
    transition.current = { origin, onAfterClose }
  }, [origin, onAfterClose])
  useLayoutEffect(() => {
    const element = dialog.current
    if (!element || element.open) return
    element.showModal()
    return () => {
      animation.current?.cancel()
      element.close()
    }
  }, [])

  useLayoutEffect(() => {
    const frame = flight.current
    const complete = () => { if (closing) transition.current.onAfterClose?.() }
    if (!frame || !frame.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      animation.current?.cancel()
      complete()
      return
    }
    // A quick second click can turn the photo back while it is still in flight.
    const midway = animation.current?.playState === 'running'
      ? { transform: getComputedStyle(frame).transform, opacity: getComputedStyle(frame).opacity }
      : undefined
    animation.current?.cancel()
    const rect = frame.getBoundingClientRect()
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
    const point = transition.current.origin ?? { x: center.x, y: center.y - rect.height * .2 }
    const dx = point.x - center.x
    const dy = point.y - center.y
    const turn = dx < 0 ? -1 : 1
    const atTree = {
      transform: `translate3d(${dx}px, ${dy}px, 0) perspective(900px) rotateY(${24 * turn}deg) rotateZ(${7 * turn}deg) scale(.12)`,
      opacity: .65,
    }
    const atReader = { transform: 'none', opacity: 1 }
    const running = frame.animate(closing ? [midway ?? atReader, atTree] : [atTree, atReader], {
      duration: closing ? 245 : 360,
      easing: closing ? 'cubic-bezier(.46,.02,.72,.97)' : 'cubic-bezier(.18,.76,.19,1)',
      fill: closing ? 'forwards' : 'none',
    })
    animation.current = running
    running.finished.then(complete, () => {})
  }, [closing])

  return <dialog ref={dialog} className="album-dialog" data-closing={closing} aria-label={preview ? '圣诞相册长图' : '圣诞拍立得'}
    onCancel={event => { event.preventDefault(); dismiss() }}
    onClick={event => { if (event.target === event.currentTarget || event.target === flight.current) dismiss() }}
    onKeyDown={event => {
      if (closing || preview || total < 2 || event.altKey || event.metaKey || event.ctrlKey) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'ArrowLeft') onPrevious()
        else onNext()
      }
    }}>
    {preview ? <div className="album-long-preview">
      <header>
        <div><h2>圣诞相册</h2><p>长按图片或右键保存，也可以在下载中打开 JPG 文件。</p></div>
        <button type="button" ref={previewBack} className="album-link" onClick={dismiss}>返回照片</button>
      </header>
      <img src={preview} alt="整本圣诞相册长图，包含树上的照片与留言" />
    </div> : <div className="album-content">
      <div className="album-topline">
        <span>圣诞拍立得</span>
        {total > 1 && <span className="album-count" aria-live="polite">{position} / {total}</span>}
        <button type="button" className="album-icon" aria-label="收起照片" title="收起照片" onClick={onClose}><AlbumIcon kind="close" /></button>
      </div>
      <div ref={flight} className="album-flight">
        <button type="button" key={photo.id} className="album-print" aria-label="收起照片，回到树上" onClick={onClose}
          style={{ '--photo-ratio': photo.ratio ?? 1 } as CSSProperties}>
          <img src={photo.src} alt={photo.alt ?? (photo.caption || '圣诞照片')} />
          <span className="album-caption">{photo.caption}</span>
        </button>
      </div>
      <nav className="album-controls" aria-label="拍立得操作">
        {total > 1 && <button className="album-icon" type="button" aria-label="上一张照片" title="上一张照片" onClick={onPrevious}><AlbumIcon kind="left" /></button>}
        <button type="button" className="album-export" ref={exportButton} disabled={exporting} onClick={saveAlbum}>
          <AlbumIcon kind="download" />{exporting ? '正在生成相册…' : '保存相册长图'}
        </button>
        {total > 1 && <button className="album-icon" type="button" aria-label="下一张照片" title="下一张照片" onClick={onNext}><AlbumIcon kind="right" /></button>}
      </nav>
      <p className="album-notice" role="status">{notice}</p>
    </div>}
  </dialog>
}
