import { useEffect, useRef } from 'react'
import type { TreeSceneProps } from './TreeScene'

type Props = Omit<TreeSceneProps, 'onReady' | 'onError'>
type V = {x: number; y: number; z: number}
type Pixel = {x: number; y: number; z: number}
type Hit = {id: string; x: number; y: number; width: number; height: number; tilt: number}
type Draw = {z: number; paint: () => void}
const TAU = Math.PI * 2
const base = -2.18
const tip = 2.38
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max))
const radius = (y: number) => 1.79 * Math.max(0.012, (tip - y) / (tip - base)) ** 0.87
const polar = (angle: number, r: number, y: number): V => ({x: Math.sin(angle) * r, y, z: Math.cos(angle) * r})
const mix = (a: V, b: V, t: number): V => ({x: a.x + (b.x-a.x)*t, y:a.y+(b.y-a.y)*t, z:a.z+(b.z-a.z)*t})
function random(seed: number) {
  return () => { seed = Math.imul(seed, 1664525) + 1013904223 | 0; return (seed >>> 0) / 4294967296 }
}
function sprite(w: number, h: number, paint: (ctx: CanvasRenderingContext2D)=>void) {
  const el = document.createElement('canvas'); el.width=w; el.height=h
  const ctx=el.getContext('2d')
  if (ctx) paint(ctx)
  return el
}
function sprig(index: number) {
  const rand=random(36 + index*211)
  const palettes=[
    ['#082a23','#0c392d','#1b533e','#3a7051'], ['#0b3026','#104937','#266648','#5d8f67'],
    ['#12382b','#15573f','#367853','#75a272'], ['#0a3027','#10402e','#225c42','#497d5b'],
    ['#103b2b','#16553b','#35704c','#649564'], ['#184132','#236044','#44805a','#8cac73'],
  ]
  const colors=palettes[index]
  return sprite(260,154,c=>{
    c.lineCap='round'
    const line=(a:number,b:number,x:number,y:number,width:number,color:string)=>{
      c.beginPath(); c.moveTo(a,b); c.lineTo(x,y); c.lineWidth=width; c.strokeStyle=color; c.stroke()
    }
    line(4,77,246,77,2.7,colors[0])
    // Paired lateral shoots carry needles from their base out to their tips.
    for (let i=0;i<17;i++) {
      const x=5+i*13.7
      for (const side of [-1,1]) {
        const length=(1.05-i/19)**0.58 * (57+rand()*13)
        const dx=length*(0.73+rand()*0.24), dy=length*side
        line(x,77,x+dx,77+dy,1.65,colors[1])
        for(let n=0;n<27;n++) {
          const t=n/27
          const nx=x+dx*t, ny=77+dy*t
          const stroke=(5+rand()*9)*(1.12-t*.32)
          const sign=n%2===0?1:-1
          const ex=nx+stroke*(0.50+sign*0.57), ey=ny+side*stroke*(0.66-sign*.47)
          line(nx,ny,ex,ey,1.0+rand()*1.45,colors[rand() < 0.04+t*.16 ? 3 : rand()<.39+t*.18 ? 2 : 1])
        }
      }
    }
  })
}
function glowSprite() {
  return sprite(96,96,c=>{
    const g=c.createRadialGradient(48,48,0,48,48,47)
    g.addColorStop(0,'#fffbd2');g.addColorStop(.07,'#ffe9a0');g.addColorStop(.16,'rgba(255,195,87,.88)')
    g.addColorStop(.35,'rgba(237,148,51,.26)');g.addColorStop(1,'rgba(238,140,40,0)')
    c.fillStyle=g;c.fillRect(0,0,96,96)
  })
}
function jewelSprite(color: string) {
  return sprite(76,86,c=>{
    c.fillStyle='#b49259'; c.fillRect(30,5,15,9)
    const g=c.createRadialGradient(27,31,1,39,48,31)
    g.addColorStop(0,'#fff3cd');g.addColorStop(.15,color);g.addColorStop(.65,color);g.addColorStop(1,'#282b21')
    c.fillStyle=g;c.beginPath();c.arc(38,45,31,0,TAU);c.fill()
    c.strokeStyle='rgba(255,237,194,.47)';c.lineWidth=2;c.beginPath();c.arc(38,45,29,3.55,4.65);c.stroke()
  })
}
function wire(t: number) { const a=t*TAU*4.12-.72, y=base+.045+t*(tip-base-.08)-.07*Math.sin(a*2.8);return polar(a,radius(y)*1.035+.054,y) }
function makeTree() {
  const rand=random(291585)
  const cloud=()=>polar(rand()*TAU,1.4+rand()*2.7,(rand()-.5)*5.30)
  const branches=Array.from({length:16},(_,i)=>{
    const t=i/15.35, y=base+.10+t*(tip-base), offset=rand()*TAU
    const count=Math.round(21-t*12)
    return Array.from({length:count},(_,j)=>{
      const a=offset+(j+(rand()-.5)*.32)*TAU/count, len=radius(y)*(.91+.17*rand())
      return {a,len,y,root:polar(a,len*.06,y+.07),end:polar(a,len,y-.22*len-.015+rand()*.11),kind:Math.floor(rand()*6)}
    })
  }).flat()
  const needles=Array.from({length:1500},(_,i)=>{
    const t=rand()**1.42, y=base+t*(tip-base), a=rand()*TAU
    return {p:polar(a,radius(y)*(.68+.35*rand()),y),dest:cloud(),color:['#4d936f','#9eb98b','#1b6b4a','#d4ab6b','#ecce8d'][i%5],s:.004+rand()*.009}
  })
  const dust=Array.from({length:425},()=>{const y=base+rand()**1.35*(tip-base);return {p:polar(rand()*TAU,radius(y)*(.64+.42*rand()),y),dest:cloud(),r:.006+.021*rand()**3}})
  const bulbs=Array.from({length:196},(_,i)=>({p:wire((i+.5)/196),dest:cloud(),s:.017+rand()**2*.040}))
  const ornaments=Array.from({length:46},(_,i)=>{
    const y=base+.14+((i+.4)/48)**1.06*(tip-base-.38)
    return {p:polar(i*2.39996+rand()*.27,radius(y)+.04,y),dest:cloud(),s:.055+rand()*.063,color:i%5}
  })
  const sky=Array.from({length:69},()=>({x:rand(),y:rand(),p:rand()*TAU,s:.38+rand()**3*1.56}))
  return {branches,needles,bulbs,dust,ornaments,sky}
}
function gift(c:CanvasRenderingContext2D,x:number,y:number,size:number,w:number,h:number,right:boolean,colors:string[]) {
  c.save();c.translate(x,y);c.scale(size*(right?1:-1),size)
  const d=w*.27, lift=d*.55
  const face=(points:number[][],color:string)=>{c.beginPath();points.forEach(([x,y],i)=>i===0?c.moveTo(x,y):c.lineTo(x,y));c.closePath();c.fillStyle=color;c.fill()}
  face([[-w/2,-h],[w/2,-h],[w/2,0],[-w/2,0]],colors[0])
  face([[w/2,-h],[w/2+d,-h-lift],[w/2+d,-lift],[w/2,0]],colors[1])
  face([[-w/2,-h],[-w/2+d,-h-lift],[w/2+d,-h-lift],[w/2,-h]],colors[2])
  c.fillStyle=colors[3]; c.fillRect(-w*.06,-h,w*.14,h)
  face([[-w*.06,-h],[d-w*.06,-h-lift],[d+w*.08,-h-lift],[w*.08,-h]],colors[3])
  c.lineWidth=.019;c.strokeStyle=colors[3]
  for(const side of [-1,1]) {c.beginPath();c.moveTo(0,-h);c.bezierCurveTo(w*side*.95,-h-w*.30,w*side*.37,-h-w*.61,0,-h);c.stroke()}
  c.restore()
}
function star(c:CanvasRenderingContext2D,x:number,y:number,r:number,glow:HTMLCanvasElement) {
  c.drawImage(glow,x-r*2.30,y-r*2.30,r*4.6,r*4.6)
  for(let i=0;i<10;i++) {
    const pts=[i,i+1].map(k=>{const a=k*TAU/10-Math.PI/2, len=k%2===0?r:r*.43;return [x+Math.cos(a)*len,y+Math.sin(a)*len]})
    c.beginPath();c.moveTo(x,y);c.lineTo(pts[0][0],pts[0][1]);c.lineTo(pts[1][0],pts[1][1]);c.closePath()
    c.fillStyle=['#fff3bc','#d79a53','#ffe6a1','#b77832'][i%4];c.fill()
  }
}
function hitAt(hits: Hit[], x:number,y:number) {
  return hits.slice().reverse().find(h=>{
    const dx=x-h.x,dy=y-h.y,cs=Math.cos(h.tilt),sn=Math.sin(h.tilt)
    return Math.abs(dx*cs+dy*sn)<h.width/2+3 && Math.abs(dy*cs-dx*sn)<h.height/2+3
  })
}

export default function FlatTree(props: Props) {
  const ref=useRef<HTMLCanvasElement>(null), glitter=useRef<HTMLCanvasElement>(null)
  const live=useRef(props), repaint=useRef<()=>void>(()=>{})
  useEffect(()=>{live.current=props;repaint.current()},[props])
  useEffect(()=>{
    const canvas=ref.current, fx=glitter.current
    if(!canvas||!fx)return
    const c=canvas.getContext('2d'), f=fx.getContext('2d')
    if(!c||!f)return
    const tree=makeTree(), sprigs=Array.from({length:6},(_,i)=>sprig(i)), glow=glowSprite()
    const baubles=['#d9aa62','#a9443c','#44735f','#dfcda2','#9d783e'].map(jewelSprite)
    const reduce=window.matchMedia('(prefers-reduced-motion: reduce)')
    let w=1,h=1,dpr=1, zoom=1, yaw=0,pitch=.13, dx=0,dy=0,progress=props.scattered?1:0
    let frame=0, timer=0, alive=true, dirty=true, last=performance.now(), front=''
    let hits: Hit[]=[], flashes: {x:number;y:number;r:number;p:number}[]=[]
    const photos=new Map<string,HTMLImageElement>()
    const paint=()=>{
      const p=live.current, angle=yaw+dx, tilt=pitch+dy
      const ca=Math.cos(angle),sa=Math.sin(angle),ct=Math.cos(tilt),st=Math.sin(tilt)
      const size=Math.min(h/6.34,w/4.53)*zoom
      const project=(v:V):Pixel=>{
        const x=v.x*ca+v.z*sa,z=v.z*ca-v.x*sa
        return {x:w*.5+x*size,y:h*.5+(-v.y*ct+z*st)*size,z:z*ct+v.y*st}
      }
      c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,w,h)
      const ground=project({x:0,y:-2.63,z:.1})
      c.save();c.translate(ground.x,ground.y);c.scale(size,size*.13)
      const wash=c.createRadialGradient(0,0,0,0,0,2.5);wash.addColorStop(0,'rgba(187,142,72,.22)');wash.addColorStop(.55,'rgba(97,104,58,.15)');wash.addColorStop(1,'rgba(25,64,40,0)')
      c.fillStyle=wash;c.fillRect(-2.5,-2.5,5,5);c.restore()
      const draw:Draw[]=[];hits=[];flashes=[]
      if(progress<.99) {
        const stemTop=project({x:0,y:tip+.04,z:0}),stemBottom=project({x:0,y:-2.55,z:0})
        c.strokeStyle='rgba(96,80,46,'+(1-progress)+')';c.lineWidth=Math.max(1,size*.026)
        c.beginPath();c.moveTo(stemBottom.x,stemBottom.y);c.lineTo(stemTop.x,stemTop.y);c.stroke()
        tree.branches.forEach(b=>{
          const root=project(b.root),end=project(b.end)
          const span=(b.len*.27+.077)*(1-progress)
          const across=project({x:b.root.x+Math.cos(b.a)*span,y:b.root.y+.018+Math.sin(b.a)*span*.22,z:b.root.z-Math.sin(b.a)*span})
          const light=Math.cos(b.a+angle+.72)*.47+(b.kind%3)*.12
          const leaf=sprigs[light<-.19?b.kind%2:light>.35?4+b.kind%2:2+b.kind%2]
          draw.push({z:end.z*.82,paint:()=>{
            c.save();c.globalAlpha=1-progress
            c.transform((end.x-root.x)/260,(end.y-root.y)/260,(across.x-root.x)/77,(across.y-root.y)/77,root.x,root.y)
            c.drawImage(leaf,0,-77);c.restore()
          }})
        })
        const boxes=[
          [-1.08,.65,.62,.4,1],[-1.40,.51,.36,.43,0],[.88,.81,.53,.4,1],[1.23,.45,.37,.49,2],[.34,1.17,.36,.24,0],
        ]
        const papers=[['#c7a066','#967747','#ead09c','#833c32'],['#9b4138','#6a322c','#b85d4a','#e7bb78'],['#20583e','#214936','#3a7954','#d4a65b']]
        boxes.forEach(([x,z,bw,bh,color])=>{
          const q=project({x,y:-2.62,z})
          draw.push({z:q.z+.18,paint:()=>{c.globalAlpha=1-progress;gift(c,q.x,q.y,size,bw,bh,q.x>w*.5,papers[color]);c.globalAlpha=1}})
        })
      }
      if(progress>.001) {
        tree.needles.forEach(n=>{
          const q=project(mix(n.p,n.dest,progress))
          const s=Math.max(.65,n.s*size)
          draw.push({z:q.z,paint:()=>{c.globalAlpha=progress*.86;c.fillStyle=n.color;c.fillRect(q.x,q.y,s,s*1.24);c.globalAlpha=1}})
        })
      }
      tree.dust.forEach(d=>{
        const q=project(mix(d.p,d.dest,progress)),r=Math.max(.65,d.r*size)
        draw.push({z:q.z+.018,paint:()=>{
          if(r>1.35)c.drawImage(glow,q.x-r*1.6,q.y-r*1.6,r*3.2,r*3.2)
          else {c.fillStyle=q.z>0?'#d7b573':'#8a825c';c.fillRect(q.x,q.y,r,r)}
        }})
      })
      let prev: Pixel|null=null
      tree.bulbs.forEach((bulb,i)=>{
        const q=project(mix(bulb.p,bulb.dest,progress)), from=prev;prev=q
        if(from && progress<.16) draw.push({z:(q.z+from.z)/2-.015,paint:()=>{
          c.strokeStyle='rgba(208,163,82,'+((1-progress/.16)*.75)+')';c.lineWidth=Math.max(.75,size*.010)
          c.beginPath();c.moveTo(from.x,from.y);c.lineTo(q.x,q.y);c.stroke()
        }})
        draw.push({z:q.z+.035,paint:()=>{
          const r=Math.max(1.3,bulb.s*size);c.drawImage(glow,q.x-r,q.y-r,r*2,r*2)
          if(i%11===0 && q.z>0) flashes.push({x:q.x,y:q.y,r,p:i})
        }})
      })
      tree.ornaments.forEach(j=>{
        const q=project(mix(j.p,j.dest,progress)),r=j.s*size
        draw.push({z:q.z,paint:()=>c.drawImage(baubles[j.color],q.x-r,q.y-r*1.16,2*r,r*2.26)})
      })
      let frontScore=-Infinity,nextFront=''
      if(p.showPhotos) p.photos.forEach((photo,i)=>{
        const t=p.photos.length===1?.51:.81-.71*i/(p.photos.length-1), y=base+t*(tip-base)
        const a=photo.id==='taotao-postcard'?0:-.57+i*2.4
        const facing=Math.cos(a+angle)
        if(facing>frontScore){frontScore=facing;nextFront=photo.id}
        if(photo.id===p.activeId || facing<.04)return
        const q=project(mix(polar(a,radius(y)+.16,y),polar(a,2.5,y*1.21),progress))
        const width=size*(p.photos.length>10?.36:.49)*(.43+.57*facing),height=size*(p.photos.length>10?.43:.58),tilt=Math.sin(1.8+i*2.3)*.16
        const key=photo.src
        let img=photos.get(key)
        if(!img){img=new Image();img.onload=()=>{if(alive)wake()};img.src=key;photos.set(key,img)}
        draw.push({z:q.z+.1,paint:()=>{
          c.save();c.translate(q.x,q.y);c.rotate(tilt)
          c.fillStyle='rgba(8,15,11,.46)';c.fillRect(-width*.47,-height*.47,width,height)
          c.fillStyle='#f2e7d1';c.fillRect(-width/2,-height/2,width,height)
          const iw=width*.88,ih=height*.73,top=-height*.45
          c.fillStyle='#476557';c.fillRect(-iw/2,top,iw,ih)
          if(img?.complete&&img.naturalWidth){const d=Math.min(img.naturalWidth,img.naturalHeight);c.drawImage(img,(img.naturalWidth-d)/2,(img.naturalHeight-d)/2,d,d,-iw/2,top,iw,ih)}
          c.fillStyle='#524735';c.textAlign='center';c.textBaseline='middle';c.font=Math.max(3,height*.078)+'px Georgia, serif';c.fillText(Array.from(photo.caption).slice(0,12).join(''),0,height*.38,iw)
          c.fillStyle='#ba884d';c.fillRect(-width*.044,-height*.61,width*.09,height*.19)
          c.fillStyle='#e3b57c';c.fillRect(-width*.033,-height*.61,width*.021,height*.18)
          c.restore();hits.push({id:photo.id,x:q.x,y:q.y,width,height,tilt})
        }})
      })
      if(nextFront&&front!==nextFront){front=nextFront;p.onFrontChange(nextFront)}
      draw.sort((a,b)=>a.z-b.z).forEach(item=>item.paint())
      const top=project({x:0,y:tip+.17+progress*.14,z:0})
      star(c,top.x,top.y,.30*size,glow)
    }
    let lastFx=0
    const twinkle=(now:number)=>{
      f.setTransform(dpr,0,0,dpr,0,0);f.clearRect(0,0,w,h)
      tree.sky.forEach(s=>{
        const flicker=.53+Math.sin(now*.00064+s.p)*.17
        f.fillStyle='rgba(235,200,139,'+flicker+')';f.beginPath();f.arc(w*s.x,h*s.y,s.s,0,TAU);f.fill()
      })
      flashes.forEach(q=>{
        const shine=Math.max(0,Math.sin(now*.001+q.p))**8, r=q.r*(.55+shine)
        if(shine<.09)return
        f.strokeStyle='rgba(255,220,143,'+shine*.73+')';f.lineWidth=.85
        f.beginPath();f.moveTo(q.x-r,q.y);f.lineTo(q.x+r,q.y);f.moveTo(q.x,q.y-r*1.3);f.lineTo(q.x,q.y+r*1.3);f.stroke()
      })
    }
    function loop(now:number) {
      frame=0;if(!alive||document.hidden)return
      const dt=Math.min(.12,(now-last)*.001);last=now
      const motion=live.current.motionRef.current,target=live.current.scattered?1:0
      const mx=(motion?.x??0)*.85, my=(motion?.y??0)*.28
      const moving=Math.abs(progress-target)+Math.abs(mx-dx)+Math.abs(my-dy)>.001
      if(moving){const k=reduce.matches?1:1-Math.exp(-dt*5);progress+=(target-progress)*k;dx+=(mx-dx)*k;dy+=(my-dy)*k}
      else if(progress!==target||dx!==mx||dy!==my){progress=target;dx=mx;dy=my;dirty=true}
      if(dirty||moving){paint();lastFx=0}
      if(!lastFx||(!reduce.matches&&now-lastFx>=150)){twinkle(reduce.matches?0:now);lastFx=now}
      dirty=false
      if(moving) frame=requestAnimationFrame(loop)
      else timer=window.setTimeout(()=>{timer=0;frame=requestAnimationFrame(loop)},140)
    }
    function wake(){dirty=true;window.clearTimeout(timer);if(!frame&&alive&&!document.hidden)frame=requestAnimationFrame(loop)}
    repaint.current=wake
    function resize(){
      const box=canvas!.getBoundingClientRect();w=Math.max(1,box.width);h=Math.max(1,box.height);dpr=Math.min(1.65,devicePixelRatio||1)
      for(const el of [canvas!,fx!]){el.width=Math.round(w*dpr);el.height=Math.round(h*dpr)}
      wake()
    }
    const observer=new ResizeObserver(resize);observer.observe(canvas);resize()
    const pointers=new Map<number,{x:number;y:number}>()
    let dragged=false,startX=0,startY=0,lastDist=0
    const dist=()=>{const a=[...pointers.values()];return Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y)}
    const local=(e:PointerEvent)=>{const box=canvas.getBoundingClientRect();return{x:e.clientX-box.left,y:e.clientY-box.top}}
    const down=(e:PointerEvent)=>{
      if(e.button!==0)return
      pointers.set(e.pointerId,local(e));canvas.setPointerCapture(e.pointerId)
      if(pointers.size===1){startX=e.clientX;startY=e.clientY;dragged=false}
      if(pointers.size===2){lastDist=dist();dragged=true}
      canvas.style.cursor='grabbing'
    }
    const move=(e:PointerEvent)=>{
      const pt=local(e),prev=pointers.get(e.pointerId)
      if(!prev){canvas.style.cursor=hitAt(hits,pt.x,pt.y)?'pointer':'grab';return}
      pointers.set(e.pointerId,pt)
      if(pointers.size===2){const next=dist();if(lastDist>0)zoom=clamp(zoom*next/lastDist,.66,1.65);lastDist=next}
      else {yaw+=(pt.x-prev.x)*.009;pitch=clamp(pitch+(pt.y-prev.y)*.005,-.32,.65)}
      if(Math.hypot(e.clientX-startX,e.clientY-startY)>5)dragged=true
      wake()
    }
    const up=(e:PointerEvent)=>{
      if(!pointers.delete(e.pointerId))return
      if(!pointers.size && !dragged && e.type==='pointerup'){
        const pt=local(e), hit=hitAt(hits,pt.x,pt.y)
        if(hit)live.current.onSelect(hit.id)
      }
      if(canvas.hasPointerCapture(e.pointerId))canvas.releasePointerCapture(e.pointerId)
      canvas.style.cursor='grab'
    }
    const wheel=(e:WheelEvent)=>{e.preventDefault();zoom=clamp(zoom*Math.exp(-e.deltaY*.0015),.66,1.65);wake()}
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Enter'&&live.current.showPhotos&&front){live.current.onSelect(front);return}
      switch(e.key){case 'ArrowLeft':yaw-=.16;break;case 'ArrowRight':yaw+=.16;break;case 'ArrowUp':pitch=clamp(pitch-.07,-.32,.65);break;case 'ArrowDown':pitch=clamp(pitch+.07,-.32,.65);break;case '+':case '=':zoom=clamp(zoom*1.12,.66,1.65);break;case '-':zoom=clamp(zoom/1.12,.66,1.65);break;default:return}
      e.preventDefault();wake()
    }
    const visible=()=>{if(document.hidden){cancelAnimationFrame(frame);frame=0;window.clearTimeout(timer)}else wake()}
    canvas.addEventListener('pointerdown',down);canvas.addEventListener('pointermove',move);canvas.addEventListener('pointerup',up);canvas.addEventListener('pointercancel',up)
    canvas.addEventListener('wheel',wheel,{passive:false});canvas.addEventListener('keydown',key);document.addEventListener('visibilitychange',visible)
    return ()=>{
      alive=false;repaint.current=()=>{};window.clearTimeout(timer);cancelAnimationFrame(frame);observer.disconnect()
      photos.forEach(img=>{img.onload=null})
      canvas.removeEventListener('pointerdown',down);canvas.removeEventListener('pointermove',move);canvas.removeEventListener('pointerup',up);canvas.removeEventListener('pointercancel',up)
      canvas.removeEventListener('wheel',wheel);canvas.removeEventListener('keydown',key);document.removeEventListener('visibilitychange',visible)
    }
  },[])
  return <div style={{position:'relative',width:'100%',height:'100%'}}>
    <canvas ref={ref} tabIndex={0} aria-label="互动圣诞树，可拖动旋转、滚动缩放，按回车查看正面的照片" style={{display:'block',width:'100%',height:'100%',touchAction:'none',cursor:'grab'}}/>
    <canvas ref={glitter} aria-hidden="true" style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}}/>
  </div>
}
