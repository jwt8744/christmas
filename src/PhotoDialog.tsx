import { useLayoutEffect, useRef, useState } from 'react'
import { preparePhoto, type AlbumPhoto } from './album'
import './album.css'

type Props = {
  photo: AlbumPhoto
  origin?: { x: number; y: number }
  closing?: boolean
  onAfterClose?: () => void
  onClose: () => void
  onSave: (src: string, caption: string) => void
  onNext: () => void
  onPrevious: () => void
  onExport?: () => Promise<void>
}

function AlbumIcon({ kind }: { kind: 'left' | 'right' | 'close' | 'edit' }) {
  const paths = {
    left: 'm14.5 5-7 7 7 7',
    right: 'm9.5 5 7 7-7 7',
    close: 'm6 6 12 12M18 6 6 18',
    edit: 'm14 5 5 5M4 20l4.5-1 12-12a2 2 0 0 0-3.5-3.5l-12 12L4 20Z',
  }
  return <svg width="20" height="20" viewBox="0 0 24 24" fill="none" aria-hidden="true">
    <path d={paths[kind]} stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
}

function Editor({ photo, onCancel, onSave }: Pick<Props, 'photo' | 'onSave'> & { onCancel: () => void }) {
  const [src, setSrc] = useState(photo.src)
  const [caption, setCaption] = useState(photo.caption)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form className="album-editor" onSubmit={event => {
    event.preventDefault()
    try {
      onSave(src, caption)
      onCancel()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '没能保存，请再试一次。')
    }
  }}>
    <h2>写在照片下面</h2>
    <label className="album-file">
      <img src={src} alt="照片预览" />
      <span>{busy ? '正在读取…' : '换一张照片'}</span>
      <input aria-label="换一张照片" type="file" accept="image/jpeg,image/png,image/webp,image/avif,image/heic,image/heif" disabled={busy} onChange={async event => {
        const file = event.currentTarget.files?.[0]
        event.currentTarget.value = ''
        if (!file) return
        setBusy(true)
        setError('')
        try {
          setSrc(await preparePhoto(file))
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : '没能读取照片，请再试一次。')
        } finally {
          setBusy(false)
        }
      }} />
    </label>
    <label className="album-field">给你的一句话
      <textarea autoFocus rows={2} maxLength={80} value={caption} onChange={event => setCaption(event.target.value)} />
    </label>
    <p className="album-note">修改会保存在这台设备上。</p>
    {error && <p className="album-error" role="alert">{error}</p>}
    <div className="album-editor-actions">
      <button type="button" className="album-link" onClick={onCancel}>取消</button>
      <button className="album-save" disabled={busy} type="submit">保存照片</button>
    </div>
  </form>
}

export default function PhotoDialog({ photo, origin, closing = false, onClose, onAfterClose, onSave, onNext, onPrevious, onExport }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const flight = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)
  const transition = useRef({ origin, onAfterClose })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const editing = editingId === photo.id && !closing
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

  return <dialog ref={dialog} className="album-dialog" data-closing={closing} aria-label={editing ? '编辑拍立得' : '圣诞拍立得'}
    onCancel={event => {
      event.preventDefault()
      if (closing) return
      if (editing) setEditingId(null)
      else onClose()
    }}
    onClick={event => { if (event.target === event.currentTarget && !editing && !closing) onClose() }}
    onKeyDown={event => {
      if (closing || editing || event.altKey || event.metaKey || event.ctrlKey) return
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'ArrowLeft') onPrevious()
        else onNext()
      }
    }}>
    <div className="album-content">
      <div className="album-topline">
        <span>圣诞拍立得</span>
        <button type="button" className="album-icon" aria-label="收起照片" title="收起照片" onClick={onClose}><AlbumIcon kind="close" /></button>
      </div>
      {editing ? <Editor key={photo.id} photo={photo} onSave={onSave} onCancel={() => setEditingId(null)} /> :
        <>
          <div ref={flight} className="album-flight">
            <button type="button" key={photo.id} className="album-print" aria-label="收起照片，回到树上" onClick={onClose}>
              <img src={photo.src} alt={photo.alt ?? (photo.caption || '你的圣诞照片')} />
              <span className="album-caption">{photo.caption || '　'}</span>
            </button>
          </div>
          <nav className="album-controls" aria-label="拍立得操作">
            <button className="album-icon" type="button" aria-label="上一张照片" title="上一张照片" onClick={onPrevious}><AlbumIcon kind="left" /></button>
            <button className="album-edit-link" type="button" onClick={() => { setNotice(''); setEditingId(photo.id) }}><AlbumIcon kind="edit" />换照片 · 写一句话</button>
            <button className="album-icon" type="button" aria-label="下一张照片" title="下一张照片" onClick={onNext}><AlbumIcon kind="right" /></button>
          </nav>
          {onExport && <div className="album-export">
            <button type="button" disabled={exporting} onClick={async () => {
              setNotice('')
              setExporting(true)
              try {
                await onExport()
                setNotice('将下载的 christmas-album.json 放入项目的 public 文件夹，重新发布即可送出。')
              } catch { setNotice('没能导出相册，请再试一次。') }
              finally { setExporting(false) }
            }}>{exporting ? '正在导出…' : '导出整本相册'}</button>
            <p role="status">{notice}</p>
          </div>}
        </>}
    </div>
  </dialog>
}
