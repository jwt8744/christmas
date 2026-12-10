import { Component, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { OrbitControls } from '@react-three/drei'
import { Bloom, EffectComposer } from '@react-three/postprocessing'
import * as THREE from 'three'
import { BASE, FLOOR, TAU, TIP, createFoliage, createJewels, createLights, createWire, radiusAt, starGeometry } from './treeGeometry'

type Photo = { id: string; src: string; caption: string }
export type TreeSceneProps = {
  scattered: boolean
  showPhotos: boolean
  photos: Photo[]
  activeId: string | null
  onSelect: (id: string) => void
  onFrontChange: (id: string) => void
  motionRef: RefObject<{x: number; y: number} | null>
  onReady: () => void
  onError: () => void
}
type Progress = RefObject<number>

const lightVertex = `
  uniform float scatter, time, pixels;
  attribute vec3 endPoint;
  attribute float diameter, phase, rays;
  varying vec3 tint;
  varying float glint, pulse;
  void main(){
    vec3 p=mix(position,endPoint,scatter);
    p.y+=sin(phase+time*0.23)*0.085*scatter;
    p.x+=sin(scatter*3.14159)*sin(phase)*0.35;
    vec4 mv=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mv;
    gl_PointSize=clamp(diameter*pixels/-mv.z,1.15,64.);
    tint=color; glint=rays; pulse=0.90+0.10*sin(phase*5.2+time*(0.72+0.13*phase));
  }`
const lightFragment = `
  varying vec3 tint;
  varying float glint, pulse;
  void main(){
    vec2 c=abs(gl_PointCoord-0.5)*2.;
    float r=length(c);
    float halo=exp(-4.9*r*r)*(1.-smoothstep(0.64,1.,r));
    float nucleus=exp(-19.*r*r);
    float crossRay=pow(max(0.,1.-r),1.6)*exp(-13.*min(c.x,c.y))*glint;
    float energy=0.37*halo+1.45*nucleus+0.72*crossRay;
    if(energy<0.007)discard;
    gl_FragColor=vec4(tint*pulse,energy);
    #include <colorspace_fragment>
  }`

function Lights({progress, ambient = false, still}: {progress: Progress; ambient?: boolean; still: boolean}) {
  const material = useRef<THREE.ShaderMaterial>(null)
  const g = useMemo(() => createLights(ambient), [ambient])
  const uniforms = useMemo(() => ({scatter:{value:0}, time:{value:0}, pixels:{value:1000}}), [])
  useEffect(() => () => g.dispose(), [g])
  useFrame(({clock, gl, size, camera}) => {
    if (!material.current) return
    uniforms.time.value = still ? 0 : clock.elapsedTime
    uniforms.scatter.value = ambient ? 0 : progress.current
    uniforms.pixels.value = size.height * gl.getPixelRatio() * camera.projectionMatrix.elements[5] / 2
  })
  return <points geometry={g} frustumCulled={false}>
    <shaderMaterial ref={material} vertexShader={lightVertex} fragmentShader={lightFragment} uniforms={uniforms} vertexColors transparent depthWrite={false} blending={THREE.AdditiveBlending}/>
  </points>
}

function Pine({progress}: {progress: Progress}) {
  const mesh = useRef<THREE.Mesh>(null)
  const g = useMemo(createFoliage, [])
  const wire = useMemo(() => {
    const geo = createWire()
    const mat = new THREE.LineBasicMaterial({color:'#e4bf74', transparent:true, opacity:0.77})
    return new THREE.Line(geo, mat)
  }, [])
  useEffect(() => () => {g.dispose(); wire.geometry.dispose(); wire.material.dispose()}, [g, wire])
  useFrame(() => {
    if (mesh.current?.morphTargetInfluences) mesh.current.morphTargetInfluences[0] = progress.current
    wire.material.opacity = 0.77 * (1 - progress.current) ** 4
    wire.visible = progress.current < 0.95
  })
  return <>
    <mesh ref={mesh} args={[g]} frustumCulled={false}>
      <meshBasicMaterial vertexColors side={THREE.DoubleSide}/>
    </mesh>
    <primitive object={wire}/>
  </>
}

function StudioReflections() {
  const scene = useThree(s => s.scene)
  useLayoutEffect(() => {
    // Softboxes and long window reflections give even very small baubles a
    // metallic edge without fetching an HDR panorama over the network.
    const w = 128, h = 64, data = new Float32Array(w*h*4)
    for (let y=0; y<h; y++) for(let x=0; x<w; x++) {
      const u=x/w, v=y/h
      const panel = (a:number,b:number,sw:number,sh:number) =>
        Math.exp(-(Math.abs((u-a)/sw)**6) - (Math.abs((v-b)/sh)**6))
      const key=panel(0.18,0.65,0.043,0.22)*3.8, fill=panel(0.73,0.54,0.065,0.16)*2.2, ceiling=panel(0.47,0.85,0.28,0.07)*1.15
      const i=4*(y*w+x)
      data[i]=0.045+key+fill*0.85+ceiling
      data[i+1]=0.071+key*0.89+fill*0.63+ceiling
      data[i+2]=0.055+key*0.76+fill*0.36+ceiling*0.85
      data[i+3]=1
    }
    const tex=new THREE.DataTexture(data,w,h,THREE.RGBAFormat,THREE.FloatType)
    tex.mapping=THREE.EquirectangularReflectionMapping
    tex.needsUpdate=true
    const prior=scene.environment
    scene.environment=tex
    return () => {scene.environment=prior; tex.dispose()}
  }, [scene])
  return null
}

function Baubles({progress}: {progress:Progress}) {
  const jewels=useMemo(createJewels, [])
  const spheres=useRef<THREE.InstancedMesh>(null)
  const caps=useRef<THREE.InstancedMesh>(null)
  const dummy=useMemo(()=>new THREE.Object3D(),[])
  const last=useRef(-2)
  useLayoutEffect(() => {
    jewels.forEach((j,i)=>spheres.current?.setColorAt(i,j.color))
    if(spheres.current?.instanceColor) spheres.current.instanceColor.needsUpdate=true
    last.current=-2
  },[jewels])
  useFrame(()=>{
    if(!spheres.current || !caps.current || Math.abs(last.current-progress.current)<0.00003) return
    last.current=progress.current
    jewels.forEach((j,i)=>{
      dummy.position.lerpVectors(j.position,j.target,progress.current)
      dummy.scale.setScalar(j.radius*(1-0.28*progress.current))
      dummy.updateMatrix()
      spheres.current!.setMatrixAt(i,dummy.matrix)
      dummy.position.y+=dummy.scale.y*0.98
      dummy.scale.multiply(new THREE.Vector3(0.26,0.23,0.26))
      dummy.updateMatrix()
      caps.current!.setMatrixAt(i,dummy.matrix)
    })
    spheres.current.instanceMatrix.needsUpdate=true
    caps.current.instanceMatrix.needsUpdate=true
  })
  return <>
    <instancedMesh ref={spheres} args={[undefined,undefined,jewels.length]} frustumCulled={false}>
      <sphereGeometry args={[1,18,12]}/>
      <meshStandardMaterial metalness={0.79} roughness={0.20} envMapIntensity={1.15}/>
    </instancedMesh>
    <instancedMesh ref={caps} args={[undefined,undefined,jewels.length]} frustumCulled={false}>
      <cylinderGeometry args={[1,0.86,1,8]}/>
      <meshStandardMaterial color="#d3ac62" metalness={0.8} roughness={0.26}/>
    </instancedMesh>
  </>
}

function WrappedGift({width,height,depth,paper,ribbon,x,z,angle}: {width:number;height:number;depth:number;paper:string;ribbon:string;x:number;z:number;angle:number}) {
  const loops = useMemo(()=>[-1,1].map(side=>{
    const r=width*0.25
    const curve=new THREE.CatmullRomCurve3([
      new THREE.Vector3(0,0,0), new THREE.Vector3(side*r*0.55,r*0.79,r*0.12),
      new THREE.Vector3(side*r,r*0.92,-r*0.03), new THREE.Vector3(side*r*1.09,r*0.48,-r*0.06),
      new THREE.Vector3(side*r*0.51,r*0.16,0), new THREE.Vector3(0,0.018,0)
    ])
    // A flat, two-sided ribbon has a broad face and a fine profile as it turns.
    const vertices:number[]=[], uvs:number[]=[]
    const steps=22, band=width*0.115
    const edge=(t:number,s:number)=>{
      const p=curve.getPoint(t)
      const twist=Math.sin(t*Math.PI)*0.42+side*0.12
      return [p.x + s*band*twist*0.23,p.y+s*band*twist,p.z+s*band*(1-Math.abs(twist)*0.35)]
    }
    for(let i=0;i<steps;i++){
      const a=i/steps,b=(i+1)/steps
      vertices.push(...edge(a,-0.5),...edge(a,0.5),...edge(b,-0.5),...edge(a,0.5),...edge(b,0.5),...edge(b,-0.5))
      uvs.push(0,a,1,a,0,b,1,a,1,b,0,b)
    }
    const geo=new THREE.BufferGeometry()
    geo.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3))
    geo.setAttribute('uv',new THREE.Float32BufferAttribute(uvs,2)); geo.computeVertexNormals()
    return geo
  }),[width])
  useEffect(()=>()=>loops.forEach(g=>g.dispose()),[loops])
  return <group position={[x,FLOOR+height/2+0.014,z]} rotation-y={angle}>
    <mesh><boxGeometry args={[width,height,depth]}/><meshStandardMaterial color={paper} roughness={0.54} metalness={0.17}/></mesh>
    <mesh><boxGeometry args={[width*0.155,height+0.008,depth+0.009]}/><meshStandardMaterial color={ribbon} metalness={0.68} roughness={0.30}/></mesh>
    <mesh><boxGeometry args={[width+0.009,height+0.014,depth*0.16]}/><meshStandardMaterial color={ribbon} metalness={0.68} roughness={0.30}/></mesh>
    <group position-y={height/2+0.015}>{loops.map((g,i)=><mesh key={i} geometry={g}><meshStandardMaterial color={ribbon} side={THREE.DoubleSide} metalness={0.6} roughness={0.30}/></mesh>)}</group>
  </group>
}

function Keepsakes({progress}: {progress:Progress}) {
  const trunk=useRef<THREE.Group>(null), top=useRef<THREE.Group>(null)
  const geo=useMemo(starGeometry,[])
  useEffect(()=>()=>geo.dispose(),[geo])
  useFrame(()=>{
    if(trunk.current) trunk.current.scale.setScalar(Math.max(0.002,1-progress.current))
    if(top.current){
      top.current.position.y=TIP+0.13+0.18*progress.current
      top.current.rotation.y=0.11+progress.current*0.38
      top.current.scale.setScalar(1-progress.current*0.26)
    }
  })
  return <>
    <group ref={trunk}>
      <mesh position-y={(BASE+FLOOR)/2}><cylinderGeometry args={[0.092,0.145,BASE-FLOOR+0.42,9]}/><meshStandardMaterial color="#55382a" roughness={1}/></mesh>
      <WrappedGift width={0.72} height={0.41} depth={0.53} x={-0.92} z={1.34} angle={-0.25} paper="#8b322e" ribbon="#e8bd73"/>
      <WrappedGift width={0.47} height={0.44} depth={0.44} x={-1.40} z={0.93} angle={0.27} paper="#c19a57" ribbon="#6b2927"/>
      <WrappedGift width={0.54} height={0.40} depth={0.43} x={0.87} z={1.44} angle={0.19} paper="#aa4540" ribbon="#deb875"/>
      <WrappedGift width={0.40} height={0.53} depth={0.40} x={1.32} z={0.96} angle={-0.23} paper="#175c43" ribbon="#d0a35c"/>
      <WrappedGift width={0.36} height={0.23} depth={0.32} x={0.35} z={1.60} angle={-0.40} paper="#dabf88" ribbon="#873b35"/>
    </group>
    <group ref={top} position-y={TIP+0.13}>
      <mesh geometry={geo}><meshBasicMaterial vertexColors side={THREE.DoubleSide}/></mesh>
      <mesh position-y={-0.28}><cylinderGeometry args={[0.016,0.028,0.24,8]}/><meshStandardMaterial color="#cfaa54" metalness={0.78} roughness={0.3}/></mesh>
    </group>
  </>
}

function photoPosition(i:number,count:number,id:string) {
  const t=count===1?0.51:0.81-0.71*i/(count-1)
  const y=BASE+t*(TIP-BASE)
  const angle=id==='taotao-postcard'?0:-0.57+i*2.40
  const radius=radiusAt(y)+0.16
  return {angle,position:new THREE.Vector3(Math.sin(angle)*radius,y,Math.cos(angle)*radius)}
}

function usePaperTexture(photo:Photo) {
  const [texture,setTexture]=useState<THREE.CanvasTexture|null>(null)
  useEffect(()=>{
    const canvas=document.createElement('canvas')
    canvas.width=320; canvas.height=376
    const ctx=canvas.getContext('2d')
    if(!ctx)return
    const tex=new THREE.CanvasTexture(canvas)
    tex.colorSpace=THREE.SRGBColorSpace
    tex.anisotropy=4
    let alive=true
    const draw=(img?:HTMLImageElement)=>{
      if(!alive)return
      ctx.fillStyle='#f8edda'; ctx.fillRect(0,0,320,376)
      const box=288
      ctx.fillStyle='#435e51'; ctx.fillRect(16,15,box,box)
      if(img){
        const d=Math.min(img.naturalWidth,img.naturalHeight)
        ctx.drawImage(img,(img.naturalWidth-d)/2,(img.naturalHeight-d)/2,d,d,16,15,box,box)
      }
      ctx.fillStyle='#56483a'; ctx.font='20px Georgia, serif'; ctx.textAlign='center'; ctx.textBaseline='middle'
      const caption = [...photo.caption]
      while(caption.length>1 && ctx.measureText(caption.join('')).width>275)caption.pop()
      ctx.fillText(caption.join(''),160,338,280)
      tex.needsUpdate=true
    }
    draw()
    setTexture(tex)
    const img=new Image()
    img.crossOrigin='anonymous'; img.onload=()=>draw(img); img.src=photo.src
    return ()=>{alive=false; img.onload=null; tex.dispose()}
  },[photo.src,photo.caption])
  return texture
}

function Frame({photo,index,count,progress,active,onSelect}: {photo:Photo;index:number;count:number;progress:Progress;active:boolean;onSelect:(id:string)=>void}) {
  const ref=useRef<THREE.Group>(null)
  const backTexture=useMemo(()=>{
    const canvas=document.createElement('canvas');canvas.width=240;canvas.height=282
    const c=canvas.getContext('2d')!
    c.fillStyle='#eee0c5';c.fillRect(0,0,240,282)
    c.strokeStyle='#c7ac78';c.lineWidth=2;c.strokeRect(11,13,218,256)
    c.save()
    c.translate(120,139);c.rotate(-0.12);c.strokeStyle='#9c793e';c.fillStyle='#9c793e'
    for(const r of [58,51]) {c.lineWidth=r===58?4:1.5;c.beginPath();c.arc(-14,0,r,0,TAU);c.stroke()}
    c.textAlign='center';c.font='bold 14px Georgia';c.fillText('WINTER',-14,-19)
    c.font='bold 15px Georgia';c.fillText('25 DEC',-14,22)
    c.beginPath()
    for(let i=0;i<10;i++){
      const a=i*TAU/10-Math.PI/2,r=i%2===0?13:5.8
      const x=-14+Math.cos(a)*r,y=-1+Math.sin(a)*r
      if(i===0)c.moveTo(x,y);else c.lineTo(x,y)
    }
    c.closePath();c.fill()
    c.lineWidth=3
    for(const d of [-13,0,13]){
      c.beginPath();c.moveTo(34,d);c.bezierCurveTo(51,d-12,63,d+10,82,d-3);c.stroke()
    }
    c.restore()
    const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;return tex
  },[])
  useEffect(()=>()=>backTexture.dispose(),[backTexture])
  const texture=usePaperTexture(photo)
  const {angle,position}=useMemo(()=>photoPosition(index,count,photo.id),[index,count,photo.id])
  const target=useMemo(()=>new THREE.Vector3(Math.sin(angle)*2.65,position.y*1.27,Math.cos(angle)*2.12),[angle,position])
  const normal=useMemo(()=>new THREE.Vector3(),[]), world=useMemo(()=>new THREE.Vector3(),[])
  const width=count>10?0.35:0.47, height=width*376/320
  const canvas=useThree(s=>s.gl.domElement)
  useEffect(()=>()=>{canvas.style.cursor=''},[canvas])
  useFrame(()=>{
    if(!ref.current)return
    const p=progress.current
    ref.current.position.lerpVectors(position,target,p)
    ref.current.rotation.set(-0.025,angle+Math.sin(index*1.2)*0.08,Math.sin(1.8+index*2.3)*0.16)
    ref.current.scale.setScalar(active?0.02:1)
  })
  return <group ref={ref} position={position} rotation={[0,angle,0]}
    onPointerOver={event=>{event.stopPropagation(); canvas.style.cursor='pointer'}}
    onPointerOut={()=>{canvas.style.cursor=''}}
    onClick={event=>{
      if(!ref.current || event.delta>6)return
      ref.current.getWorldDirection(normal)
      ref.current.getWorldPosition(world)
      if(normal.dot(world.subVectors(event.camera.position,world))<=0)return
      event.stopPropagation(); onSelect(photo.id)
    }}>
    <mesh><boxGeometry args={[width,height,0.012]}/><meshStandardMaterial color="#deccb0" roughness={0.92}/></mesh>
    <mesh position-z={-0.0075} rotation-y={Math.PI}><planeGeometry args={[width,height]}/><meshBasicMaterial map={backTexture}/></mesh>
    {texture&&<mesh position-z={0.0075}><planeGeometry args={[width,height]}/><meshBasicMaterial map={texture}/></mesh>}
    <mesh position={[0,height/2+0.015,0.014]} rotation-z={-0.07}>
      <boxGeometry args={[0.050,0.115,0.039]}/><meshStandardMaterial color="#b48551" roughness={0.9}/>
    </mesh>
    <mesh position={[0,height/2+0.015,0.036]} rotation-z={-0.07}>
      <boxGeometry args={[0.051,0.013,0.009]}/><meshStandardMaterial color="#cbaa6e" metalness={0.72} roughness={0.36}/>
    </mesh>
  </group>
}

function Ground() {
  const mat=useMemo(()=>new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,
    vertexShader:'varying vec2 vUv; void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'varying vec2 vUv; void main(){float r=length((vUv-.5)*2.);float g=pow(max(1.-r*r,0.),3.0);gl_FragColor=vec4(.105,.17,.108,g*.36);\n#include <colorspace_fragment>\n}'
  }),[])
  useEffect(()=>()=>mat.dispose(),[mat])
  return <mesh position={[0,FLOOR-0.018,0]} rotation-x={-Math.PI/2} material={mat}><planeGeometry args={[7,6]}/></mesh>
}

function TreeWorld(props:TreeSceneProps) {
  const {camera,size,gl}=useThree()
  const group=useRef<THREE.Group>(null), progress=useRef(0)
  const [still,setStill]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
  const lastFront=useRef(''), lastCheck=useRef(-1), ready=useRef(false), hasMoved=useRef(false)
  const callbacks=useRef(props)
  callbacks.current=props
  const localCamera=useMemo(()=>new THREE.Vector3(),[])
  const mounts=useMemo(()=>props.photos.map((photo,i)=>({id:photo.id,...photoPosition(i,props.photos.length,photo.id)})),[props.photos])
  useEffect(()=>{
    const query=matchMedia('(prefers-reduced-motion: reduce)')
    const change=()=>setStill(query.matches)
    query.addEventListener('change',change)
    return ()=>query.removeEventListener('change',change)
  },[])
  useLayoutEffect(()=>{
    const aspect=size.width/Math.max(size.height,1)
    const distance=Math.max(11.47,7.30/aspect)
    camera.position.setLength(distance)
    camera.updateProjectionMatrix()
  },[camera,size.width,size.height])
  useEffect(()=>{
    const lost=(e:Event)=>{e.preventDefault(); callbacks.current.onError()}
    gl.domElement.addEventListener('webglcontextlost',lost)
    return ()=>gl.domElement.removeEventListener('webglcontextlost',lost)
  },[gl])
  useFrame(({clock},delta)=>{
    if(!group.current)return
    const dt=Math.min(delta,0.09)
    progress.current=THREE.MathUtils.damp(progress.current,props.scattered?1:0,still?30:3.3,dt)
    group.current.scale.setScalar(1 - progress.current * 0.22)
    const motion=props.motionRef.current
    const angle=still||hasMoved.current||props.activeId?0:0.075*Math.sin(clock.elapsedTime*0.14)
    group.current.rotation.y=THREE.MathUtils.damp(group.current.rotation.y,angle+(motion?.x??0)*0.85,5,dt)
    group.current.rotation.x=THREE.MathUtils.damp(group.current.rotation.x,(motion?.y??0)*0.28,5,dt)
    if(!ready.current){
      ready.current=true
      callbacks.current.onReady()
    }
    if(!props.showPhotos||clock.elapsedTime-lastCheck.current<0.13||!mounts.length)return
    lastCheck.current=clock.elapsedTime
    localCamera.copy(camera.position)
    group.current.worldToLocal(localCamera)
    const cameraAngle=Math.atan2(localCamera.x,localCamera.z)
    let best=mounts[0],score=-Infinity
    for(const mount of mounts){
      const dot=Math.cos(cameraAngle-mount.angle)
      if(dot>score){score=dot;best=mount}
    }
    if(best.id!==lastFront.current){lastFront.current=best.id;callbacks.current.onFrontChange(best.id)}
  },-2)
  return <>
    <StudioReflections/>
    <ambientLight intensity={1.1}/>
    <directionalLight position={[-3,5,5]} intensity={2.8} color="#ffedc9"/>
    <directionalLight position={[3.2,1,-2.5]} intensity={1.8} color="#ffc178"/>
    <Ground/>
    <Lights progress={progress} ambient still={still}/>
    <group ref={group}>
      <Pine progress={progress}/>
      <Baubles progress={progress}/>
      <Keepsakes progress={progress}/>
      <Lights progress={progress} still={still}/>
      {props.showPhotos && props.photos.map((photo,i)=><Frame key={photo.id} photo={photo} index={i} count={props.photos.length} progress={progress} active={photo.id===props.activeId} onSelect={props.onSelect}/>)}
    </group>
    <OrbitControls makeDefault target={[0,-0.19,0]} enablePan={false} enableDamping dampingFactor={0.09} rotateSpeed={0.62} zoomSpeed={0.70}
      minPolarAngle={Math.PI*0.26} maxPolarAngle={Math.PI*0.61} minDistance={5.8} maxDistance={18} onStart={()=>{hasMoved.current=true}}/>
    <EffectComposer multisampling={2}>
      <Bloom mipmapBlur intensity={0.56} luminanceThreshold={0.77} luminanceSmoothing={0.30} radius={0.58}/>
    </EffectComposer>
  </>
}

class SceneBoundary extends Component<{children:ReactNode;onError:()=>void},{failed:boolean}> {
  state={failed:false}
  static getDerivedStateFromError(){return {failed:true}}
  componentDidCatch(){this.props.onError()}
  render(){return this.state.failed?null:this.props.children}
}

export default function TreeScene(props:TreeSceneProps) {
  const checkContext = useCallback((element: HTMLCanvasElement | null) => {
    if (!element) return
    try {
      // R3F configures its renderer after observing the first nonzero size.
      // Reuse the actual canvas context so a disabled GPU can select the
      // postcard fallback before that asynchronous configuration starts.
      if (!element.getContext('webgl2',{alpha:true,antialias:true,powerPreference:'high-performance'})) props.onError()
    } catch { props.onError() }
  },[props.onError])
  return <SceneBoundary onError={props.onError}>
    <Canvas ref={checkContext} camera={{position:[0,1.05,10.5],fov:34,near:0.1,far:65}} dpr={[1,1.65]}
      style={{width:'100%',height:'100%',touchAction:'none'}}
      gl={{alpha:true,antialias:true,powerPreference:'high-performance',toneMapping:THREE.ACESFilmicToneMapping}}>
      <Suspense fallback={null}><TreeWorld {...props}/></Suspense>
    </Canvas>
  </SceneBoundary>
}
