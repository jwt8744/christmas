import { useEffect, useRef } from 'react'

const tau = 2 * Math.PI

// Prepaint the soft edges once, including the glint used at the tip of a meteor.
function sprite(kind: 'snow' | 'haze' | 'star' | 'crystal') {
  const bitmap = document.createElement('canvas')
  bitmap.width = bitmap.height = 64
  const brush = bitmap.getContext('2d')!
  brush.translate(32, 32)
  const glow = brush.createRadialGradient(0, 0, 0, 0, 0, 32)
  if (kind === 'star') {
    glow.addColorStop(0, '#fffad9')
    glow.addColorStop(.15, '#ffcc7190')
    glow.addColorStop(.45, '#ffaa3b28')
    glow.addColorStop(1, '#ffae4100')
  } else {
    glow.addColorStop(0, '#fffdf4')
    glow.addColorStop(kind === 'snow' ? .45 : .15, kind === 'snow' ? '#fffcedeb' : '#faf9eaaa')
    glow.addColorStop(1, '#f2fff500')
  }
  brush.fillStyle = glow
  brush.globalAlpha = kind === 'crystal' ? .18 : 1
  brush.fillRect(-32, -32, 64, 64)
  brush.globalAlpha = 1
  if (kind === 'star') {
    brush.fillStyle = '#fff2c3'
    brush.beginPath()
    brush.moveTo(0, -29)
    for (let i = 0; i < 4; i++) {
      brush.bezierCurveTo(1.5, -4, 4, -1.5, 29, 0)
      brush.rotate(tau / 4)
    }
    brush.fill()
  } else if (kind === 'crystal') {
    brush.lineWidth = 3.4
    brush.strokeStyle = '#fffdf3'
    brush.lineCap = 'round'
    brush.beginPath()
    for (let i = 0; i < 6; i++) {
      brush.moveTo(0, 0); brush.lineTo(0, -28)
      brush.moveTo(-8, -21); brush.lineTo(0, -14); brush.lineTo(8, -21)
      brush.rotate(tau / 6)
    }
    brush.stroke()
  }
  return bitmap
}

// Keep each flake in the same part of the sky when resizing or closing a photo.
function makeSky() {
  let seed = 1225
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647
  const flakes = Array.from({length: 240}, (_, i) => {
    const near = i % 3 === 0
    const depth = near ? .6 + random() * .4 : random() * .45
    const crystal = i % 21 === 0
    const kind: 'snow' | 'haze' | 'crystal' = crystal ? 'crystal' : i % 9 === 0 ? 'haze' : 'snow'
    return {
      x: random(), y: random(), phase: random() * tau,
      speed: 13 + depth * 47, sway: 6 + depth * 19,
      size: crystal ? 10 + random() * 6 : kind === 'haze' ? 10 + random() * 12 : 1.6 + depth * 4.6,
      opacity: crystal ? .64 : kind === 'haze' ? .25 : .35 + random() * .45,
      kind,
    }
  })
  const stars = Array.from({length: 92}, (_, i) => ({
    x: random(), y: random(), phase: random() * tau, rate: 1 + random() * 1.5,
    size: i % 6 === 0 ? 10 + random() * 11 : 3 + random() * 4,
  }))
  return {flakes, stars, snow: sprite('snow'), haze: sprite('haze'), crystal: sprite('crystal'), star: sprite('star')}
}

function meteor(ctx: CanvasRenderingContext2D, star: HTMLCanvasElement, time: number, w: number, h: number, portrait: boolean, textEdge: number) {
  const interval = 11.5
  const t = (time - 1) % interval / 1.7
  if (t <= 0 || t >= 1) return
  const pass = Math.floor((time - 1) / interval) % 3
  // Cross the open sky above the desktop greeting or beside the star on phones.
  const distance = Math.min(w * .36, 490)
  const start = portrait ? textEdge + 20 + pass * 20 : Math.min(h * (.065 + pass * .025), textEdge * .45)
  const drop = portrait ? distance * .34 : Math.min(distance * .32, (textEdge - start) * .83)
  const x = w * (portrait ? .46 : .55) - distance * t
  const y = start + drop * t
  const tail = distance * Math.min(.4, t)
  const alpha = Math.sin(t * Math.PI)
  const size = (portrait ? 16 : 22) * alpha
  ctx.save()
  ctx.translate(x, y)
  ctx.globalAlpha = alpha
  ctx.drawImage(star, -size / 2, -size / 2, size, size)
  ctx.rotate(-Math.atan2(drop, distance))
  const trail = ctx.createLinearGradient(0, 0, tail, 0)
  trail.addColorStop(0, '#fff8d1')
  trail.addColorStop(.35, '#ffd48f9c')
  trail.addColorStop(1, '#efa74300')
  ctx.fillStyle = trail
  ctx.beginPath()
  ctx.moveTo(0, -.95); ctx.lineTo(tail, 0); ctx.lineTo(0, .95)
  ctx.fill()
  for (let i = 0; i < 16; i++) {
    const offset = (i / 16 + t * 1.6) % 1
    ctx.globalAlpha = alpha * (1 - offset)
    ctx.drawImage(star, offset * tail - 2, Math.sin(i * 17) * offset * 8 - 2, 4, 4)
  }
  ctx.restore()
}

export default function WinterSky({paused}: {paused: boolean}) {
  const ref = useRef<HTMLCanvasElement>(null)
  const elapsed = useRef(0)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const sky = makeSky()
    const reduce = matchMedia('(prefers-reduced-motion: reduce)')
    const greeting = canvas.parentElement!.querySelector('.dedication')!
    let w = 0, h = 0, frame = 0, last = 0
    let portrait = false
    let left = 0, right = 0, top = 0, bottom = 0

    const paint = () => {
      if (!w || !h) return
      const time = elapsed.current
      ctx.clearRect(0, 0, w, h)
      const wind = Math.sin(time * .45) * 17
      const density = Math.min(1, Math.max(.39, w * h / 1320000))
      // Dim the sky smoothly behind the actual text, including narrow layouts.
      const light = (x: number, y: number) => {
        const gap = Math.max(left - x, x - right, top - y, y - bottom, 0)
        return (.13 + .87 * Math.min(1, gap / 50)) * Math.min(1, y / 65, (h - y) / 65)
      }
      for (let i = 0; i < density * sky.stars.length; i++) {
        const s = sky.stars[i]
        const x = s.x * w, y = s.y * h
        const gleam = (.5 + .5 * Math.sin(time * s.rate + s.phase)) ** 3
        const size = s.size * (.65 + .5 * gleam)
        ctx.globalAlpha = light(x, y) * (.33 + .64 * gleam)
        ctx.drawImage(sky.star, x - size / 2, y - size / 2, size, size)
      }
      for (let i = 0; i < density * sky.flakes.length; i++) {
        const f = sky.flakes[i]
        const phase = f.phase + time * (.52 + .25 * f.y)
        const x = f.x * w + Math.sin(phase) * f.sway + wind * f.sway / 25
        const y = (f.y * h + f.speed * time) % h
        const size = f.size * (portrait ? .94 : 1)
        ctx.globalAlpha = light(x, y) * f.opacity * (.83 + .17 * Math.sin(phase * 2))
        if (f.kind === 'crystal') {
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(phase)
          ctx.drawImage(sky.crystal, -size / 2, -size / 2, size, size)
          ctx.restore()
        } else {
          ctx.drawImage(sky[f.kind], x - size / 2, y - size / 2, size, size)
        }
      }
      if (!reduce.matches) meteor(ctx, sky.star, time, w, h, portrait, portrait ? bottom : top)
    }

    const resize = () => {
      const box = canvas.getBoundingClientRect()
      const text = greeting.getBoundingClientRect()
      left = text.left - box.left; right = text.right - box.left
      top = text.top - box.top; bottom = text.bottom - box.top
      portrait = matchMedia('(max-width:760px) and (orientation:portrait)').matches
      w = box.width; h = box.height
      const ratio = Math.min(devicePixelRatio, 1.75, Math.sqrt(2500000 / (w * h)))
      canvas.width = Math.round(w * ratio)
      canvas.height = Math.round(h * ratio)
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0)
      paint()
    }
    const tick = (now: number) => {
      if (document.hidden || reduce.matches) return
      if (now - last >= 32) {
        elapsed.current += Math.min(.1, (now - last) / 1000)
        last = now
        paint()
      }
      frame = requestAnimationFrame(tick)
    }
    const sync = () => {
      cancelAnimationFrame(frame)
      if (document.hidden || paused) return
      if (reduce.matches) { paint(); return }
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(canvas)
    observer.observe(greeting)
    document.addEventListener('visibilitychange', sync)
    reduce.addEventListener('change', sync)
    resize()
    sync()
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      document.removeEventListener('visibilitychange', sync)
      reduce.removeEventListener('change', sync)
    }
  }, [paused])
  return <canvas className="winter-sky" ref={ref} aria-hidden="true"/>
}
