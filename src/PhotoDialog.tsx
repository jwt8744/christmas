import { useEffect, useLayoutEffect, useRef, useState } from 'react'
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
  onExport?: (format?: 'photo' | 'json') => Promise<{blob: Blob; extension: 'jpg' | 'html' | 'json'}>
  onImport?: (file: File) => Promise<void>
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

function Editor({ photo, onCancel, onSave, onImport, onExport, onRestore }: Pick<Props, 'photo' | 'onSave' | 'onImport' | 'onExport'> & { onCancel: () => void; onRestore: () => void }) {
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
    {(onExport || onImport) && <details className="album-backup">
      <summary>相册备份</summary>
      <p>JSON 备份用于恢复已保存的照片和留言。</p>
      <div>
        {onImport && <label className="album-restore">恢复旧备份
          <input type="file" accept=".json,.jsonl,application/json" aria-label="恢复旧备份" disabled={busy}
            onChange={async event => {
              const file = event.currentTarget.files?.[0]
              event.currentTarget.value = ''
              if (!file) return
              setError('')
              setBusy(true)
              try { await onImport(file); onRestore() }
              catch (cause) { setError(cause instanceof Error ? cause.message : '没有读到相册备份。') }
              finally { setBusy(false) }
            }} />
        </label>}
        {onExport && <button className="album-link" type="button" disabled={busy} onClick={async () => {
          setError('')
          setBusy(true)
          try { await onExport('json') }
          catch (cause) { setError(cause instanceof Error ? cause.message : '没能保存备份，请重试。') }
          finally { setBusy(false) }
        }}>备份为 JSON</button>}
      </div>
    </details>}
    {error && <p className="album-error" role="alert">{error}</p>}
    <div className="album-editor-actions">
      <button type="button" className="album-link" onClick={onCancel}>取消</button>
      <button className="album-save" disabled={busy} type="submit">保存照片</button>
    </div>
  </form>
}

export default function PhotoDialog({ photo, origin, closing = false, onClose, onAfterClose, onSave, onNext, onPrevious, onExport, onImport }: Props) {
  const dialog = useRef<HTMLDialogElement>(null)
  const flight = useRef<HTMLDivElement>(null)
  const animation = useRef<Animation | null>(null)
  const transition = useRef({ origin, onAfterClose })
  const [editingId, setEditingId] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)
  const [notice, setNotice] = useState('')
  const [preview, setPreview] = useState('')
  const previewBack = useRef<HTMLButtonElement>(null)
  const exportButton = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    if (!preview) return
    dialog.current?.scrollTo(0, 0)
    previewBack.current?.focus({ preventScroll:true })
    return () => URL.revokeObjectURL(preview)
  }, [preview])
  function closePreview() {
    setPreview('')
    requestAnimationFrame(() => exportButton.current?.focus())
  }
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

  return <dialog ref={dialog} className="album-dialog" data-closing={closing} aria-label={preview ? '圣诞相册长图' : editing ? '编辑拍立得' : '圣诞拍立得'}
    onCancel={event => {
      event.preventDefault()
      if (closing) return
      if (preview) closePreview()
      else if (editing) setEditingId(null)
      else onClose()
    }}
    onClick={event => { if (event.target === event.currentTarget && !editing && !closing) { if (preview) closePreview(); else onClose() } }}
    onKeyDown={event => {
      if (closing || editing || preview || event.altKey || event.metaKey || event.ctrlKey) return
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
        <button type="button" ref={previewBack} className="album-link" onClick={closePreview}>返回照片</button>
      </header>
      <img src={preview} alt="整本圣诞相册长图，包含树上的照片与留言" />
    </div> : <div className="album-content">
      <div className="album-topline">
        <span>圣诞拍立得</span>
        <button type="button" className="album-icon" aria-label="收起照片" title="收起照片" onClick={onClose}><AlbumIcon kind="close" /></button>
      </div>
      {editing ? <Editor key={photo.id} photo={photo} onSave={onSave} onImport={onImport} onExport={onExport}
        onCancel={() => setEditingId(null)} onRestore={() => {
          setNotice('已在本机恢复备份里的照片和留言。')
          setEditingId(null)
        }} /> :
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
            <button type="button" ref={exportButton} disabled={exporting} onClick={async () => {
              setNotice('')
              setExporting(true)
              try {
                const result = await onExport()
                if (result.extension === 'jpg') setPreview(URL.createObjectURL(result.blob))
                else setNotice('照片较多，已保存为离线相册网页。用浏览器打开即可查看。')
              } catch (cause) { setNotice(cause instanceof Error ? cause.message : '没能生成相册长图，请再试一次。') }
              finally { setExporting(false) }
            }}>{exporting ? '正在生成相册…' : '保存相册长图'}</button>
            <p role="status">{notice}</p>
          </div>}
        </>}
    </div>}
  </dialog>
}
