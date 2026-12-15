import { SingerMic } from './mic.js?v=wx4'
import { initPhoto } from './photo.js?v=wx4'

const $ = id => document.getElementById(id)
const left = $('left'), center = $('center'), right = $('right')
const player = $('player'), seek = $('seek'), wave = $('wave')
const model = { delay: 3, shape: '原图比例', stage: 'idle', busy: false }
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const LIMIT = 600
let take, video, url, stamp, wavePeaks, runId = 0, level = 0, lock
let saved = false, handle, clock = -1, nextPaint = 0
let rawAudio, silenceWarned = false, storedId, storing = false
const mic = new SingerMic({
  onStatus(text) {
    if (model.stage === 'opening') {
      $('subtitle').textContent = text
      $('status').textContent = '正在检测声音'
    }
  },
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
const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
const mobile = ios || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
  (navigator.maxTouchPoints > 0 && !/Windows NT|WindowsWechat|MacWechat|Macintosh|CrOS/i.test(navigator.userAgent))
const embedded = mobile && /MicroMessenger|QQ\//i.test(navigator.userAgent)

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
for (const dialog of document.querySelectorAll('dialog:not(#pair)')) {
  if (!dialog.showModal) {
    dialog.classList.add('legacy')
    dialog.showModal = () => { dialog.setAttribute('open',''); dialog.open = true }
    dialog.close = () => { dialog.removeAttribute('open'); dialog.open = false; dialog.dispatchEvent(new Event('close')) }
  }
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
  $('shareFile').hidden = !done
  $('saveOptions').hidden = !done
  $('alternative').hidden = !(stage === 'opening' || (idle && mobile))
  document.body.classList.toggle('has-option', !$('alternative').hidden)
  $('status').classList.remove('warn')
  seek.hidden = !done
  $('love').textContent = done ? '喜欢听你唱歌，更喜欢你' : '想一直做你的头号听众'
  $('openWorks').disabled = !(idle || done)
  $('help').disabled = $('openLetter').disabled = ['recording','opening','counting','importing'].includes(stage)
  notify('')
  if (idle) {
    title('哥哥，今天想唱什么？','选一张照片，唱完就能存成视频')
    tool(left,'timer',model.delay ? '倒计时 ' + model.delay + 's' : '无倒计时', editDelay)
    tool(center,'mic','开始录音', start)
    tool(right,'frame',model.shape, photo.openRatio)
    showTime(0)
  } else if (stage === 'opening' || stage === 'counting') {
    title('哥哥，准备好了吗？',stage === 'opening' ? '请在弹窗里允许使用麦克风' : '倒计时结束后，就可以开唱啦',stage === 'opening' ? '等待麦克风授权' : '准备开唱')
    tool(left,'timer','')
    tool(center,'close','取消',cancel)
    tool(right,'frame','')
    showTime(0)
  } else if (stage === 'recording' || stage === 'paused') {
    const live = stage === 'recording'
    if (live) silenceWarned = false
    title(live ? '哥哥，我在听呢' : '慢慢来，不着急',live ? '唱完点下方的红色按钮，自动生成视频' : '已录好的部分会保留，可以继续唱',live ? '正在录音' : '已暂停')
    if (mic.native && live) $('status').textContent = '正在录音 · 兼容模式'
    tool(left,live ? 'pause' : 'play',live ? '暂停' : '继续录音',live ? pause : resume)
    tool(center,'stop','结束录音',finish)
    tool(right,'again','重录',startOver)
    showTime(mic.duration)
  } else if (stage === 'importing') {
    title('准备好啦','正在读取录音，请先别关闭页面')
    tool(left,'timer','')
    tool(center,'mic','正在读取')
    tool(right,'frame','')
  } else if (stage === 'exporting') {
    title('最后一步啦','正在把照片和歌声合成视频，请先别关闭页面')
    tool(left,'timer','')
    tool(center,'mic','生成视频中')
    tool(right,'frame','')
    progress(0)
  } else if (stage === 'done') {
    title('唱好啦，哥哥！','点封面看视频，喜欢就保存下来吧')
    tool(left,'play','试听',listen)
    saveButton()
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
  // Android can hide the page while showing its permission sheet. Only an
  // explicit cancel or a bounded timeout may discard an outstanding request.
  if (document.hidden) {
    player.pause()
    $('workPlayer').pause()
  } else if (['opening','counting','recording','exporting'].includes(model.stage)) keepAwake()
})
window.addEventListener('beforeunload', e => {
  if (!saved && !storedId && (take || rawAudio || mic.duration > 0)) { e.preventDefault(); e.returnValue = true }
})
window.addEventListener('pagehide', e => {
  if (!e.persisted) { mic.close(); releaseLock() }
})

function cancel() {
  runId++
  mic.close()
  setStage('idle')
}
function plainError(error, fallback) {
  return /[一-龥]/.test(error?.message) ? error.message : fallback
}

function alternatives(message = '') {
  if (model.stage === 'opening') cancel()
  if (model.stage !== 'idle' || model.busy) return
  $('fallbackTitle').textContent = message ? '麦克风没接通' : '换种方式录音'
  $('fallbackText').textContent = message
  $('fallbackText').hidden = !message
  $('tryAgain').hidden = !message
  openDialog('fallback')
}
$('otherWays').onclick = () => alternatives()
$('tryAgain').onclick = () => { $('fallback').close(); start() }
$('recordPhone').onclick = () => $('phoneRecord').click()
$('importFile').onclick = () => $('pickAudio').click()
for (const input of [$('phoneRecord'),$('pickAudio')]) {
  input.onchange = async () => {
    const file = input.files?.[0]
    input.value = ''
    if (!file || model.stage !== 'idle' || model.busy) return
    $('fallback').close()
    saved = false
    setStage('importing')
    try {
      const audio = await readAudio(file)
      await acceptTake(audio)
    } catch (e) {
      take = null
      setStage('idle')
      notify(plainError(e,'录音没有读成功，请选择 M4A、MP3 或 WAV。'))
    }
  }
}

async function start() {
  if (model.busy || model.stage !== 'idle') return
  const id = ++runId
  level = 0
  silenceWarned = false
  history.fill(0)
  setStage('opening')
  const reminder = setTimeout(() => {
    if (id === runId && model.stage === 'opening' && mic.state === 'opening' && !mic.stream) {
      $('status').textContent = '还在等待授权'
      $('subtitle').textContent = '没看到弹窗？可以点下方「用手机录音」'
    }
  }, 4500)
  try {
    await mic.open()
    if (id !== runId) return
    clearTimeout(reminder)
    if (model.delay) {
      setStage('counting')
      for (let i = model.delay; i > 0; i--) {
        showTime(i)
        await sleep(1000)
        if (id !== runId) return
      }
    }
    // A recently granted mobile track can remain muted briefly. Avoid
    // cancelling a valid permission grant, and never record a hidden page.
    const deadline = performance.now() + 3200
    while (document.hidden || mic.track?.muted) {
      if (performance.now() >= deadline) throw new Error('麦克风仍在静音或页面在后台，请回到录音室后重试。')
      $('status').textContent = '等待麦克风就绪'
      await sleep(100)
      if (id !== runId) return
    }
    mic.start()
    saved = false
    setStage('recording')
    // Export resources are unrelated to opening the microphone.
    warmEncoder()
  } catch (err) {
    if (id !== runId) return
    cancel()
    const reason = plainError(err,'麦克风没有启动，请检查录音权限或换种录音方式。')
    notify(reason)
    alternatives(reason)
  } finally { clearTimeout(reminder) }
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
  if (storing) return
  if (model.stage === 'recording') pause()
  $('restartText').textContent = storedId
    ? '这首歌已存到「作品」，重新录音不会删除它。'
    : '这次录音将从页面清除。如果喜欢这一版，记得先保存哦。'
  openDialog('restart')
}
$('discard').onclick = () => {
  $('restart').close()
  player.pause()
  document.body.classList.remove('playing')
  player.removeAttribute('src')
  player.load()
  if (url) URL.revokeObjectURL(url)
  url = take = rawAudio = video = wavePeaks = storedId = null
  saved = false
  cancel()
}
function progress(value) {
  center.firstElementChild.textContent = Math.round(100 * value) + '%'
}
async function readAudio(file) {
  let timer
  try {
    const lib = await Promise.race([
      import('./audio-import.js?v=wx4'),
      new Promise((_,fail) => { timer = setTimeout(() => fail(new Error('音频读取工具加载超时，请检查网络后重试。')), 12000) })
    ])
    return await lib.importVoice(file)
  } finally { clearTimeout(timer) }
}
async function acceptTake(audio) {
  if (!audio.samples.length) throw new Error('这次还没有录到声音，再试一次吧。')
  take = audio
  rawAudio = null
  stamp = '清唱-' + new Date().toLocaleString('sv-SE',{hour12:false}).replace(/[^0-9]/g,'')
  wavePeaks = summarize(take.samples)
  await build()
}
async function finish() {
  if (!['recording','paused'].includes(model.stage)) return
  setStage('exporting')
  try {
    const audio = await mic.stop()
    if (audio.blob) rawAudio = audio.blob
    await acceptTake(audio.blob ? await readAudio(audio.blob) : audio)
  } catch (e) {
    mic.close()
    take = null
    if (rawAudio) return rawFailure(e)
    setStage('idle')
    notify(plainError(e,'录音中断，请再试一次。'))
  }
}
function rawFailure(e) {
  setStage('error')
  tool(center,'again','重新读取',async () => {
    setStage('importing')
    try { await acceptTake(await readAudio(rawAudio)) }
    catch (failure) { rawFailure(failure) }
  })
  notify(plainError(e,'无法读取，请先保存原声。'))
}
function warmEncoder() {
  if (mic.native) import('./audio-import.js?v=wx4').catch(() => {})
  import('./export.js?v=wx4').catch(() => {})
  for (const file of ['aac.js','h264.js','cover-worker.js']) {
    fetch(new URL('./vendor/' + file, import.meta.url), { cache:'force-cache' }).then(r=>r.arrayBuffer()).catch(()=>{})
  }
}
async function build() {
  setStage('exporting')
  let canvas
  try {
    canvas = await photo.getCanvas()
    const {makeVideo} = await import('./export.js?v=wx4')
    const blob = await makeVideo(canvas, take.samples, take.sampleRate, progress)
    video = new File([blob], stamp + '.mp4', {type:'video/mp4'})
    player.src = url = URL.createObjectURL(video)
    setStage('done')
    if (wavePeaks.every(x => x < .002)) notify('这次录音声音很轻，先试听一下，检查麦克风是否被遮住。')
  } catch (e) {
    setStage('error')
    notify(/Safari|Chrome/.test(e.message) ? '声音编码失败，请重试或先保存原声。' : plainError(e,'视频生成失败，请检查网络后重试。'))
  } finally {
    if (canvas) canvas.width = canvas.height = 1
  }
}

// Probe file support: a text-only share sheet cannot export an MP4.
let shareBlocked = false, pickerBlocked = false
function canShare(file = video) {
  try { return !!file && !shareBlocked && !!navigator.share && !!navigator.canShare?.({files:[file]}) }
  catch { return false }
}
function canPick() {
  return !pickerBlocked && typeof window.showSaveFilePicker === 'function' && window.top === window
}
function canDownload() {
  return !embedded && 'download' in document.createElement('a')
}
function download(href, name) {
  const a = document.createElement('a')
  a.href = href
  a.download = name
  document.body.append(a)
  a.click()
  a.remove()
}
function saveButton() {
  if (model.stage !== 'done') return
  const local = !canDownload() && !canShare() && !canPick()
  $('shareFile').hidden = embedded || ios || !canShare()
  $('saveWav').hidden = embedded && !canShare() && !canPick()
  $('quickSend').hidden = !mobile || canShare() || canPick()
  if (local) {
    tool(center, 'collection', storedId ? '查看作品' : '存到作品', storedId ? openWorks : saveLocal)
    $('subtitle').textContent = storedId ? '视频留在本机作品里，未写入手机相册' : '存到本机作品，或把 MP4 传到电脑'
  } else {
    tool(center,'download','保存视频',save)
    $('subtitle').textContent = ios && canShare() ? '点保存视频，在分享菜单里选「存储视频」' : '点封面看视频，喜欢就保存下来吧'
  }
}
function showSaves(message) {
  const shareable = canShare(), picker = canPick()
  $('nativeShare').hidden = !shareable
  $('nativeShare').textContent = ios ? '分享或存储视频' : '分享视频文件'
  $('saveAs').hidden = !picker
  $('directDownload').hidden = !canDownload()
  $('storeLocal').textContent = storedId ? '查看已存作品' : '存到作品'
  $('storeLocal').disabled = storing
  $('saveTip').textContent = message || (ios && shareable
    ? '点「分享或存储视频」，在系统菜单中选择「存储视频」或「存储到文件」。'
    : embedded && !shareable && !picker
      ? '传到电脑可拿到 MP4。也可以在播放器菜单里查看下载选项。'
      : '可以将视频保存到设备，或留在本机「作品」里。')
  $('stayTip').textContent = '「作品」只保存在当前应用里，未写入相册。清理应用数据可能会删除作品。'
  if (!$('saving').open) openDialog('saving')
}
function closeSaving() {
  if ($('saving').open) $('saving').close()
}
function directDownload() {
  if (!canDownload()) return showSaves()
  closeSaving()
  download(url, video.name)
  notify('请查看「下载」里的 MP4 文件。没找到？点「更多保存方式」。')
}
function save() {
  if ((embedded || ios || !canDownload()) && canShare()) return share()
  if ((embedded || ios || !canDownload()) && canPick()) return saveAs()
  if (!canDownload()) return saveLocal()
  directDownload()
}
async function writeFile(file, options) {
  const handle = await window.showSaveFilePicker({ suggestedName: file.name, ...options })
  const writer = await handle.createWritable()
  try {
    await writer.write(file)
    await writer.close()
  } catch (error) {
    try { await writer.abort() } catch {}
    throw error
  }
}
async function writeAudio(file) {
  try {
    await writeFile(file)
    notify('原声已保存到你选择的位置。')
  } catch (e) {
    if (e.name !== 'AbortError') notify('原声保存失败，请先保留当前页面。')
  }
}
async function saveAs(fromWorks = false) {
  const file = fromWorks ? selectedWork : video
  if (!file || !canPick()) return
  player.pause()
  workPlayer.pause()
  try {
    await writeFile(file, {types:[{ description:'MP4 视频', accept:{'video/mp4':['.mp4']} }]})
    if (fromWorks) {
      if (file === selectedWork) workStatus('已保存到你选择的位置。')
    } else if (video === file) {
      saved = true
      closeSaving()
      notify('已保存到你选择的位置。')
    }
  } catch (e) {
    if (e.name === 'AbortError') return
    if (['SecurityError','NotAllowedError','NotSupportedError'].includes(e.name)) pickerBlocked = true
    saveButton()
    if (fromWorks) {
      if (file === selectedWork) workActions('暂时无法另存该文件，原作品仍保留在这里。')
    } else if (file === video) showSaves('没有写入文件。可以先存到作品，再选择其他方式。')
  }
}
async function share(fromWorks = false) {
  const file = fromWorks ? selectedWork : video
  if (!canShare(file)) return
  player.pause()
  workPlayer.pause()
  try {
    await navigator.share({files:[file]})
    const tip = ios ? '请在「照片」或「文件」里确认视频已保存。' : '请确认已收到视频文件。'
    if (fromWorks) {
      if (file === selectedWork) workStatus(tip)
    } else if (video === file) {
      closeSaving()
      notify(tip)
    }
  } catch (e) {
    if (e.name === 'AbortError') return
    if (['SecurityError','NotAllowedError','NotSupportedError'].includes(e.name)) shareBlocked = true
    saveButton()
    if (fromWorks) {
      if (file === selectedWork) workActions('暂时无法分享视频，原作品仍保留在这里。')
    } else if (file === video) showSaves('这次分享没成功。可以先存到作品，或试试其他方式。')
  }
}

const library = () => import('./library.js?v=wx4')
const works = $('works'), workPlayer = $('workPlayer')
let workSession = 0, selectedWork, workUrl
function workStatus(message) {
  $('workMessage').textContent = message
}
async function saveLocal() {
  if (storing || !video) return
  if (storedId) return openWorks()
  const file = video
  closeSaving()
  storing = true
  player.pause()
  center.disabled = right.disabled = $('quickSend').disabled = $('openWorks').disabled = $('saveOptions').disabled = true
  center.lastElementChild.textContent = '正在保存'
  notify('正在核对本机副本，请先别关闭页面。')
  try {
    const {storeVideo} = await library()
    const info = await storeVideo(file)
    if (video !== file) return
    storedId = info.id
    notify('已存到右上角「作品」，清理应用数据可能会删除。')
  } catch (e) {
    if (video === file) notify(plainError(e,'本机保存暂时不可用，请先保留当前页面。'))
  } finally {
    storing = false
    if (video === file) {
      center.disabled = right.disabled = $('quickSend').disabled = $('openWorks').disabled = $('saveOptions').disabled = false
      saveButton()
    }
  }
}
function clearWork() {
  workPlayer.pause()
  workPlayer.removeAttribute('src')
  workPlayer.load()
  if (workUrl) URL.revokeObjectURL(workUrl)
  workUrl = selectedWork = null
}
function workView(name, title) {
  for (const id of ['workIndex','workDetail','deleteConfirm']) $(id).hidden = id !== name
  $('worksTitle').textContent = title
  $('receiveFromPhone').hidden = mobile || name !== 'workIndex'
  workStatus('')
}
function workActions(note = '') {
  const sharing = canShare(selectedWork)
  $('shareWork').hidden = !sharing
  $('shareWork').textContent = ios ? '分享或存储视频' : '分享视频'
  $('saveWorkAs').hidden = !canPick()
  $('downloadWork').hidden = !canDownload()
  $('workTip').textContent = ios && sharing
    ? '在系统分享菜单里选择「存储视频」即可存入相册。'
    : embedded ? '视频在本机作品里，未写入相册。播放器菜单如有下载选项，也可以另存。'
    : '当前播放的是这台设备里的作品副本。'
  workStatus(note)
}
async function showWork(meta) {
  const session = ++workSession
  workStatus('正在读取视频…')
  try {
    const {loadVideo} = await library()
    const file = await loadVideo(meta.id)
    if (workSession !== session || !works.open) return
    selectedWork = file
    workView('workDetail', '播放作品')
    workActions()
    workPlayer.src = workUrl = URL.createObjectURL(file)
    workPlayer.play().catch(() => {
      if (file === selectedWork) workStatus('请轻点视频开始播放。')
    })
  } catch (e) {
    if (workSession === session) workStatus(plainError(e,'视频读取失败，请稍后重试。'))
  }
}
function confirmDelete(meta, date) {
  ++workSession
  workView('deleteConfirm','删除这首歌？')
  $('removeTitle').textContent = '将从本机删除 ' + date + ' 的作品。此操作无法撤销。'
  $('confirmRemove').disabled = false
  $('confirmRemove').onclick = async () => {
    const session = ++workSession
    $('confirmRemove').disabled = true
    try {
      const {removeVideo} = await library()
      await removeVideo(meta.id)
      if (meta.id === storedId) {
        storedId = null
        notify('这首歌已从作品里移除，关闭页面前可以重新保存。')
        saveButton()
      }
      if (works.open && session === workSession) openWorks()
    } catch (e) {
      if (session !== workSession) return
      $('confirmRemove').disabled = false
      workStatus(plainError(e,'删除失败，请稍后重试。'))
    }
  }
}
async function openWorks() {
  closeSaving()
  const session = ++workSession
  clearWork()
  workView('workIndex','我的作品')
  const list = $('workList')
  list.textContent = '正在读取…'
  if (!works.open) openDialog('works')
  try {
    const {listVideos} = await library()
    const items = await listVideos()
    if (session !== workSession || !works.open) return
    list.textContent = items.length ? '' : '还没有作品。唱完后点「存到作品」，就能在这里回听。'
    for (const info of items) {
      const date = new Date(info.createdAt).toLocaleString('zh-CN',{hour12:false})
      const row = document.createElement('div')
      row.className = 'workRow'
      row.innerHTML = '<button class="playWork"><svg><use href="#play"/></svg><span><strong></strong><small></small></span></button><button class="removeWork"><svg><use href="#trash"/></svg></button>'
      row.querySelector('strong').textContent = date
      row.querySelector('small').textContent = 'MP4 · ' + (info.size/1048576).toFixed(1) + ' MB'
      row.firstElementChild.setAttribute('aria-label','播放 ' + date + ' 的作品')
      row.lastElementChild.setAttribute('aria-label','删除 ' + date + ' 的作品')
      row.firstElementChild.onclick = () => showWork(info)
      row.lastElementChild.onclick = () => confirmDelete(info,date)
      list.append(row)
    }
  } catch (e) {
    if (session === workSession) list.textContent = plainError(e,'暂时无法读取本机作品，请稍后重试。')
  }
}
works.onclose = () => {
  if (works.open) return
  ++workSession
  clearWork()
}
$('openWorks').onclick = $('backToWorks').onclick = $('cancelRemove').onclick = openWorks
$('shareWork').onclick = () => share(true)
$('saveWorkAs').onclick = () => saveAs(true)
$('downloadWork').onclick = () => {
  if (!selectedWork || !canDownload()) return
  download(workUrl, selectedWork.name)
  workStatus('请在「下载」里查看 MP4 文件。')
}
$('saveOptions').onclick = () => showSaves()
$('nativeShare').onclick = () => share()
$('saveAs').onclick = () => saveAs()
$('directDownload').onclick = directDownload
$('storeLocal').onclick = saveLocal

$('sendToPC').hidden = $('sendWorkToPC').hidden = !mobile
function transfer(file) {
  if (!file) return
  if (!window.sendMovieToPC) {
    if (works.open) workStatus('传输功能暂时未加载，请稍后重试。')
    else if ($('saving').open) $('saveTip').textContent = '传输功能暂时未加载，请先存到作品。'
    else notify('传输功能暂时未加载，请先存到作品。')
    return
  }
  closeSaving()
  if (works.open) works.close()
  workPlayer.pause()
  player.pause()
  window.sendMovieToPC(file)
}
$('quickSend').onclick = $('sendToPC').onclick = () => transfer(video)
$('sendWorkToPC').onclick = () => transfer(selectedWork)
$('receiveFromPhone').onclick = () => {
  if (!window.receiveMovieFromPhone) return workStatus('传输功能暂时未加载，请稍后重试。')
  works.close()
  window.receiveMovieFromPhone()
}

function sendAudio(blob, filename) {
  const file = new File([blob],filename,{type:blob.type})
  if ((embedded || ios) && canShare(file)) {
    navigator.share({files:[file]}).catch(e=>{
      if (e.name !== 'AbortError') notify('当前应用未能分享原声，请先保留此页。')
    })
    return
  }
  if (embedded && canPick()) return writeAudio(file)
  if (embedded) return notify('暂时无法单独保存原声，请先保留此页。')
  const wav = URL.createObjectURL(file)
  download(wav,file.name)
  setTimeout(()=>URL.revokeObjectURL(wav),60000)
  notify('请在「下载」里查看原声文件。')
}
function saveAudio() {
  if (rawAudio) {
    const ext = /mp4/.test(rawAudio.type) ? 'm4a' : /ogg/.test(rawAudio.type) ? 'ogg' : 'webm'
    return sendAudio(rawAudio,'清唱原声.' + ext)
  }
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
  for (let i=0; i<samples.length; i++) pcm[i]=Math.max(-32768,Math.min(32767,Math.round(samples[i]*32768)))
  sendAudio(new Blob([header,pcm],{type:'audio/wav'}),stamp + '.wav')
}
$('saveWav').onclick = saveAudio
$('shareFile').onclick = () => share()
function openPlayer() {
  closeSaving()
  openDialog('movie')
  player.play().catch(() => {
    if ($('movie').open) notify('请点播放器里的播放按钮。')
  })
}
$('preview').onclick = $('openPlayer').onclick = openPlayer
$('movie').onclose = () => player.pause()
function listen() {
  if (!player.paused) player.pause()
  else player.play().catch(()=>notify('暂时无法试听，可以点封面打开视频。'))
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
    const quiet = !mic.native && mic.duration - mic.signalStart > 2 && !mic.hasSignal
    if (quiet !== silenceWarned) {
      silenceWarned = quiet
      $('status').classList.toggle('warn',quiet)
      $('status').textContent = quiet ? '没收到声音，请试着说句话' : '正在录音'
      $('subtitle').textContent = quiet ? '若波形一直不动，检查麦克风权限后重录' : '唱完点下方的红色按钮，自动生成视频'
    }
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
document.body.dataset.loaded = 'true'
