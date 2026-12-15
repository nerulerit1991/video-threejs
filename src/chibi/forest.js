// The deeper forest of the "Filipino night" backdrop, all procedural:
// - a winding river (sapa) behind the barrio, with muddy wet banks, moonlit
//   ripples and stepping stones where the character can cross;
// - a waterfall (talon) dropping off a mossy rock cliff into a pool;
// - mossy boulders on the banks and the forest floor, pebbles by the path;
// - ferns (pako) and tree ferns, tall balete giants with buttress roots,
//   aerial roots and hanging lianas, and a few mushrooms.
//
// Everything sits in the same repeating tile as the palms (tile coordinates:
// x in [0, period), z negative = into the scene). Plants and rocks go into the
// caller's merge lists; water and the falls are their own animated meshes.
import * as THREE from 'three'
import { fbm, normalMap, toTexture } from './ground.js'
import { prep, tube, arcPoints, along, palmFrond, foliageCards, lumpy, branch, barkCol, Builder, glowTexture } from './scenery.js'

const TAU = Math.PI * 2
const UP = new THREE.Vector3(0, 1, 0)
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const C = (hex) => new THREE.Color(hex)

// ---------- the river's course (shared with the grass shader) ----------
export const RIVER = { base: -20.5, width: 3, fallsX: 33, stonesX: 6 }

// Centre line z of the river at tile x (periodic in `period`).
export function riverZ(x, period) {
  return RIVER.base + 1.6 * Math.sin((TAU * x) / period) + 0.7 * Math.sin((2 * TAU * x) / period + 1)
}
// Half width at tile x: breathes a little and opens into a pool under the falls.
export function riverHalf(x, period) {
  return (RIVER.width / 2) * (1 + 0.12 * Math.sin((3 * TAU * x) / period + 2)) + 1.1 * Math.exp(-(((x - RIVER.fallsX) / 2.6) ** 2))
}
// The same, in GLSL: keepExtra(worldXZ, travel) = 0 in the water, 1 on land,
// for the grass tufts (wrapped in world space around the character).
export function riverKeepGLSL(period) {
  const P = period.toFixed(1)
  return `
float keepExtra(vec2 w, vec2 tr) {
  float x = mod(w.x + ${(period / 2).toFixed(1)} + tr.x, ${P});
  float z = w.y + tr.y;
  float zr = ${RIVER.base.toFixed(2)} + 1.6 * sin(6.2831853 * x / ${P}) + 0.7 * sin(12.5663706 * x / ${P} + 1.0);
  float d = (x - ${RIVER.fallsX.toFixed(1)}) / 2.6;
  float hw = ${(RIVER.width / 2).toFixed(2)} * (1.0 + 0.12 * sin(18.8495559 * x / ${P} + 2.0)) + 1.1 * exp(-d * d);
  return smoothstep(hw + 0.1, hw + 0.55, abs(z - zr));
}`
}

// ---------- textures ----------
function canvas(w, h) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}

// Grey stone with lichen speckles and cracks, plus its normal map.
export function rockTextures() {
  const S = 256
  const n = fbm(S, 8, 4, 61)
  const f = fbm(S, 32, 2, 67)
  const c = canvas(S, S)
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const hgt = new Float32Array(S * S)
  for (let i = 0; i < S * S; i++) {
    const crack = Math.max(0, 1 - Math.abs(n[i] - 0.5) * 28) // thin dark seams where the noise crosses 0.5
    const v = (0.6 + n[i] * 0.5 + (f[i] - 0.5) * 0.35) * (1 - crack * 0.45)
    hgt[i] = v
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = Math.min(255, v * 200)
    img.data[i * 4 + 3] = 255
  }
  g.putImageData(img, 0, 0)
  // pale lichen spots
  let s = 5
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 220; i++) {
    g.fillStyle = `rgba(${200 + r() * 40},${205 + r() * 40},${170 + r() * 30},${0.15 + r() * 0.25})`
    g.beginPath()
    g.arc(r() * S, r() * S, 1 + r() * 4, 0, TAU)
    g.fill()
  }
  return { map: toTexture(c), normal: toTexture(normalMap(hgt, S, S, 5), { srgb: false }) }
}

// Ripples for the water: stretched along the flow (x), as a normal map.
function waterNormal() {
  const S = 256
  const a = fbm(S, 8, 4, 91)
  const b = fbm(S, 32, 2, 97)
  const h = new Float32Array(S * S)
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x
    h[i] = a[i] * 0.7 + b[((y * 3) % S) * S + x] * 0.3 // finer across the flow
  }
  return toTexture(normalMap(h, S, S, 3), { srgb: false })
}

// Wet bank: dark mud with pebbles, alpha fading raggedly into the grass at both sides (v across).
function bankTexture() {
  const W = 512
  const H = 128
  const n = fbm(W, 8, 3, 13)
  const c = canvas(W, H)
  const g = c.getContext('2d')
  const img = g.createImageData(W, H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / H
    const k = n[(Math.floor(v * W) % W) * W + x]
    const edge = 0.5 - Math.abs(v - 0.5)
    const alpha = Math.min(1, Math.max(0, (edge + (k - 0.5) * 0.18 - 0.03) / 0.14))
    const wet = 1 - Math.min(1, edge * 3) * 0.0 // darker toward the water is done by the water itself
    const l = (0.75 + k * 0.5) * wet
    const i = (y * W + x) * 4
    img.data[i] = 70 * l
    img.data[i + 1] = 58 * l
    img.data[i + 2] = 44 * l
    img.data[i + 3] = alpha * 255
  }
  g.putImageData(img, 0, 0)
  let s = 17
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 500; i++) {
    const x = r() * W
    const y = H * (0.15 + r() * 0.7)
    const rad = 1 + r() * 4
    const v = 80 + r() * 70
    for (const ox of [-W, 0, W]) {
      g.fillStyle = `rgb(${v},${v * 0.97},${v * 0.92})`
      g.beginPath()
      g.ellipse(x + ox, y, rad, rad * 0.7, r() * 3, 0, TAU)
      g.fill()
    }
  }
  const t = toTexture(c)
  t.wrapT = THREE.ClampToEdgeWrapping
  return t
}

// Falling water: long vertical streaks of white on transparent, tiling in both directions.
function fallsTexture(seed) {
  const W = 128
  const H = 512
  const c = canvas(W, H)
  const g = c.getContext('2d')
  let s = seed
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 140; i++) {
    const x = r() * W
    const y = r() * H
    const len = 60 + r() * 220
    const w = 1 + r() * 4
    const a = 0.25 + r() * 0.6
    for (const oy of [-H, 0, H]) {
      const grad = g.createLinearGradient(0, y + oy, 0, y + oy + len)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(0.3, `rgba(255,255,255,${a})`)
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = grad
      for (const ox of [-W, 0, W]) g.fillRect(x + ox - w / 2, y + oy, w, len)
    }
  }
  const t = toTexture(c)
  return t
}

// ---------- rocks ----------
// A boulder: an icosphere pushed into lumps, cut by a few flat planes (fractured
// faces), sunk into the ground. Moss on the tops, darker and wet near water.
export function boulder(x, z, size, r, out, { y = 0, flat = 0.75, moss = 0.6, wet = 0, detail = 3, sink = 0.3 } = {}) {
  const geo = new THREE.IcosahedronGeometry(1, detail)
  const pos = geo.attributes.position
  const seeds = Array.from({ length: 5 }, () => [r() * 6, r() * 6, r() * 6, 1.2 + r() * 2])
  const cuts = Array.from({ length: 3 }, () => [V(r() - 0.5, r() * 0.8 - 0.2, r() - 0.5).normalize(), 0.55 + r() * 0.3])
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const u = v.clone().normalize()
    let n = 0
    for (const [a, b, c, f] of seeds) n += Math.sin(u.x * f * 3 + a) * Math.sin(u.y * f * 3 + b) * Math.sin(u.z * f * 3 + c)
    v.multiplyScalar(1 + (n / seeds.length) * 0.5)
    for (const [cn, d] of cuts) {
      const k = v.dot(cn)
      if (k > d) v.addScaledVector(cn, d - k)
    }
    if (v.y < -0.5) v.y = -0.5 // flat underside
    pos.setXYZ(i, v.x, v.y, v.z)
  }
  const sx = size * (0.9 + r() * 0.5)
  const sy = size * flat * (0.75 + r() * 0.4)
  const sz = size * (0.8 + r() * 0.4)
  geo.scale(sx, sy, sz)
  geo.rotateY(r() * TAU)
  geo.translate(x, y + sy * (0.5 - sink), z)
  geo.computeVertexNormals()
  // colour: grey with a warm or cool cast, moss on the up-facing faces
  const nrm = geo.attributes.normal
  const cols = new Float32Array(pos.count * 3)
  const stone = C(['#7d7a72', '#6f7276', '#857b6c', '#6a6a62'][Math.floor(r() * 4)])
  const mossC = C(r() > 0.5 ? '#4f6e2e' : '#5d7a34')
  const dark = C('#2e2c28')
  const c = new THREE.Color()
  for (let i = 0; i < pos.count; i++) {
    const ny = nrm.getY(i)
    const py = pos.getY(i) - y
    c.copy(stone).multiplyScalar(0.85 + 0.3 * Math.sin(pos.getX(i) * 3.1 + pos.getZ(i) * 2.3))
    const m = Math.min(1, Math.max(0, (ny - 0.35) / 0.35)) * moss * (0.7 + 0.3 * Math.sin(pos.getX(i) * 5 + pos.getZ(i) * 4))
    c.lerp(mossC, m)
    c.lerp(dark, Math.min(1, Math.max(0, 1 - py / (sy * 0.5))) * (0.35 + wet * 0.35)) // ground contact and wet foot
    cols.set([c.r, c.g, c.b], i * 3)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  out.rock.push(prep(geo))
  return Math.max(sx, sz) * 0.8
}

// ---------- plants ----------
// A fern (pako): a rosette of arching fronds straight off the ground.
export function fern(x, z, s, r, out, b) {
  const base = V(x, 0.04, z)
  const n = 7 + Math.floor(r() * 5)
  for (let k = 0; k < n; k++) {
    const az = k * 2.39996 + r() * 0.4
    const age = (k / n) * 0.8 + r() * 0.2
    const dir = V(Math.cos(az), 0, Math.sin(az))
    palmFrond(base, dir, 1.15 - age * 0.6, (0.9 + r() * 0.5) * s, 1.3 + age * 1.0, age * 0.4, 16, r, b, out)
  }
}

// Tree fern: a slim scaly trunk with a crown of long fronds.
export function treeFern(x, z, r, out, b, s = 1) {
  const h = (2.2 + r() * 1.6) * s
  const lean = V((r() - 0.5) * 0.5, 0, (r() - 0.5) * 0.5)
  const top = V(x + lean.x, h, z + lean.z)
  out.bark.push(prep(tube([V(x, 0, z), V(x + lean.x * 0.4, h * 0.5, z + lean.z * 0.4), top], 12, 8,
    (t, i) => (0.13 - 0.03 * t) * s * (1 + 0.6 * Math.exp(-t * 12)) * (i % 2 ? 1 : 1.08),
    (t, j, i) => C('#3e3326').multiplyScalar(0.8 + 0.3 * (((i * 7 + j * 3) % 5) / 5)))))
  // the curled fiddleheads at the top
  const knob = new THREE.SphereGeometry(0.16 * s, 8, 6)
  knob.translate(top.x, top.y + 0.05, top.z)
  out.solid.push(prep(knob, '#4a5a2a'))
  const n = 11 + Math.floor(r() * 4)
  for (let k = 0; k < n; k++) {
    const az = k * 2.39996 + r() * 0.3
    const age = (k / n) * 0.9 + r() * 0.1
    palmFrond(top, V(Math.cos(az), 0, Math.sin(az)), 0.75 - age * 0.55, (2.0 + r() * 0.6) * s, 1.1 + age * 1.2, age * 0.3, 26, r, b, out)
  }
}

// Balete / rainforest giant: a tall trunk on buttress roots, aerial roots
// strangling it, a wide crown high up, and lianas hanging out of the branches.
export function forestGiant(x, z, s, r, out) {
  const H = (8 + r() * 4) * s
  const top = V(x + (r() - 0.5) * 0.6, H, z + (r() - 0.5) * 0.6)
  const trunkR = 0.42 * s
  out.bark.push(prep(tube([V(x, 0, z), V(x + (top.x - x) * 0.3, H * 0.4, z + (top.z - z) * 0.3), V(x + (top.x - x) * 0.7, H * 0.75, z + (top.z - z) * 0.7), top], 18, 14,
    (t) => trunkR * (1 - 0.35 * t) * (1 + 1.1 * Math.exp(-t * 10)), barkCol)))
  // buttress roots: flattened fins running down and out to the ground
  const fins = 4 + Math.floor(r() * 3)
  for (let k = 0; k < fins; k++) {
    const a = (k / fins) * TAU + r() * 0.5
    const d = V(Math.cos(a), 0, Math.sin(a))
    const reach = (1.2 + r() * 0.9) * s
    const pts = [V(x, 2.2 * s, z).addScaledVector(d, trunkR * 0.6), V(x, 0.9 * s, z).addScaledVector(d, trunkR + reach * 0.35), V(x, 0.05, z).addScaledVector(d, trunkR + reach)]
    const g = tube(pts, 8, 6, (t) => 0.2 * s * (1 - 0.6 * t), barkCol)
    out.bark.push(prep(g))
  }
  // aerial roots wrapping down the trunk (the balete's strangling net)
  const roots = 6 + Math.floor(r() * 6)
  for (let k = 0; k < roots; k++) {
    const a0 = r() * TAU
    const turn = (r() - 0.5) * 2.5
    const y0 = H * (0.55 + r() * 0.35)
    const pts = []
    for (let i = 0; i <= 8; i++) {
      const t = i / 8
      const yy = y0 * (1 - t)
      const rr = trunkR * (1 - 0.35 * (yy / H)) * (1 + 1.1 * Math.exp(-(yy / H) * 10)) + 0.04 * s + (t > 0.85 ? (t - 0.85) * 3 * s : 0)
      const a = a0 + turn * t
      pts.push(V(x + Math.cos(a) * rr, yy, z + Math.sin(a) * rr))
    }
    out.bark.push(prep(tube(pts, 16, 5, () => (0.035 + r() * 0.0) * s, barkCol)))
  }
  // crown
  const tips = []
  const limbs = 4 + Math.floor(r() * 2)
  for (let k = 0; k < limbs; k++) {
    const az = (k / limbs) * TAU + r() * 0.5
    const tilt = 0.7 + r() * 0.4
    branch(top, V(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az)), (1.8 + r() * 0.6) * s, 0.24 * s, 2, r, out, tips)
  }
  const center = tips.reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(tips.length)
  const R = Math.max(...tips.map((p) => p.distanceTo(center))) + 0.8 * s
  const col = C(r() > 0.5 ? '#2f5a2c' : '#35602e')
  const core = new THREE.IcosahedronGeometry(R * 0.6, 2)
  lumpy(core, R * 0.6, r, col.clone().multiplyScalar(0.5))
  core.scale(1, 0.55, 1)
  core.translate(center.x, center.y - 0.2 * s, center.z)
  out.canopy.push(prep(core))
  const b = new Builder()
  for (const p of tips) foliageCards(b, p, 0.6 * s, 7, 2.0 * s, center, R, col, r)
  for (let i = 0; i < 16; i++) {
    const d = V(r() - 0.5, r() * 0.7 - 0.2, r() - 0.5).normalize()
    const p = center.clone().addScaledVector(d, R * 0.85)
    p.y = center.y + (p.y - center.y) * 0.6
    foliageCards(b, p, 0.4 * s, 3, 1.9 * s, center, R, col, r)
  }
  out.foliage.push(prep(b.geometry()))
  // lianas: sagging vines from the branch tips, some reaching the ground
  for (let k = 0; k < 5 + Math.floor(r() * 4); k++) {
    const start = tips[Math.floor(r() * tips.length)].clone()
    const drop = start.y * (0.45 + r() * 0.55)
    const sway = V(r() - 0.5, 0, r() - 0.5).multiplyScalar(1.5)
    const pts = []
    for (let i = 0; i <= 6; i++) {
      const t = i / 6
      pts.push(start.clone().addScaledVector(sway, Math.sin(t * Math.PI) * 0.6 + t * 0.3).setY(start.y - drop * t))
    }
    out.vine.push(prep(tube(pts, 12, 4, () => 0.025 * s, (t) => C('#3c4226').multiplyScalar(0.8 + 0.4 * t))))
  }
  return { trunkR, H }
}

// A little group of mushrooms by a root or a rock.
export function mushrooms(x, z, r, out) {
  const red = r() < 0.35
  for (let k = 0, n = 3 + Math.floor(r() * 4); k < n; k++) {
    const mx = x + (r() - 0.5) * 0.5
    const mz = z + (r() - 0.5) * 0.5
    const h = 0.06 + r() * 0.1
    const stem = new THREE.CylinderGeometry(0.014, 0.02, h, 6)
    stem.translate(mx, h / 2, mz)
    out.solid.push(prep(stem, '#d8d0bc'))
    const capR = 0.04 + r() * 0.05
    const cap = new THREE.SphereGeometry(capR, 10, 6, 0, TAU, 0, Math.PI / 2)
    cap.scale(1, 0.6, 1)
    cap.translate(mx, h, mz)
    out.solid.push(prep(cap, red ? '#b8362a' : ['#c9a878', '#a8865a', '#e0d6c0'][Math.floor(r() * 3)]))
  }
}

// ---------- water ----------
// The river and the falls as meshes in tile coordinates, with their materials.
export function createWater(period, D) {
  const group = new THREE.Group()
  group.name = 'river'
  const N = 120
  const ACROSS = 6

  // ribbon along the river's course, `extra` wider than the water on each side
  function ribbon(extra, y, cols) {
    const pos = []
    const uv = []
    const col = []
    const idx = []
    const across = [] // |offset from the centre line| per vertex, for recolouring
    for (let i = 0; i <= N; i++) {
      const x = (i / N) * period
      const zc = riverZ(x, period)
      const dz = (riverZ(x + 0.01, period) - riverZ(x - 0.01, period)) / 0.02
      const nl = Math.hypot(1, dz)
      const nx = -dz / nl
      const nz = 1 / nl
      const hw = riverHalf(x, period) + extra
      for (let j = 0; j <= ACROSS; j++) {
        const o = (j / ACROSS) * 2 - 1
        pos.push(x + nx * o * hw, y, zc + nz * o * hw)
        uv.push(x / 4, j / ACROSS)
        const c = cols ? cols(Math.abs(o)) : C('#ffffff')
        col.push(c.r, c.g, c.b)
        across.push(Math.abs(o))
      }
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < ACROSS; j++) {
      const a = i * (ACROSS + 1) + j
      const b = a + ACROSS + 1
      idx.push(a, a + 1, b, b, a + 1, b + 1)
    }
    const g = D(new THREE.BufferGeometry())
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
    g.setIndex(idx)
    g.computeVertexNormals()
    g.userData.across = across
    return g
  }

  // muddy wet banks
  const bankTex = D(bankTexture())
  bankTex.repeat.set(0.5, 1)
  const bank = new THREE.Mesh(ribbon(0.9, 0.012), D(new THREE.MeshStandardMaterial({
    map: bankTex, transparent: true, depthWrite: false, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -3,
  })))
  bank.receiveShadow = true
  group.add(bank)

  // the water: deep and dark in the middle, paler shallows at the edges, glinting ripples
  const ripple = D(waterNormal())
  ripple.repeat.set(1, 1)
  const waterMat = D(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.1, metalness: 0.1, normalMap: ripple, normalScale: new THREE.Vector2(0.55, 0.55),
    polygonOffset: true, polygonOffsetFactor: -4, emissive: '#03080e',
  }))
  const deep = C('#0a141d')
  const shallow = C('#34423f')
  const water = new THREE.Mesh(ribbon(0, 0.03, (o) => deep.clone().lerp(shallow, Math.pow(o, 3))), waterMat)
  // the water's colours by time of day: [deep, shallows, emissive, falls colour, falls brightness]
  const WATER_LOOK = {
    night: ['#0a141d', '#34423f', '#03080e', '#a9c0d8', 1],
    day: ['#1d4a50', '#6a8a72', '#000000', '#f2f8ff', 1.15],
    golden: ['#2a2830', '#7a6448', '#000000', '#ffe0b8', 1.1],
  }
  function recolor(dc, sc) {
    const a = water.geometry.attributes.color
    const ac = water.geometry.userData.across
    const d = C(dc)
    const sh = C(sc)
    for (let i = 0; i < a.count; i++) {
      const c = d.clone().lerp(sh, Math.pow(ac[i], 3))
      a.setXYZ(i, c.r, c.g, c.b)
    }
    a.needsUpdate = true
  }
  water.receiveShadow = true
  group.add(water)

  // the falls: a sheet curving off the cliff lip into the pool, two layers moving at different speeds
  const fx = RIVER.fallsX
  const poolZ = riverZ(fx, period) - riverHalf(fx, period) * 0.55
  const lipZ = poolZ - 1.5
  const FH = 5.4
  function sheet(widthTop, widthBot, push) {
    const g = new THREE.PlaneGeometry(1, 1, 6, 14)
    const p = g.attributes.position
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) // -0.5..0.5
      const s = 0.5 - p.getY(i) // 0 at the top, 1 at the bottom
      const w = widthTop + (widthBot - widthTop) * s
      p.setXYZ(i, fx + u * w, FH * (1 - s) + 0.05, lipZ + push + 1.3 * Math.pow(s, 0.55) - 0.15 * Math.abs(u))
    }
    g.computeVertexNormals()
    return D(g)
  }
  const fallsMats = []
  for (const [seed, op, push, speed, rep] of [[23, 0.75, 0, 1.6, 2], [29, 0.45, 0.08, 2.3, 3]]) {
    const tex = D(fallsTexture(seed))
    tex.repeat.set(1, rep)
    const m = D(new THREE.MeshBasicMaterial({ map: tex, color: '#a9c0d8', transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide }))
    m.userData = { speed, op }
    fallsMats.push(m)
    group.add(new THREE.Mesh(sheet(1.7, 2.3, push), m))
  }

  // spray and mist: soft sprites at the foot of the falls and drifting low over the river
  const mistMat = D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(200,220,240,1)')), transparent: true, depthWrite: false, opacity: 0.22 }))
  const mists = []
  for (let k = 0; k < 7; k++) {
    const sp = new THREE.Sprite(mistMat)
    sp.position.set(fx + (k - 3) * 0.45, 0.4 + (k % 3) * 0.35, poolZ + 0.2 + (k % 2) * 0.4)
    sp.scale.setScalar(1.6 + (k % 3) * 0.6)
    sp.userData.base = sp.position.clone()
    mists.push(sp)
    group.add(sp)
  }
  const lowMist = D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(170,190,220,1)')), transparent: true, depthWrite: false, opacity: 0.08 }))
  for (let x = 2; x < period; x += 5.5) {
    const sp = new THREE.Sprite(lowMist)
    sp.position.set(x, 0.5, riverZ(x, period))
    sp.scale.set(6, 1.6, 1)
    group.add(sp)
  }

  let fallsBoost = 1
  return {
    group,
    setTimeOfDay(tod) {
      const [dc, sc, em, fc, boost] = WATER_LOOK[tod] || WATER_LOOK.night
      recolor(dc, sc)
      waterMat.emissive.set(em)
      for (const m of fallsMats) m.color.set(fc)
      fallsBoost = boost
      this.setDarkness(1)
    },
    poolZ,
    lipZ,
    fallsHeight: FH,
    update(t) {
      ripple.offset.set(-t * 0.08, Math.sin(t * 0.3) * 0.02)
      bankTex.offset.x = 0
      for (const m of fallsMats) m.map.offset.y = t * m.userData.speed * 0.25
      mists.forEach((sp, k) => {
        sp.position.y = sp.userData.base.y + Math.sin(t * 0.9 + k) * 0.12
        sp.material.opacity = 0.22
      })
    },
    setDarkness(k) {
      for (const m of fallsMats) m.opacity = Math.min(1, m.userData.op * fallsBoost * (0.45 + 0.55 * k))
      mistMat.opacity = 0.22 * (0.4 + 0.6 * k)
    },
  }
}

// ---------- populate one tile ----------
// r: the tile's random stream; out: merge lists (needs rock and vine keys);
// place(minZ, maxZ, gap) -> [x, z] | null (keeps clear of what is taken);
// solids: obstacle circles. Returns nothing: everything goes into out/solids.
export function populateForest({ period, r, out, place, taken, solids }) {
  const nearRiver = (x, z, m) => Math.abs(z - riverZ(x, period)) < riverHalf(x, period) + m
  const fx = RIVER.fallsX
  const poolZ = riverZ(fx, period) - riverHalf(fx, period) * 0.55
  const lipZ = poolZ - 1.5

  // ----- the cliff the falls drop from: stacked boulders either side and behind -----
  const cliff = [
    // [dx, y, dz, size, flat]
    [-2.3, 0, -1.2, 2.2, 1.0], [2.4, 0, -1.0, 2.3, 1.0], [-2.0, 2.4, -1.6, 1.9, 0.9], [2.1, 2.5, -1.5, 1.9, 0.9],
    [-1.6, 4.3, -1.8, 1.5, 0.8], [1.7, 4.4, -1.7, 1.5, 0.8], [0, 4.9, -2.3, 1.8, 0.55], [0, 1.6, -2.4, 2.0, 1.2],
    [-4.2, 0, -1.6, 1.7, 0.9], [4.3, 0, -1.4, 1.6, 0.9], [-3.6, 1.9, -2.6, 1.6, 0.9], [3.7, 2.0, -2.5, 1.5, 0.9],
    [0, 3.4, -3.4, 2.6, 0.9], [-1.0, 6.0, -3.2, 1.4, 0.6], [1.2, 6.1, -3.1, 1.3, 0.6],
  ]
  for (const [dx, y, dz, s, flat] of cliff) boulder(fx + dx, lipZ + dz + 0.6, s, r, out, { y, flat, moss: 0.85, wet: 0.6, sink: y ? 0.1 : 0.3 })
  for (const [dx, dz, rad] of [[-2.5, -0.6, 1.9], [2.6, -0.4, 1.9], [-4.3, -1.0, 1.4], [4.4, -0.8, 1.3], [0, -1.4, 1.6]]) solids.push([fx + dx, lipZ + dz, rad])
  taken.push([fx, lipZ - 1.5, 5.5])
  taken.push([fx, poolZ + 4.5, 4.5]) // keep the view of the falls open from the path
  // a few rocks in the pool, wet and dark
  for (const [dx, dz, s] of [[-1.4, 0.9, 0.45], [1.5, 1.2, 0.38], [0.4, 2.0, 0.3], [-0.6, 2.6, 0.25]]) boulder(fx + dx, poolZ + dz, s, r, out, { flat: 0.5, moss: 0.2, wet: 1, sink: 0.35, detail: 2 })

  // ----- the river is solid, except at the stepping stones -----
  for (let x = 0; x < period; x += 0.9) {
    if (Math.abs(x - RIVER.stonesX) < 1.0) continue
    const hw = riverHalf(x, period)
    solids.push([x, riverZ(x, period), Math.max(0.2, hw - 0.7)])
  }
  // stepping stones across
  {
    const x0 = RIVER.stonesX
    const zc = riverZ(x0, period)
    const hw = riverHalf(x0, period)
    for (let z = zc - hw - 0.1; z <= zc + hw + 0.15; z += 0.62) boulder(x0 + (r() - 0.5) * 0.3, z, 0.34 + r() * 0.08, r, out, { flat: 0.42, moss: 0.25, wet: 1, sink: 0.05, detail: 2 })
    taken.push([x0, zc, 2])
  }

  // ----- rocks along both banks -----
  for (let i = 0; i < 26; i++) {
    const x = r() * period
    if (Math.abs(x - RIVER.stonesX) < 1.2 || Math.abs(x - fx) < 5) continue
    const side = r() < 0.5 ? -1 : 1
    const hw = riverHalf(x, period)
    const z = riverZ(x, period) + side * (hw + 0.05 + r() * 0.7)
    const s = 0.25 + Math.pow(r(), 2) * 0.9
    const rad = boulder(x, z, s, r, out, { flat: 0.55 + r() * 0.3, moss: 0.5, wet: 0.8, detail: s > 0.6 ? 3 : 2 })
    if (s > 0.55) solids.push([x, z, rad])
  }

  // ----- the forest giants, far back: tall trunks above the mango line -----
  for (let i = 0; i < 6; i++) {
    const p = place(-44, -25, 8.5)
    if (!p || nearRiver(p[0], p[1], 3.5)) continue
    const s = (0.9 + r() * 0.45) * 1.5
    const { trunkR } = forestGiant(p[0], p[1], s, r, out)
    solids.push([p[0], p[1], trunkR * 2])
    if (r() < 0.6) mushrooms(p[0] + 0.9, p[1] + 0.7, r, out)
  }

  // ----- tree ferns between the palms and by the water -----
  for (let i = 0; i < 9; i++) {
    const p = place(-24, -9, 2.4)
    if (!p || nearRiver(p[0], p[1], 0.6)) continue
    const b = new Builder()
    treeFern(p[0], p[1], r, out, b, 1.6)
    out.frond.push(prep(b.geometry()))
    solids.push([p[0], p[1], 0.2])
  }

  // ----- big mossy rocks in the forest and smaller ones by the path -----
  for (let i = 0; i < 10; i++) {
    const p = place(-32, -4.5, 2.2)
    if (!p || nearRiver(p[0], p[1], 0.8)) continue
    const s = 0.4 + r() * 1.0
    const rad = boulder(p[0], p[1], s, r, out, { flat: 0.6 + r() * 0.3, moss: 0.8 })
    if (s > 0.55) solids.push([p[0], p[1], rad])
    if (r() < 0.35) mushrooms(p[0] + rad, p[1] + 0.2, r, out)
  }
  for (let i = 0; i < 14; i++) {
    const x = r() * period
    const z = -(1.75 + r() * 2.6)
    boulder(x, z, 0.1 + r() * 0.22, r, out, { flat: 0.6, moss: 0.4, detail: 2, sink: 0.4 })
  }

  // ----- ferns: thick along the back of the path, by the water and under the trees -----
  const fb = new Builder()
  for (let i = 0; i < 16; i++) fern(r() * period, -(2.2 + r() * 3.2), (0.6 + r() * 0.5) * 1.4, r, out, fb)
  for (let i = 0; i < 30; i++) {
    const x = r() * period
    const z = -6 - r() * 30
    if (nearRiver(x, z, 0.3) || Math.abs(x - fx) < 4.5 && z < poolZ + 1 && z > lipZ - 5) continue
    if (taken.some(([tx, tz, tg]) => Math.hypot(tx - x, tz - z) < Math.min(1.2, tg * 0.4))) continue
    fern(x, z, (0.7 + r() * 0.7) * 1.4, r, out, fb)
  }
  // ferns hugging the banks
  for (let i = 0; i < 14; i++) {
    const x = r() * period
    if (Math.abs(x - RIVER.stonesX) < 1.2) continue
    const side = r() < 0.5 ? -1 : 1
    const z = riverZ(x, period) + side * (riverHalf(x, period) + 0.5 + r() * 0.8)
    fern(x, z, (0.6 + r() * 0.5) * 1.4, r, out, fb)
  }
  out.frond.push(prep(fb.geometry()))
}

// ---------- distant forested ridge (silhouette with a bumpy canopy line) ----------
export function canopyRidge(z, base, col, seed, D) {
  let s = seed
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  const shape = new THREE.Shape()
  shape.moveTo(-120, -2)
  const crowns = []
  for (let x = -120; x <= 120; x += 1.2 + r() * 1.8) crowns.push([x, 1.2 + r() * 1.6, 0.8 + r() * 1.2, r() < 0.12 ? 2 + r() * 2.5 : 0])
  for (let x = -120; x <= 120; x += 0.4) {
    let y = base + Math.sin(x * 0.05 + seed) * 1.5 + Math.sin(x * 0.13) * 0.8
    let top = 0
    for (const [cx, ch, cw, emergent] of crowns) {
      const d = (x - cx) / cw
      if (Math.abs(d) < 1) top = Math.max(top, ch * Math.sqrt(1 - d * d) + emergent * Math.exp(-d * d * 4))
    }
    shape.lineTo(x, y + top)
  }
  shape.lineTo(120, -2)
  const mesh = new THREE.Mesh(D(new THREE.ShapeGeometry(shape)), D(new THREE.MeshBasicMaterial({ color: col, fog: false })))
  mesh.position.set(0, 0, z)
  return mesh
}
