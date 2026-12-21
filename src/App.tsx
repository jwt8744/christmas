import { Component, lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { useAlbum } from './album'
import { Icon, PostalMark } from './Marks'
import WinterSky from './WinterSky'
import PhotoDialog from './PhotoDialog'
import MusicPlayer from './MusicPlayer'
import { useHandGestures } from './useHandGestures'

const TreeScene = lazy(() => import('./TreeScene'))
const FlatTree = lazy(() => import('./FlatTree'))

class SceneBoundary extends Component<{children:ReactNode;onError:()=>void},{failed:boolean}> {
  state = { failed:false }
  static getDerivedStateFromError() { return { failed:true } }
  componentDidCatch() { this.props.onError() }
  render() { return this.state.failed ? null : this.props.children }
}

function Help({onClose}:{onClose:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} className="help-panel" aria-labelledby="help-title" onCancel={onClose}
    onClick={e=>{if(e.target===e.currentTarget){const r=e.currentTarget.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)onClose()}}}>
    <button className="help-close small-round" aria-label="关闭玩法说明" onClick={onClose}><Icon name="close"/></button>
    <h2 id="help-title">怎么玩这棵树</h2>
    <dl>
      <dt><Icon name="orbit"/>转一转</dt><dd>拖动旋转，滚动鼠标或用双指缩放。</dd>
      <dt><Icon name="photo"/>看照片</dt><dd>点树上的相框，或点「拆开照片」。再点照片，就把它挂回树上。</dd>
      <dt><Icon name="hand"/>用手势</dt><dd>点右上角的手掌并允许使用前置摄像头。张开手掌让星光散开，握拳重新成树。移动手掌可以转动树，捏合拇指和食指可以打开或收回正面的照片。</dd>
    </dl>
    <p>摄像头画面只在你的设备上识别。</p>
    <p className="music-credit">配乐 · <a href="https://soundcloud.com/ansonseabra/christmas-list" target="_blank" rel="noreferrer">Anson Seabra《Christmas List》</a></p>
  </dialog>
}

export default function App() {
  const {photos,exportAlbum,status,retry} = useAlbum()
  const [scattered,setScattered] = useState(false)
  const [showPhotos,setShowPhotos] = useState(true)
  const [activeId,setActiveId] = useState<string|null>(null)
  const [closing,setClosing] = useState(false)
  const photoOrigin = useRef({x:0,y:0})
  const lastPointer = useRef<{x:number;y:number}|null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [help,setHelp] = useState(false)
  const [flat,setFlat] = useState(false)
  const [ready,setReady] = useState(false)
  const [noticeHidden,setNoticeHidden] = useState(false)
  const motionRef = useRef({x:0,y:0})
  const front = useRef<string|null>(null)
  const mainButton = useRef<HTMLButtonElement>(null)
  const albumOpener = useRef<HTMLElement|null>(null)
  const gestures = useHandGestures({
    onScatter(value) { if (!help && !activeId) setScattered(value) },
    onMove(x,y) { motionRef.current={x,y} },
    onPinch() {
      if (help) return
      if (activeId) {closePhoto();return}
      if (showPhotos) openFront()
    },
  })
  const activeIndex = photos.findIndex(photo => photo.id === activeId)
  const active = photos[activeIndex]
  const onFront = useCallback((id:string)=>{front.current=id},[])
  const markReady = useCallback(()=>setReady(true),[])
  const useFlat = useCallback(()=>setFlat(true),[])
  const openPhoto = useCallback((id:string, origin?:{x:number;y:number})=>{
    const rect = stage.current?.getBoundingClientRect()
    photoOrigin.current = origin ?? lastPointer.current ?? {x:rect ? rect.left+rect.width*0.54 : innerWidth*0.58,y:rect ? rect.top+rect.height*0.58 : innerHeight*0.5}
    lastPointer.current=null
    setClosing(false)
    albumOpener.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setActiveId(id)
  },[])
  function closePhoto(){ setClosing(true) }
  function finishClose(){
    setActiveId(null)
    setClosing(false)
    requestAnimationFrame(() => {
      const target=albumOpener.current
      if(target && target.isConnected && target!==document.body && target.tabIndex>=0) target.focus()
      else mainButton.current?.focus()
    })
  }
  function openFront() {
    if (status !== 'ready') return
    const id = photos.find(p => p.id === front.current)?.id
      ?? photos.find(p => p.id === 'taotao-postcard')?.id
      ?? photos[0]?.id
    if (id) {lastPointer.current=null;setShowPhotos(true);openPhoto(id)}
  }
  function advance(step:number) {
    setActiveId(photos[(activeIndex+step+photos.length)%photos.length].id)
  }
  const sceneProps={scattered,showPhotos:showPhotos && status === 'ready',photos,activeId,onSelect:openPhoto,onFrontChange:onFront,motionRef}
  const handRunning=gestures.status==='active'||gestures.status==='loading'
  const handLabel=gestures.status==='active'?'关闭手势':gestures.status==='loading'?'取消开启':'开启手势'

  return <main className="postcard">
    <WinterSky paused={!!active || help}/>
    <div aria-hidden="true" className="paper-frame"><i/><i/><i/><i/></div>
    <header className="masthead">
      <div className="wordmark"><PostalMark/><div><span>冬日邮局</span><small>WINTER POST</small></div></div>
      <div className="header-actions">
        <MusicPlayer/>
        <button className={'camera-button'+(handRunning?' is-on':'')} aria-pressed={handRunning}
          onClick={()=>{setNoticeHidden(false); if(handRunning) gestures.stop(); else gestures.start()}}>
          <Icon name="hand" size={17}/><span>{handLabel}</span>
        </button>
        <button className="small-round" aria-label="查看玩法说明" title="玩法说明" onClick={()=>setHelp(true)}><Icon name="help" size={21}/></button>
      </div>
    </header>
    <div ref={stage} className="stage" aria-label="可拖动的圣诞树" onPointerDownCapture={e=>{lastPointer.current={x:e.clientX,y:e.clientY}}}>
      {!ready && !flat && <img alt="" className="scene-poster" src={import.meta.env.BASE_URL+'tree-preview.webp'} />}
      <Suspense fallback={null}>
        {flat ? <FlatTree {...sceneProps}/> :
          <SceneBoundary onError={useFlat}><TreeScene {...sceneProps} onReady={markReady} onError={useFlat}/></SceneBoundary>}
      </Suspense>
    </div>
    <section className="dedication" aria-label="圣诞贺词">
      <h1 className="greeting" lang="en"><span>Merry</span> <span>Christmas</span></h1>
      <div className="gold-rule" aria-hidden="true"><i/><b>✦</b><i/></div>
      <p>给你的一棵圣诞树。<br/>愿这个冬天，总有一盏灯为你亮着。</p>
      {status === 'invalid' ? <p role="status">请打开收到的完整礼物链接。</p> :
        <button ref={mainButton} className="open-album" disabled={status === 'loading'} onClick={status === 'error' ? retry : openFront}>
          <Icon name="photo" size={21}/>
          {status === 'loading' ? '正在加载照片…' : status === 'error' ? '照片加载失败，点此重试' : '拆开照片'}
        </button>}
    </section>
    <footer className="postcard-footer">
      <div className="post-date" aria-label="2026 年 12 月 25 日"><span className="date-star" aria-hidden="true">✧</span><time dateTime="2026-12-25">DEC. 25 <i/> 2026</time></div>
      <div className="tree-tools">
        <div className="toolbar" role="group" aria-label="圣诞树控制">
          <button onClick={()=>setScattered(v=>!v)} aria-pressed={scattered}><Icon name={scattered?'tree':'sparkle'} size={18}/>{scattered?'聚成圣诞树':'散作星光'}</button>
          <i aria-hidden="true"/>
          <button onClick={()=>setShowPhotos(v=>!v)} aria-pressed={showPhotos}><Icon name={showPhotos?'eye':'hidden'} size={18}/>{showPhotos?'隐藏照片':'显示照片'}</button>
        </div>
        <span className="orbit-hint"><Icon name="orbit" size={14}/><span className="desktop-hint">拖动旋转 · 滚轮缩放</span><span className="touch-hint">拖动旋转 · 双指缩放</span></span>
      </div>
    </footer>
    {gestures.status!=='off' && !noticeHidden && <div className="hand-note" role="status"><span>{gestures.message || '正在开启手势…'}{gestures.status==='active'&& <small>张手散开 · 握拳成树 · 捏合看照片</small>}</span>
      <button className="small-round" aria-label="收起手势提示" onClick={()=>setNoticeHidden(true)}><Icon name="close" size={15}/></button></div>}
    {help && <Help onClose={()=>setHelp(false)}/>}
    {active && <PhotoDialog photo={active} position={activeIndex + 1} total={photos.length}
      origin={photoOrigin.current} closing={closing} onAfterClose={finishClose} onClose={closePhoto}
      onNext={()=>advance(1)} onPrevious={()=>advance(-1)} onExport={exportAlbum}/>}
  </main>
}
