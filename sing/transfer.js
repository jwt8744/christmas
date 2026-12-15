// Only opened on a user gesture. PeerJS is used for signaling, never as a file store.
// No TURN servers. All MP4 bytes travel on one ordered WebRTC data channel.
const make = (tag, attrs) => Object.assign(document.createElement(tag),attrs)
const style = make('link',{rel:'stylesheet', href:new URL('./transfer.css?v=1',import.meta.url).href})
document.head.append(style)
const dialog = make('dialog',{id:'pair'})
dialog.setAttribute('aria-labelledby','pairTitle')
dialog.innerHTML = `
  <button type="button" class="dismiss" aria-label="关闭传输"><svg><use href="#close"/></svg></button>
  <h2 id="pairTitle"></h2>
  <p id="pairInstructions"></p>
  <div id="pairCode" hidden></div>
  <form id="pairForm" hidden>
    <input id="pairDigits" type="text" autocomplete="off" inputmode="numeric" maxlength="9"
           required aria-label="电脑上的八位接收码" placeholder="8 位接收码">
    <button type="submit" class="solid">发送视频</button>
  </form>
  <div id="pairState" role="status"></div>
  <progress id="pairProgress" max="1" hidden></progress>
  <button id="pairAction" class="solid" type="button" hidden></button>
  <p class="tip">请让两台设备连接同一 Wi-Fi，并保持页面打开。仅在传输时使用 PeerJS 协助连接，视频由两台设备直接传送。</p>
`
document.body.append(dialog)
const el = id => dialog.querySelector('#pair'+id)
const form = el('Form'), digits = el('Digits'), status = el('State'), pin = el('Code')
const progress = el('Progress'), action = el('Action')
const maxSize = 192*1024*1024
const message = '无法连接。请确认两台设备连着同一 Wi-Fi，重新获取接收码。'
let current

function stop(s) {
  if (!s) return
  if (current===s) current = null
  clearTimeout(s.timer)
  s.peer?.destroy()
  if (s.url) URL.revokeObjectURL(s.url)
  s.parts = []
}
function active(s) { return current===s && !s.ended }
function fail(s,reason=message) {
  if (!active(s)) return
  s.ended = true
  stop(s)
  pin.hidden = form.hidden = progress.hidden = true
  status.textContent = reason
  action.hidden = false
  action.textContent = '重试'
  action.onclick = () => begin(s.file)
}
function timeout(s,ms,reason) {
  clearTimeout(s.timer)
  s.timer = setTimeout(()=>fail(s,reason),ms)
}
function finish(s) {
  s.ended = true
  clearTimeout(s.timer)
  progress.hidden = true
  setTimeout(()=>s.peer?.destroy(),1600)
}
function close() {
  stop(current)
  if (dialog.close) dialog.close()
  else dialog.removeAttribute('open')
}
dialog.querySelector('.dismiss').onclick = close
dialog.addEventListener('close',()=>stop(current))
window.addEventListener('pagehide',()=>stop(current))

const random = () => crypto.getRandomValues(new Uint32Array(1))[0]
async function hex(data) {
  const h=await crypto.subtle.digest('SHA-256',data)
  return Array.from(new Uint8Array(h),n=>n.toString(16).padStart(2,'0')).join('')
}
const opaqueID = async code => 'song-' + (await hex(new TextEncoder().encode('first-listener-v1-'+code))).slice(0,36)
const showProgress = (s,ratio) => {
  if (!active(s)) return
  progress.hidden=false
  progress.value=ratio
  status.textContent=(s.file ? '正在发送 ' : '正在接收 ') + Math.floor(ratio*100) + '%'
  timeout(s,30000,'传输中断了，请重新连接。')
}
const version = 'first-listener-v1'

async function send(s,c) {
  try {
    status.textContent='正在校验视频'
    const file=s.file
    const bytes=await file.arrayBuffer()
    const digest=await hex(bytes)
    if (!active(s)) return
    c.send(JSON.stringify({version,size:file.size,digest}))
    const chunk=16384
    let last=-1
    for(let i=0;i<file.size;i+=chunk){
      if (!active(s))return
      while(c.dataChannel.bufferedAmount > 512*1024) {
        await new Promise(r=>setTimeout(r,25))
        if (!active(s))return
      }
      c.send(bytes.slice(i,i+chunk))
      const percent=Math.floor(i*100/file.size)
      if(percent!==last){last=percent;showProgress(s,i/file.size)}
    }
    status.textContent='等待电脑确认收齐'
    s.digest=digest
  } catch { fail(s) }
}
async function receive(s,c,data) {
  if(!active(s))return
  try {
    if (s.file) {
      if (s.digest && data==='done:'+s.digest){
        finish(s)
        status.textContent='电脑已收到，请在电脑上点「下载 MP4」。'
        action.textContent='完成'
        action.onclick=close
        action.hidden=false
      }
      return
    }
    if (!s.meta) {
      if (typeof data!=='string'||data.length>250)throw Error()
      const m=JSON.parse(data)
      if(m.version!==version || !Number.isSafeInteger(m.size) || m.size<32 || m.size>maxSize || !/^[0-9a-f]{64}$/.test(m.digest))throw Error()
      s.meta=m
      s.parts=[]
      s.total=0
      showProgress(s,0)
      return
    }
    if (!(data instanceof ArrayBuffer) || data.byteLength!==Math.min(16384,s.meta.size-s.total) || !data.byteLength)throw Error()
    if(!s.total && new TextDecoder().decode(data.slice(4,8))!=='ftyp')throw Error()
    s.parts.push(data)
    s.total+=data.byteLength
    const ratio=s.total/s.meta.size
    if(Math.floor(ratio*100)!==s.last){s.last=Math.floor(ratio*100);showProgress(s,ratio)}
    if(s.total!==s.meta.size)return
    status.textContent='正在校验视频'
    const movie=new Blob(s.parts,{type:'video/mp4'})
    s.parts=[]
    if(await hex(await movie.arrayBuffer()) !== s.meta.digest)throw Error()
    if(!active(s))return
    s.url=URL.createObjectURL(movie)
    action.textContent='下载 MP4'
    action.hidden=false
    action.onclick=()=>{
      const a=make('a',{download:'清唱-'+Date.now()+'.mp4',href:s.url})
      document.body.append(a)
      a.click()
      a.remove()
    }
    status.textContent='已收齐并校验 · ' + (movie.size/1048576).toFixed(1) + ' MB'
    el('Instructions').textContent='视频已到电脑，点击下方按钮保存文件。'
    finish(s)
    c.send('done:'+s.meta.digest)
  } catch { fail(s,'这次收到的视频不完整，请重新发送。') }
}
function connect(s,c) {
  if(!active(s)||s.conn||c.serialization!=='raw'){c.close();return}
  s.conn=c
  c.on('data',data=>receive(s,c,data))
  c.on('close',()=>{
    if (active(s) && (s.file || !s.meta || s.total!==s.meta.size)) {
      fail(s,'连接中断了，请重新获取接收码。')
    }
  })
  c.on('error',()=>fail(s))
  c.on('open',()=>{
    if(!active(s))return
    pin.hidden=true
    timeout(s,30000)
    if(s.file)send(s,c)
    else status.textContent='已连接，准备接收'
  })
}
async function link(s,code) {
  if(!active(s))return
  status.textContent='正在连接…'
  timeout(s,19000)
  try {
    await import('./vendor/peerjs.min.js')
    const id=await opaqueID(code)
    if (!active(s))return
    const peer = s.peer = new window.Peer(s.file?'phone-'+random()+'-'+random():id,{
      config:{iceServers:[]},secure:true,
    })
    peer.on('error',e=>fail(s,e.type==='peer-unavailable'?'没有找到这台电脑，请核对接收码。':message))
    peer.on('open',()=>{
      if(!active(s))return
      if(s.file) {
        connect(s,peer.connect(id,{serialization:'raw',reliable:true}))
      } else {
        pin.textContent=code.slice(0,4)+' '+code.slice(4)
        pin.hidden=false
        status.textContent='等待手机发送 · 接收码 5 分钟内有效'
        timeout(s,300000,'接收码已失效，请重新获取。')
      }
    })
    peer.on('connection',c=>{if(s.file)c.close();else connect(s,c)})
  } catch {fail(s)}
}
function begin(file) {
  stop(current)
  const s=current={file}
  status.textContent=''
  el('Title').textContent=file?'传到电脑':'接收手机视频'
  el('Instructions').textContent=file
    ? '在电脑打开同一个链接，点「作品」里的「接收手机视频」。输入自己电脑上显示的接收码。'
    : '在手机上点「传到电脑」，输入下面的接收码。'
  form.hidden=!file
  pin.hidden=progress.hidden=action.hidden=true
  digits.value=''
  if(!dialog.open){
    if(dialog.showModal) dialog.showModal()
    else{ dialog.classList.add('legacy'); dialog.setAttribute('open','') }
  }
  if(!window.RTCPeerConnection || !window.crypto?.subtle || !Blob.prototype.arrayBuffer){
    fail(s,'这台设备不支持直传，请先在「作品」里保留视频。')
    return
  }
  if(!file)link(s,String(10000000+random()%90000000))
  else if(file.size>maxSize)fail(s,'这个视频超过 192 MB，请先保存到作品。')
  else {
    digits.focus()
    form.onsubmit=e=>{
      e.preventDefault()
      const code=digits.value.replace(/\s/g,'')
      if(!/^\d{8}$/.test(code)){status.textContent='请输入电脑显示的 8 位数字。';return}
      form.hidden=true
      link(s,code)
    }
  }
}
window.sendMovieToPC=file=>begin(file)
window.receiveMovieFromPhone=()=>begin(null)
