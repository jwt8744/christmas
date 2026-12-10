import * as THREE from 'three'

export const BASE = -2.06
export const TIP = 2.42
export const FLOOR = -2.64
export const TAU = Math.PI * 2

function seeded(seed: number) {
  return () => {
    seed |= 0
    seed = seed + 0x6D2B79F5 | 0
    let value = Math.imul(seed ^ seed >>> 15, 1 | seed)
    value = value + Math.imul(value ^ value >>> 7, 61 | value) ^ value
    return ((value ^ value >>> 14) >>> 0) / 4294967296
  }
}

export function radiusAt(y: number) {
  return Math.max(0.025, 1.78 * Math.pow(THREE.MathUtils.clamp((TIP - y) / (TIP - BASE), 0, 1), 0.88))
}

function cloudPoint(rand: () => number) {
  const a = rand() * TAU
  const r = 1.45 + Math.pow(rand(), 0.72) * 2.75
  return new THREE.Vector3(Math.sin(a) * r, (rand() - 0.5) * 5.6 + 0.24 * Math.sin(a * 3), Math.cos(a) * r * 0.75)
}

function geometry(vertices: number[], colors: number[], targets: number[]) {
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.morphAttributes.position = [new THREE.Float32BufferAttribute(targets, 3)]
  geo.computeBoundingSphere()
  return geo
}

// Each whorl grows a set of separate drooping boughs. Short side shoots
// on each bough carry two ranks of tapered needles, as on a fir sprig.
export function createFoliage() {
  const rand = seeded(140719)
  const vertices: number[] = [], colors: number[] = [], targets: number[] = []
  const low = new THREE.Color('#012819'), high = new THREE.Color('#329965')
  const tipColor = new THREE.Color('#69ab79')
  const color = new THREE.Color(), lit = new THREE.Color()
  const center = new THREE.Vector3(), end = new THREE.Vector3(), width = new THREE.Vector3()
  const trunk = new THREE.Vector3(), lateral = new THREE.Vector3(), outward = new THREE.Vector3()
  const tiers = 15
  for (let tier = 0; tier < tiers; tier++) {
    const height = tier / tiers
    const y = BASE + height * (TIP - BASE)
    const count = Math.round(18 - height * 11)
    const offset = rand() * TAU
    for (let b = 0; b < count; b++) {
      const a = offset + (b + (rand() - 0.5) * 0.23) / count * TAU
      outward.set(Math.sin(a), 0, Math.cos(a))
      lateral.set(Math.cos(a), 0, -Math.sin(a))
      const length = radiusAt(y) * (0.88 + 0.16 * rand())
      const stepCount = Math.round(8 + 4 * (1 - height))
      const droop = 0.072 + (0.22 + 0.045 * rand()) * length
      const boughLight = 0.24 * rand() + 0.18 * (0.5 - 0.5 * Math.sin(a)) + height * 0.06
      const scatter = cloudPoint(rand)
      // The shaded heart of each bough breaks up the light between overlapping
      // tiers. Its sawtooth edge sits just beneath the fine individual needles.
      const spine = (t: number, wing: number, narrow: boolean) => {
        const fan = ((1-t)**0.60 * (0.075+0.215*length) + 0.016) * (narrow ? 0.68 : 1)
        const point = outward.clone().multiplyScalar(length*t + (wing ? fan*0.49 : 0))
          .addScaledVector(lateral, wing*fan)
        point.y = y + 0.10 - droop * Math.sin(t * 1.82) + 0.10*t**5 - Math.abs(wing)*0.043
        return point
      }
      const shade = new THREE.Color('#063e2c').multiplyScalar(0.67 + 0.68 * boughLight)
      const glossy = new THREE.Color('#186548').multiplyScalar(0.68 + 0.8 * boughLight)
      for (let k=0;k<10;k++) for (const side of [-1,1]) {
        const t0=0.06+k*0.092, t1=t0+0.092
        const inner0=spine(t0,0,false), inner1=spine(t1,0,false)
        const edge0=spine(t0,side,k%2===0), edge1=spine(t1,side,k%2!==0)
        for (const [point,tone] of [[inner0,glossy],[edge0,shade],[inner1,glossy],[edge0,shade],[edge1,shade],[inner1,glossy]] as const) {
          vertices.push(point.x,point.y,point.z); colors.push(tone.r,tone.g,tone.b)
          targets.push(scatter.x,scatter.y,scatter.z)
        }
      }
      for (let k = 0; k < stepCount; k++) {
        const t = 0.15 + 0.85 * k / (stepCount - 1)
        trunk.copy(outward).multiplyScalar(length * t)
        trunk.y = y + 0.13 - droop * Math.sin(t * 1.82) + 0.10 * t ** 5
        for (const side of [-1, 1]) {
          const spread = Math.pow(1 - t, 0.58) * (0.085 + 0.25 * length) + 0.028
          const twigLight = boughLight + 0.16 * rand()
          const needles = 11 + Math.round(8 * (1 - t))
          for (let n = 0; n < needles; n++) {
            const q = n / needles
            const leafSide = n % 2 === 0 ? -1 : 1
            center.copy(trunk)
              .addScaledVector(lateral, side * spread * q)
              .addScaledVector(outward, spread * q * 0.71)
            center.y += q * (0.09 + 0.075 * length) - 0.065 * Math.sin(q * Math.PI)
            const blade = (0.035 + 0.060 * rand()) * (0.73 + length * 0.20)
            end.copy(center)
              .addScaledVector(outward, blade * (0.63 + 0.72 * leafSide))
              .addScaledVector(lateral, side * blade * (0.71 - 0.27 * leafSide))
            end.y += blade * (0.4 + rand() * 0.85)
            width.copy(lateral).multiplyScalar(0.005 + rand() * 0.007)
            width.y = 0.002
            color.copy(low).lerp(high, Math.max(0.02, (twigLight + 0.20 * t + 0.14 * q + rand() * 0.20) ** 1.9))
            lit.copy(color).lerp(tipColor, rand() * 0.22 + 0.035)
            vertices.push(center.x - width.x, center.y - width.y, center.z - width.z, center.x + width.x, center.y + width.y, center.z + width.z, end.x, end.y, end.z)
            colors.push(color.r * 0.53, color.g * 0.56, color.b * 0.57, color.r, color.g, color.b, lit.r, lit.g, lit.b)
            const dx = scatter.x + (rand() - 0.5) * 1.9 + 0.7 * q * Math.cos(a)
            const dy = scatter.y + (rand() - 0.5) * 1.35
            const dz = scatter.z + (rand() - 0.5) * 1.5
            if (rand() < 0.11) targets.push(dx - 0.008, dy, dz, dx + 0.010, dy + 0.009, dz, dx + 0.004, dy + 0.018, dz)
            else targets.push(dx,dy,dz, dx,dy,dz, dx,dy,dz)
          }
        }
      }
    }
  }
  return geometry(vertices, colors, targets)
}

export function wirePoint(t: number) {
  const a = t * TAU * 4.12 - 0.72
  const y = BASE + 0.045 + t * (TIP - BASE - 0.08) - 0.068 * Math.sin(a * 2.8)
  const r = radiusAt(y) * (1.018 + 0.028 * Math.sin(a * 2.1)) + 0.048
  return new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r)
}

export function createWire() {
  const rand = seeded(105)
  const v: number[] = [], c: number[] = [], s: number[] = []
  const brass = new THREE.Color('#cba351')
  const count = 600
  for (let i = 0; i <= count; i++) {
    const p = wirePoint(i / count)
    const target = cloudPoint(rand)
    v.push(p.x, p.y, p.z)
    c.push(brass.r, brass.g, brass.b)
    s.push(target.x, target.y, target.z)
  }
  return geometry(v, c, s)
}

export type Jewel = {position: THREE.Vector3; target: THREE.Vector3; radius: number; color: THREE.Color}
export function createJewels() {
  const rand = seeded(2712)
  const colors = ['#eac17c', '#b84930', '#316b53', '#d79c50', '#9c3030', '#d0bb8b', '#487b66']
  return Array.from({length: 58}, (_, i): Jewel => {
    const t = 0.035 + (i / 58) ** 1.12 * 0.88
    const y = BASE + t * (TIP - BASE) + 0.065 * (rand() - 0.5)
    const a = i * 2.39996 + rand() * 0.4
    const r = radiusAt(y) * (0.96 + 0.055 * rand()) + 0.02
    return {position: new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a)), target: cloudPoint(rand), radius: (0.045 + 0.073 * rand()) * (1 - t * 0.35), color: new THREE.Color(colors[i % colors.length])}
  })
}

export function createLights(ambient: boolean) {
  const rand = seeded(ambient ? 502 : 817)
  const v: number[] = [], c: number[] = [], target: number[] = [], sizes: number[] = [], phase: number[] = [], ray: number[] = []
  const colors = ['#ffc571', '#ffdca2', '#ffeaaf', '#ffe3b2', '#f2a955']
  const count = ambient ? 165 : 1980
  for (let i = 0; i < count; i++) {
    let p: THREE.Vector3, size: number, glint = 0
    if (ambient) {
      const a = rand() * TAU
      const r = 2.15 + rand() * 3.0
      p = new THREE.Vector3(r * Math.sin(a), (rand() - 0.50) * 7.0, r * Math.cos(a) - 1.5)
      size = 0.018 + Math.pow(rand(), 4) * 0.075
      glint = i % 11 === 0 ? 0.62 : 0
    } else if (i < 228) {
      p = wirePoint((i + 0.35) / 228)
      size = (i % 4 === 0 ? 0.103 : 0.053) * (0.78 + rand() * 0.6)
      glint = i % 13 === 0 ? 1 : 0
    } else {
      const t = rand() ** 1.55
      const y = BASE - 0.11 + t * (TIP - BASE + 0.10)
      const r = radiusAt(y) * (0.57 + 0.49 * rand())
      const a = rand() * TAU
      p = new THREE.Vector3(r * Math.sin(a), y, r * Math.cos(a))
      size = 0.018 + rand() ** 4 * 0.084
      glint = i % 69 === 0 ? 0.73 : 0
    }
    const dest = ambient ? p : cloudPoint(rand)
    const color = new THREE.Color(colors[i % colors.length])
    const energy = ambient ? 0.5 + rand() * 0.52 : (i < 228 ? 1.7 : 0.71 + 0.71 * rand())
    v.push(p.x, p.y, p.z)
    c.push(color.r * energy, color.g * energy, color.b * energy)
    target.push(dest.x, dest.y, dest.z)
    sizes.push(size); phase.push(rand() * TAU); ray.push(glint)
  }
  const g = new THREE.BufferGeometry()
  for (const [name, arr, n] of [['position', v, 3], ['color', c, 3], ['endPoint', target, 3], ['diameter', sizes, 1], ['phase', phase, 1], ['rays', ray, 1]] as const) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(arr, n))
  }
  return g
}

export function starGeometry() {
  const v: number[] = [], c: number[] = []
  const shape = Array.from({length: 10}, (_, i) => {
    const a = Math.PI / 2 + i / 10 * TAU
    const r = i % 2 === 0 ? 0.305 : 0.133
    return [Math.cos(a) * r, Math.sin(a) * r, 0]
  })
  for (const side of [1, -1]) {
    for (let i = 0; i < 10; i++) {
      const next = (i + 1) % 10
      const tone = new THREE.Color((i + (side < 0 ? 1 : 0)) % 2 === 0 ? '#fff0ad' : '#d79538')
      const energy = i % 2 === 0 ? 1.85 : 1.12
      v.push(0, 0, side * 0.094, ...shape[side === 1 ? i : next], ...shape[side === 1 ? next : i])
      for (let k = 0; k < 3; k++) c.push(tone.r * energy, tone.g * energy, tone.b * energy)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 3))
  g.computeVertexNormals()
  return g
}
