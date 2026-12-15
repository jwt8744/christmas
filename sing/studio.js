import { SingerMic } from './mic.js'
import { initPhoto } from './photo.js'

const $ = id => document.getElementById(id)
const left = $('left'), center = $('center'), right = $('right')
const player = $('player'), seek = $('seek'), wave = $('wave')
const model = { delay: 3, shape: '原图比例', stage: 'idle', busy: false }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const LIMIT = 600
let take, video, url, stamp, wavePeaks, runId = 0, level = 0, lock
let saved = false, handle, clock = -1, nextPaint = 0
const mic = new SingerMic({
  onLevel: n => { level = Math.max(level, n) },
  onInterrupted(reason) {
    if (model.stage === 'recording') {
      setStage('paused')
      notify(reason)
    }
  },
})
const photo = initPhoto({
  onError: notify,
  onBusy(busy) {
    model.busy = busy
    center.disabled = right.disabled = busy
    $('status').textContent = busy ? '正在读取照片' : ''
    if (busy) notify('')
  },
  onShape(text) {
    model.shape = text
    if (model.stage === 'idle') setStage('idle')
  },
})
const embedded = /MicroMessenger|QQ\//i.test(navigator.userAgent)

function notify(text) {
  $('message').textContent = text
  $('message').hidden = !text
}

function openDialog(id) {
  if (id !== 'movie') player.pause()
  $(id).showModal()
}
$('openLetter').onclick = () => openDialog('letter')
$('help').onclick = () => openDialog('info')
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.querySelector('.dismiss').onclick = () => dialog.close()
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return
    const r = dialog.getBoundingClientRect()
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close()
  })
}
function editDelay() {
  for (const option of document.querySelectorAll('[data-count]')) {
    const n = Number(option.dataset.count)
    option.setAttribute('aria-pressed', n === model.delay)
    option.onclick = () => {
      model.delay = n
      $('delay').close()
      setStage('idle')
    }
  }
  openDialog('delay')
}
function tool(node, icon, text, click) {
  const face = node.firstElementChild
  if (!face.firstElementChild) face.innerHTML = '<svg><use/></svg>'
  face.querySelector('use').setAttribute('href','#' + icon)
  node.lastElementChild.textContent = text
  node.disabled = !click
  node.onclick = click || null
}
function title(greeting, subtitle, status = '') {
  $('hello').textContent = greeting
  $('subtitle').textContent = subtitle
  $('status').textContent = status
}
function setStage(stage) {
  document.body.dataset.stage = model.stage = stage
  const idle = stage === 'idle', done = stage === 'done'
  $('choose').disabled = !idle
  $('preview').hidden = !done
  $('resultMore').hidden = !(done || stage === 'error')
  $('shareFile').hidden = !done || !canShare()
  seek.hidden = !done
  $('love').textContent = done ? '喜欢听你唱歌，更喜欢你' : '想一直做你的头号听众'
  $('help').disabled = $('openLetter').disabled = ['recording','opening','counting'].includes(stage)
  notify('')
  if (idle) {
    title('哥哥，今天想唱什么？','选一张照片，唱完就能存成视频')
    tool(left,'timer',model.delay ? '倒计时 ' + model.delay + 's' : '无倒计时', editDelay)
    tool(center,'mic','开始录音', start)
    tool(right,'frame',model.shape, photo.openRatio)
    showTime(0)
  } else if (stage === 'opening' || stage === 'counting') {
    title('哥哥，准备好了吗？',stage === 'opening' ? '请允许这个页面使用麦克风' : '倒计时结束后，就可以开唱啦')
    tool(left,'timer','')
    tool(center,'close','取消',cancel)
    tool(right,'frame','')
    showTime(0)
  } else if (stage === 'recording' || stage === 'paused') {
    const live = stage === 'recording'
    title(live ? '哥哥，我在听呢' : '慢慢来，不着急',live ? '唱完点下方的红色按钮，自动生成视频' : '已录好的部分会保留，可以继续唱',live ? '正在录音' : '已暂停')
    tool(left,live ? 'pause' : 'play',live ? '暂停' : '继续录音',live ? pause : resume)
    tool(center,'stop','结束录音',finish)
    tool(right,'again','重录',startOver)
    showTime(mic.duration)
  } else if (stage === 'exporting') {
    title('最后一步啦','正在把照片和歌声合成视频，请先别关闭页面')
    tool(left,'timer','')
    tool(center,'mic','生成视频中')
    tool(right,'frame','')
    progress(0)
  } else if (stage === 'done') {
    title('唱好啦，哥哥！','点封面看视频，喜欢就保存下来吧')
    tool(left,'play','试听',listen)
    tool(center,'download','保存视频',save)
    tool(right,'again','重录',startOver)
    showTime(take.samples.length / take.sampleRate, true)
    seek.value = 0
  } else if (stage === 'error') {
    title('录音还在，别担心','可以重新合成，也可以先保存原声')
    tool(left,'download','存原声',saveAudio)
    tool(center,'again','重新合成',build)
    tool(right,'mic','重录',startOver)
    $('resultMore').hidden = true
  }
  if (['opening','counting','recording','exporting'].includes(stage)) keepAwake()
  else releaseLock()
  paint()
}

async function keepAwake() {
  if (!navigator.wakeLock || lock || document.hidden) return
  try {
    const token = await navigator.wakeLock.request('screen')
    if (lock || !['opening','counting','recording','exporting'].includes(model.stage)) return token.release()
    lock = token
    token.addEventListener('release', () => { if (token === lock) lock = null })
  } catch { /* system power saving mode may disable this */ }
}
function releaseLock() {
  lock?.release().catch(() => {})
  lock = null
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ['counting','opening'].includes(model.stage)) cancel()
  if (!document.hidden && model.stage === 'exporting') keepAwake()
})
window.addEventListener('beforeunload', e => {
  if (!saved && (take || mic.duration > 0)) { e.preventDefault(); e.returnValue = true }
})
window.addEventListener('pagehide', e => {
  if (!e.persisted) { mic.close(); releaseLock() }
})

function cancel() {
  runId++
  mic.close()
  setStage('idle')
}
async function start() {
  if (model.busy || model.stage !== 'idle') return
  const id = ++runId
  level = 0
  history.fill(0)
  setStage('opening')
  try {
    const opening = mic.open()
    warmEncoder()
    await opening
    if (id !== runId) return
    if (model.delay) {
      setStage('counting')
      for (let i = model.delay; i > 0; i--) {
        showTime(i)
        await sleep(1000)
        if (id !== runId) return
      }
    }
    mic.start()
    saved = false
    setStage('recording')
  } catch (err) {
    if (id !== runId) return
    cancel()
    notify(embedded ? '请点右上角菜单，在浏览器里打开并允许麦克风。' : err.message || '麦克风打开失败，请用手机浏览器重试。')
  }
}
function pause() {
  mic.pause()
  setStage('paused')
}
async function resume() {
  left.disabled = true
  try {
    await mic.resume()
    if (model.stage === 'paused' && mic.state === 'recording') setStage('recording')
  } catch (e) {
    if (model.stage === 'paused') {
      left.disabled = false
      notify(e.message)
    }
  }
}
function startOver() {
  if (model.stage === 'recording') pause()
  openDialog('restart')
}
$('discard').onclick = () => {
  $('restart').close()
  player.pause()
  document.body.classList.remove('playing')
  player.removeAttribute('src')
  player.load()
  if (url) URL.revokeObjectURL(url)
  url = take = video = wavePeaks = null
  saved = false
  cancel()
}
function progress(value) {
  center.firstElementChild.textContent = Math.round(100 * value) + '%'
}
async function finish() {
  if (!['recording','paused'].includes(model.stage)) return
  setStage('exporting')
  try {
    take = await mic.stop()
    if (!take.samples.length) throw new Error('这次还没有录到声音，再试一次吧。')
    stamp = '清唱-' + new Date().toLocaleString('sv-SE',{hour12:false}).replace(/[^0-9]/g,'')
    wavePeaks = summarize(take.samples)
  } catch (e) {
    take = null
    cancel()
    notify(e.message || '录音中断，请再试一次。')
    return
  }
  await build()
}
function warmEncoder() {
  import('./export.js').catch(() => {})
  for (const file of ['aac.js','h264.js','cover-worker.js']) {
    fetch(new URL('./vendor/' + file, import.meta.url), { cache:'force-cache' }).then(r=>r.arrayBuffer()).catch(()=>{})
  }
}
async function build() {
  setStage('exporting')
  let canvas
  try {
    canvas = await photo.getCanvas()
    const {makeVideo} = await import('./export.js')
    const blob = await makeVideo(canvas, take.samples, take.sampleRate, progress)
    video = new File([blob], stamp + '.mp4', {type:'video/mp4'})
    player.src = url = URL.createObjectURL(video)
    setStage('done')
    if (wavePeaks.every(x => x < .002)) notify('这次录音声音很轻，先试听一下，检查麦克风是否被遮住。')
  } catch (e) {
    setStage('error')
    notify(/[\u4e00-\u9fff]/.test(e.message) ? e.message : '视频生成失败，检查网络后再试一次吧。')
  } finally {
    if (canvas) canvas.width = canvas.height = 1
  }
}

function canShare() {
  try { return !!video && !!navigator.canShare?.({files:[video]}) }
  catch { return false }
}
function download(href, name) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
}
function save() {
  if (/iP(hone|ad|od)/.test(navigator.userAgent) && canShare()) return share()
  download(url, video.name)
  saved = true
  notify(embedded ? '如果没有开始下载，点封面打开视频，再用播放器菜单保存。' :
    '请在浏览器的「下载」里查看视频，确认保存后再离开。')
}
async function share() {
  try {
    await navigator.share({files:[video]})
    saved = true
  } catch (e) {
    if (e.name !== 'AbortError') {
      download(url,video.name)
      notify('分享面板未能打开，请在「下载」里查看视频。')
    }
  }
}
function saveAudio() {
  const {samples, sampleRate} = take
  const header = new DataView(new ArrayBuffer(44))
  function str(n, text) { for (const c of text) header.setUint8(n++,c.charCodeAt(0)) }
  str(0,'RIFF')
  header.setUint32(4, 36+samples.length*2, true)
  str(8,'WAVEfmt ')
  header.setUint32(16,16,true)
  header.setUint16(20,1,true)
  header.setUint16(22,1,true)
  header.setUint32(24,sampleRate,true)
  header.setUint32(28,sampleRate*2,true)
  header.setUint16(32,2,true)
  header.setUint16(34,16,true)
  str(36,'data')
  header.setUint32(40,samples.length*2,true)
  const pcm = new Int16Array(samples.length)
  for (let i=0; i<samples.length; i++) pcm[i]=Math.round(samples[i]*32768)
  const wav = URL.createObjectURL(new Blob([header,pcm],{type:'audio/wav'}))
  download(wav, stamp + '.wav')
  setTimeout(()=>URL.revokeObjectURL(wav),60000)
  notify('请在「下载」里查看 WAV 原声文件。')
}
$('saveWav').onclick = saveAudio
$('shareFile').onclick = share
$('preview').onclick = () => {
  openDialog('movie')
  player.play().catch(()=>notify('请使用播放器的播放按钮，或保存后在相册里播放。'))
}
$('movie').onclose = () => player.pause()
function listen() {
  if (!player.paused) player.pause()
  else player.play().catch(()=>notify('当前浏览器无法试听，请保存后在相册里播放。'))
}
function syncPlayer() {
  if (model.stage !== 'done') return
  const playing = !player.paused && !player.ended
  document.body.classList.toggle('playing',playing)
  tool(left, playing ? 'pause':'play',playing ? '暂停':'试听',listen)
  paint()
}
player.onplay = player.onpause = player.onended = syncPlayer
player.onseeked = () => paint()
seek.oninput = () => {
  if (Number.isFinite(player.duration)) player.currentTime = player.duration * seek.value / 100
}
function showTime(seconds, ceil = false) {
  const n = ceil ? Math.ceil(seconds) : Math.floor(seconds)
  if (clock === n) return
  clock = n
  $('time').firstElementChild.textContent = String(Math.floor(n/60)).padStart(2,'0')
  $('time').lastElementChild.textContent = String(n%60).padStart(2,'0')
}
function summarize(samples) {
  const values = new Float32Array(61)
  for (let i=0; i<samples.length; i++) {
    const n = Math.floor(i*values.length/samples.length)
    values[n] = Math.max(values[n],Math.abs(samples[i]))
  }
  return values
}

const history = new Float32Array(61)
const pattern = [4,7,10,14,8,17,25,16,8,12,18,12,26,38,23,14,24,32,19,12,26,42,29,52,39,23,35,57,42,61,76,49,32,54,38,64,31,19,42,28,18,11,23,35,22,15,30,19,13,24,17,8,14,18,10,7,14,9,6,7,4]
function drawWave(mode, ratio) {
  const ctx = wave.getContext('2d')
  const w = wave.width, h = wave.height, step = w/pattern.length
  const idle = ['idle','opening'].includes(mode)
  const complete = ['done','error','exporting'].includes(mode) && wavePeaks
  ctx.clearRect(0,0,w,h)
  ctx.lineCap='round'
  ctx.lineWidth=step*.56
  for (let i=0;i<pattern.length;i++) {
    let a, color
    if (idle) {
      a = pattern[i]/84
      const t = Math.abs(i-30)/30
      color = t < .38 ? '#ed6656' : t < .67 ? '#edaa96' : '#dfd5ca'
    } else if (complete) {
      a = Math.sqrt(wavePeaks[i])*.95
      color = i/61 < ratio ? '#ef4c3e' : '#d1bcb1'
    } else {
      a = history[i]*.95
      color = mode === 'paused' ? '#beada3' : mode === 'counting' ? '#eaa492' : '#ef5143'
    }
    const x = (i+.5)*step, dy = Math.max(.001,(h*a-ctx.lineWidth)/2)
    ctx.beginPath()
    ctx.strokeStyle = color
    ctx.moveTo(x,h/2-dy)
    ctx.lineTo(x,h/2+dy)
    ctx.stroke()
  }
}
function resize() {
  const dpr = Math.min(3,window.devicePixelRatio || 1)
  wave.width = Math.round(wave.clientWidth*dpr)
  wave.height = Math.round(wave.clientHeight*dpr)
  paint()
}
function paint() {
  cancelAnimationFrame(handle)
  const { stage } = model
  const live = stage === 'recording' || stage === 'counting'
  if (stage === 'recording' && mic.duration >= LIMIT) { finish(); return }
  if (stage === 'recording') {
    showTime(mic.duration)
    if (mic.duration > LIMIT-30) $('status').textContent='还可以录 ' + Math.ceil(LIMIT-mic.duration) + ' 秒'
  }
  let ratio = 0
  if (stage === 'done' && player.duration) {
    ratio = player.currentTime/player.duration
    seek.value = ratio*100
    if (player.currentTime > 0 || !player.paused) showTime(player.currentTime, player.ended)
  }
  const now = performance.now()
  if (live && now >= nextPaint) {
    history.copyWithin(0,1)
    history[60] = level
    level = 0
    nextPaint = now+40
  }
  drawWave(stage,ratio)
  if (live || (stage === 'done' && !player.paused)) handle = requestAnimationFrame(paint)
}
window.addEventListener('resize',resize)
resize()
setStage('idle')
if (embedded) notify('建议点右上角菜单，用手机浏览器打开，方便录音和下载。')
