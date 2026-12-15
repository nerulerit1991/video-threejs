// "Filipino night" backdrop: a full moon over a barrio — coconut palms, banana
// plants, mango trees, bamboo, a bahay kubo with a warm window and a parol,
// fireflies (alitaptap) and stars. Behind the barrio the forest goes on
// (forest.js): a river with stepping stones, a waterfall off a mossy cliff,
// boulders, ferns, tree ferns and tall balete trees with hanging vines. At
// one corner a side road leaves the path toward the camera, past a house hung
// with Christmas lights and a sari-sari store (barrio.js).
// All procedural, no image files.
//
// The trees sit behind the character and scroll sideways with its walk (tiled,
// so they never run out). The moon and stars stay put in the sky.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { createNightGround, barkTextures, leafTextures } from './ground.js'
import { riverZ, riverHalf, riverKeepGLSL, populateForest, createWater, canopyRidge, rockTextures, fern, boulder } from './forest.js'
import { acaciaTree, papayaTree } from './trees2.js'
import { YARD, HOUSE2, YARD_SOLIDS } from './yard.js'
import { SIDE_ROAD, STORE, HOUSE, createBarrio, barrioBoxes, barrioKeepGLSL, barrioSolids, POLE_X, POLES } from './barrio.js'
import { abandonedJeep, JEEP } from './jeep.js'

const PERIOD = 44 // width of one tile of scenery (world units); tiles repeat sideways
// Trees and the hut are sized to the character (about 3 units tall, 3.9 with a
// salakot): a coconut palm stands several times his height.
export const TREE = 1.7
const KUBO = 1.8

export function rng(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

// Make every geometry mergeable: non-indexed, with uv and a vertex color.
export function prep(g, color = '#ffffff') {
  let geo = g.index ? g.toNonIndexed() : g
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2))
  if (!geo.attributes.normal) geo.computeVertexNormals()
  if (!geo.attributes.color) {
    const c = new THREE.Color(color)
    const arr = new Float32Array(geo.attributes.position.count * 3)
    for (let i = 0; i < arr.length; i += 3) arr.set([c.r, c.g, c.b], i)
    geo.setAttribute('color', new THREE.Float32BufferAttribute(arr, 3))
  }
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) geo.deleteAttribute(k)
  return geo
}

// ---------- textures ----------
function canvasTex(w, h, draw, { srgb = true } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

// One leaf: pointed oval along +x from the origin, shaded darker on one half.
function drawLeaf(g, x, y, ang, len, wid, v, midrib = true) {
  g.save()
  g.translate(x, y)
  g.rotate(ang)
  g.fillStyle = `rgb(${v * 0.92},${v},${v * 0.82})`
  g.beginPath()
  g.moveTo(0, 0)
  g.bezierCurveTo(len * 0.25, -wid, len * 0.7, -wid * 0.8, len, 0)
  g.bezierCurveTo(len * 0.7, wid * 0.8, len * 0.25, wid, 0, 0)
  g.fill()
  // the far half of the blade a little darker, so leaves read as folded
  g.fillStyle = 'rgba(0,0,0,0.18)'
  g.beginPath()
  g.moveTo(0, 0)
  g.bezierCurveTo(len * 0.25, wid, len * 0.7, wid * 0.8, len, 0)
  g.closePath()
  g.fill()
  if (midrib) {
    g.strokeStyle = `rgba(255,255,220,0.35)`
    g.lineWidth = Math.max(1, wid * 0.12)
    g.beginPath()
    g.moveTo(0, 0)
    g.lineTo(len * 0.92, 0)
    g.stroke()
  }
  g.restore()
}

// Broadleaf (mango) foliage card: twigs crowded with lance-shaped leaves on a
// transparent background. Greyscale-ish; vertex colours tint it per tree.
export function foliageCardTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    const r = rng(31)
    const twigs = 22
    for (let i = 0; i < twigs; i++) {
      // twigs start near the middle and spread outward, so the card's edge is ragged
      const a = r() * Math.PI * 2
      const sx = w / 2 + Math.cos(a) * r() * 60
      const sy = h / 2 + Math.sin(a) * r() * 60
      const len = 120 + r() * 110
      const ex = sx + Math.cos(a) * len
      const ey = sy + Math.sin(a) * len
      g.strokeStyle = 'rgb(70,60,48)'
      g.lineWidth = 2.5
      g.beginPath()
      g.moveTo(sx, sy)
      g.lineTo(ex, ey)
      g.stroke()
      for (let k = 0.15; k <= 1; k += 0.09) {
        const px = sx + (ex - sx) * k
        const py = sy + (ey - sy) * k
        for (const s of [-1, 1]) {
          const la = a + s * (0.6 + r() * 0.5)
          drawLeaf(g, px, py, la, 46 + r() * 34, 9 + r() * 6, 130 + r() * 125)
        }
      }
      // a rosette of leaves at the twig tip, as mango shoots grow
      for (let k = 0; k < 5; k++) drawLeaf(g, ex, ey, a + (k - 2) * 0.45 + (r() - 0.5) * 0.3, 50 + r() * 30, 10 + r() * 5, 150 + r() * 105)
    }
  })
}

// Bamboo leaf spray: thin twigs hanging from the top edge, each with a fan of
// narrow pointed leaves. The card is hung from its top edge.
function bambooSprayTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    const r = rng(77)
    for (let i = 0; i < 6; i++) {
      const sx = w / 2 + (r() - 0.5) * 40
      const ex = w * (0.15 + r() * 0.7)
      const ey = h * (0.35 + r() * 0.5)
      g.strokeStyle = 'rgb(120,120,70)'
      g.lineWidth = 2
      g.beginPath()
      g.moveTo(sx, 0)
      g.quadraticCurveTo(sx, ey * 0.4, ex, ey)
      g.stroke()
      const n = 4 + Math.floor(r() * 3)
      for (let k = 0; k < n; k++) {
        const t = 0.35 + (k / n) * 0.65
        const px = sx + (ex - sx) * t * t
        const py = ey * t
        const down = Math.PI / 2 + (r() - 0.5) * 1.3
        drawLeaf(g, px, py, down, 80 + r() * 50, 6 + r() * 3, 140 + r() * 115, false)
      }
    }
  })
}

// Banana leaf: veins slanting from the midrib to the edge and wind tears along
// them. The blade outline comes from the geometry, so the texture fills it all.
// Canvas top is the leaf tip (v = 1).
function bananaTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, w, 0)
    grad.addColorStop(0, '#c8c8b8')
    grad.addColorStop(0.08, '#f2f2ea')
    grad.addColorStop(0.46, '#ffffff')
    grad.addColorStop(0.54, '#ffffff')
    grad.addColorStop(0.92, '#f2f2ea')
    grad.addColorStop(1, '#bdb8a0') // a slightly dry edge
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    // fine parallel veins
    g.strokeStyle = 'rgba(0,0,0,0.12)'
    g.lineWidth = 1
    for (let y = -40; y < h + 40; y += 5) {
      g.beginPath()
      g.moveTo(w / 2, y)
      g.lineTo(0, y - 34)
      g.moveTo(w / 2, y)
      g.lineTo(w, y - 34)
      g.stroke()
    }
    // tears follow the veins in from the edge
    g.globalCompositeOperation = 'destination-out'
    const r = rng(5)
    for (let i = 0; i < 26; i++) {
      const s = i % 2 ? 1 : -1
      const y = h * (0.06 + r() * 0.88)
      const depth = (w / 2) * (0.25 + r() * 0.72)
      const ex = s > 0 ? w : 0
      const ix = ex - s * depth
      const iy = y + 34 * (depth / (w / 2)) // back toward the midrib along the vein
      g.beginPath()
      g.moveTo(ex, y - 1.5)
      g.lineTo(ix, iy)
      g.lineTo(ex, y + 2.5)
      g.fill()
    }
    g.globalCompositeOperation = 'source-over'
    // pale midrib
    g.fillStyle = 'rgba(255,255,225,0.95)'
    g.fillRect(w / 2 - 5, 0, 10, h)
  })
}

// Woven sawali wall for the bahay kubo.
function sawaliTexture() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#8a6a42'
    g.fillRect(0, 0, w, h)
    const n = 16
    const cw = w / n
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const across = (i + j) % 2 === 0
        const grad = across ? g.createLinearGradient(0, j * cw, 0, (j + 1) * cw) : g.createLinearGradient(i * cw, 0, (i + 1) * cw, 0)
        grad.addColorStop(0, '#c9a36a')
        grad.addColorStop(0.5, '#e2c48e')
        grad.addColorStop(1, '#a07a48')
        g.fillStyle = grad
        g.fillRect(i * cw + 1, j * cw + 1, cw - 2, cw - 2)
      }
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

// Nipa thatch: layered rows of dry palm leaves.
function thatchTexture() {
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#6b5232'
    g.fillRect(0, 0, w, h)
    const r = rng(9)
    for (let row = 0; row < 8; row++) {
      const y = row * 32
      for (let i = 0; i < 160; i++) {
        const x = r() * w
        g.strokeStyle = `rgba(${170 + r() * 60},${130 + r() * 50},${70 + r() * 40},0.9)`
        g.lineWidth = 1 + r() * 2
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x + (r() - 0.5) * 6, y + 30 + r() * 6)
        g.stroke()
      }
      g.fillStyle = 'rgba(30,20,10,0.35)'
      g.fillRect(0, y + 28, w, 4)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

export function glowTexture(inner = 'rgba(255,255,255,1)') {
  return canvasTex(128, 128, (g, w) => {
    const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    grad.addColorStop(0, inner)
    grad.addColorStop(0.25, inner.replace(/[\d.]+\)$/, '0.45)'))
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, w, w)
  })
}

function moonTexture() {
  return canvasTex(512, 512, (g, w) => {
    const grad = g.createRadialGradient(w * 0.45, w * 0.42, 0, w / 2, w / 2, w / 2)
    grad.addColorStop(0, '#fffbea')
    grad.addColorStop(0.8, '#f4ecd0')
    grad.addColorStop(1, '#e8dcb8')
    g.fillStyle = grad
    g.beginPath()
    g.arc(w / 2, w / 2, w / 2 - 2, 0, Math.PI * 2)
    g.fill()
    // soft maria and craters
    const r = rng(21)
    for (let i = 0; i < 14; i++) {
      const x = w * (0.2 + r() * 0.6)
      const y = w * (0.2 + r() * 0.6)
      const rad = w * (0.03 + r() * 0.1)
      const c = g.createRadialGradient(x, y, 0, x, y, rad)
      c.addColorStop(0, 'rgba(170,160,135,0.35)')
      c.addColorStop(1, 'rgba(170,160,135,0)')
      g.fillStyle = c
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
    }
  })
}

// Late afternoon: deep blue overhead going to orange and a bright peach glow
// at the horizon, with a few clouds lit pink and gold from below.
export function goldenSkyTexture() {
  return canvasTex(1024, 1024, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#3a4f8a')
    grad.addColorStop(0.35, '#9a7aa8')
    grad.addColorStop(0.62, '#f0a070')
    grad.addColorStop(0.82, '#ffc888')
    grad.addColorStop(1, '#ffe0b0')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    const r = rng(17)
    for (let i = 0; i < 10; i++) {
      const cx = r() * w
      const cy = h * (0.25 + r() * 0.4)
      for (let k = 0; k < 8; k++) {
        const x = cx + (r() - 0.5) * 260
        const y = cy + (r() - 0.5) * 22
        const rx = 50 + r() * 70
        const c = g.createRadialGradient(x, y, 0, x, y, rx)
        c.addColorStop(0, `rgba(255,${150 + r() * 60},${120 + r() * 40},0.55)`)
        c.addColorStop(1, 'rgba(255,170,140,0)')
        g.fillStyle = c
        g.save()
        g.translate(x, y)
        g.scale(1, 0.28)
        g.translate(-x, -y)
        g.fillRect(x - rx, y - rx, rx * 2, rx * 2)
        g.restore()
      }
    }
  })
}

export function nightSkyTexture() {
  return canvasTex(1024, 1024, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#060b1e')
    grad.addColorStop(0.45, '#13224a')
    grad.addColorStop(0.75, '#2b3f72')
    grad.addColorStop(1, '#3a4f80')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    const r = rng(3)
    for (let i = 0; i < 520; i++) {
      const y = Math.pow(r(), 1.6) * h * 0.7 // more stars higher up
      const x = r() * w
      const big = r() > 0.93
      g.fillStyle = `rgba(255,255,${230 + r() * 25},${0.35 + r() * 0.6})`
      g.beginPath()
      g.arc(x, y, big ? 1.7 : 0.8, 0, Math.PI * 2)
      g.fill()
    }
  })
}

// ---------- plants and the house ----------
const TAU = Math.PI * 2
const UP = new THREE.Vector3(0, 1, 0)
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const C = (hex) => new THREE.Color(hex)
const shade = (c, k) => c.clone().multiplyScalar(k)

// Collects triangles with a uv and colour per vertex. Normals are given per
// vertex (foliage cards) or computed flat (thin leaflets).
export class Builder {
  constructor() {
    this.p = []
    this.u = []
    this.c = []
    this.n = []
  }
  vert([v, uv, col, nrm]) {
    this.p.push(v.x, v.y, v.z)
    this.u.push(uv[0], uv[1])
    this.c.push(col.r, col.g, col.b)
    if (nrm) this.n.push(nrm.x, nrm.y, nrm.z)
  }
  quad(a, b, c, d) {
    for (const v of [a, b, c, a, c, d]) this.vert(v)
  }
  geometry() {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3))
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2))
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3))
    if (this.n.length === this.p.length) g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3))
    else g.computeVertexNormals()
    return g
  }
}

// A tube along a curve with a radius and colour per ring, smooth normals.
// radiusAt(t, ring) and colorAt(t, side, ring) shape it (trunks, branches, culms).
export function tube(points, seg, rad, radiusAt, colorAt, uvScale = 0.8) {
  const curve = new THREE.CatmullRomCurve3(points)
  const frames = curve.computeFrenetFrames(seg, false)
  const len = curve.getLength()
  const pos = []
  const uv = []
  const col = []
  const idx = []
  const P = new THREE.Vector3()
  const N = new THREE.Vector3()
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    curve.getPointAt(t, P)
    const rr = radiusAt(t, i)
    for (let j = 0; j <= rad; j++) {
      const a = (j / rad) * TAU
      N.copy(frames.normals[i]).multiplyScalar(-Math.cos(a)).addScaledVector(frames.binormals[i], Math.sin(a))
      pos.push(P.x + N.x * rr, P.y + N.y * rr, P.z + N.z * rr)
      uv.push(j / rad, t * len * uvScale)
      const c = colorAt(t, j, i)
      col.push(c.r, c.g, c.b)
    }
  }
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < rad; j++) {
      const a = i * (rad + 1) + j
      const b = a + rad + 1
      idx.push(a, b, a + 1, b, b + 1, a + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

// Points of a stem that leaves `base` heading along `dir` (horizontal) at
// `elev` radians above the horizon and bends down by `bend` radians by its end.
export function arcPoints(base, dir, elev, length, bend, n, curl = 1.4) {
  const pts = [base.clone()]
  const p = base.clone()
  for (let i = 1; i <= n; i++) {
    const a = elev - bend * Math.pow((i - 0.5) / n, curl)
    p.addScaledVector(dir, (Math.cos(a) * length) / n).addScaledVector(UP, (Math.sin(a) * length) / n)
    pts.push(p.clone())
  }
  return pts
}

// Position and direction a fraction `t` of the way along a polyline.
export function along(pts, t) {
  const f = Math.min(0.9999, Math.max(0, t)) * (pts.length - 1)
  const i = Math.floor(f)
  const p = pts[i].clone().lerp(pts[i + 1], f - i)
  const tan = pts[i + 1].clone().sub(pts[i]).normalize()
  return { p, tan }
}

// A horizontal unit vector perpendicular to `tan` (falls back if tan is vertical).
function sideOf(tan, fallback) {
  const s = new THREE.Vector3().crossVectors(tan, UP)
  if (s.lengthSq() < 1e-4) s.crossVectors(fallback, UP)
  return s.normalize()
}

// ----- coconut palm -----
// A frond: a thin rachis with two rows of narrow leaflets hanging in a V.
export function palmFrond(top, dir, elev, L, bend, age, nLeaf, r, b, out, dead = false) {
  const pts = arcPoints(top, dir, elev, L, bend, 16)
  const leafCol = dead ? C('#6b5634') : C(r() > 0.5 ? '#3d7436' : '#467f3a').lerp(C('#7d8a3a'), age * 0.45)
  const tipCol = dead ? C('#4f3f26') : leafCol.clone().lerp(C('#a08a44'), 0.25 + age * 0.4)
  out.frond.push(prep(tube(pts, 12, 4, (t) => 0.035 * (1 - t * 0.8), () => (dead ? C('#5e4a2e') : C('#8a9450')))))
  for (let i = 0; i < nLeaf; i++) {
    const t = 0.06 + (0.92 * (i + 0.5)) / nLeaf
    const { p, tan } = along(pts, t)
    const side = sideOf(tan, dir)
    const up = new THREE.Vector3().crossVectors(side, tan).normalize()
    const len = (L * 0.36 * Math.pow(Math.sin(Math.PI * (0.08 + 0.86 * t)), 0.8) + 0.06) * (dead ? 0.7 : 1)
    for (const s of [-1, 1]) {
      if (r() < 0.05) continue // a few missing leaflets
      const hang = dead ? 0.9 : 0.3 + 0.25 * r()
      const D = side.clone().multiplyScalar(s * 0.78).addScaledVector(tan, 0.55).addScaledVector(up, -hang).normalize()
      const W = tan.clone().addScaledVector(D, -tan.dot(D)).normalize()
      const w0 = 0.075 * (L / 3)
      const base = shade(leafCol, 0.85 + r() * 0.3)
      const ends = []
      for (let k = 0; k <= 3; k++) {
        const f = k / 3
        const c = p.clone().addScaledVector(D, len * f).addScaledVector(UP, -len * 0.2 * f * f)
        const w = (k === 0 ? 0.35 : Math.pow(1 - f, 0.6)) * w0 * 0.5
        const col = shade(base.clone().lerp(tipCol, f * f), 0.7 + 0.3 * f) // darker by the rachis
        ends.push([c.clone().addScaledVector(W, -w), c.clone().addScaledVector(W, w), col])
      }
      for (let k = 0; k < 3; k++) {
        const [l0, r0, c0] = ends[k]
        const [l1, r1, c1] = ends[k + 1]
        b.quad([l0, [0, 0], c0], [r0, [1, 0], c0], [r1, [1, 1], c1], [l1, [0, 1], c1])
      }
    }
  }
}

function coconutPalm(x, z, h, lean, r, out, detail = 1) {
  const ang = r() * TAU
  const lx = Math.cos(ang) * lean
  const lz = Math.sin(ang) * lean
  const top = V(x + lx, h, z + lz)
  // leans out low, then the crown turns back up toward the light
  const pts = [V(x, 0, z), V(x + lx * 0.12, h * 0.3, z + lz * 0.12), V(x + lx * 0.45, h * 0.62, z + lz * 0.45), V(x + lx * 0.85, h * 0.88, z + lz * 0.85), top]
  const bark = C('#7a6c5a')
  const grey = C('#958b7a')
  const scar = C('#4e4236')
  const tint = 0.85 + r() * 0.3
  const sc = Math.min(2.3, Math.max(0.85, h / 6.5))
  out.bark.push(prep(tube(pts, Math.round(h * 9), 12,
    (t, i) => (0.21 - 0.08 * t) * sc * (1 + 0.8 * Math.exp(-t * 20)) * (i % 2 === 0 ? 1.06 : 1), // root flare + leaf-scar rings
    (t, j, i) => shade(i % 2 === 0 ? scar : bark.clone().lerp(grey, 0.5 + 0.5 * Math.sin(i * 1.7 + j)), tint * (t > 0.93 ? 0.8 : 1)),
  )))
  // the crown shaft: fibrous boots of old frond bases
  const boot = new THREE.SphereGeometry(0.3 * sc, 12, 8)
  boot.scale(1, 1.3, 1)
  boot.translate(top.x, top.y - 0.12, top.z)
  out.solid.push(prep(boot, '#4f4a32'))
  const b = new Builder()
  const n = Math.round((17 + r() * 5) * detail)
  const nLeaf = Math.round(32 * detail)
  for (let k = 0; k < n; k++) {
    const az = k * 2.39996 + r() * 0.25 // golden angle, like real phyllotaxis
    const age = (k * 0.618 + r() * 0.15) % 1 // 0 = young and upright, 1 = old and drooping
    const dir = V(Math.cos(az), 0, Math.sin(az))
    const L = (2.7 + r() * 0.8) * (0.85 + 0.2 * age) * sc
    palmFrond(top, dir, 1.0 - age * 0.95, L, 0.5 + age * 1.5 + r() * 0.3, age, nLeaf, r, b, out)
  }
  // one or two dead fronds hanging down the trunk
  for (let k = 0, m = Math.floor(r() * 2.5); k < m; k++) {
    const az = r() * TAU
    palmFrond(top.clone().setY(top.y - 0.25), V(Math.cos(az), 0, Math.sin(az)), -1.15, 2.2 * sc, 0.2, 1, Math.round(18 * detail), r, b, out, true)
  }
  out.frond.push(prep(b.geometry()))
  // coconuts in a bunch or two under the crown
  for (let bunch = 0; bunch < 1 + Math.floor(r() * 2); bunch++) {
    const a0 = r() * TAU
    for (let i = 0; i < 4 + Math.floor(r() * 5); i++) {
      const a = a0 + (r() - 0.5) * 1.4
      const d = 0.22 + r() * 0.12
      const nut = new THREE.SphereGeometry(0.13 + r() * 0.04, 12, 10)
      nut.scale(1, 1.15, 1)
      nut.translate(top.x + Math.cos(a) * d, top.y - 0.3 - r() * 0.25, top.z + Math.sin(a) * d)
      out.solid.push(prep(nut, ['#4f6a28', '#5d7a2c', '#8a7a2a', '#5a4028'][Math.floor(r() * 4)]))
    }
  }
}

// ----- banana -----
// A broad blade along an arching stem: raised midrib, edges curling down,
// a slight twist. uv runs across (u) and along (v) for the torn-leaf texture.
function bananaBlade(start, dir, elev, L, bend, col, r) {
  const n = 14
  const pts = arcPoints(start, dir, elev, L, bend, n, 1.2)
  const W = L * 0.34
  const across = [0, 0.25, 0.5, 0.75, 1]
  const twist = (r() - 0.5) * 0.5
  const pos = []
  const uv = []
  const cols = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const { p, tan } = along(pts, Math.min(t, 0.999))
    const side = sideOf(tan, dir)
    const up = new THREE.Vector3().crossVectors(side, tan).normalize()
    const hw = (W / 2) * Math.pow(Math.sin(Math.PI * Math.min(1, 0.04 + t)), 0.45) * Math.min(1, t / 0.06 + 0.15)
    for (const u of across) {
      const o = (u - 0.5) * 2
      const v = p.clone().addScaledVector(side, o * hw).addScaledVector(up, -Math.pow(Math.abs(o), 1.6) * hw * 0.35 + o * hw * twist * t)
      pos.push(v.x, v.y, v.z)
      uv.push(u, t)
      const c = shade(col, 0.85 + 0.15 * (1 - Math.abs(o)))
      cols.push(c.r, c.g, c.b)
    }
  }
  const idx = []
  const m = across.length
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < m - 1; j++) {
      const a = i * m + j
      idx.push(a, a + m, a + 1, a + 1, a + m, a + m + 1)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2))
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  g.setIndex(idx)
  g.computeVertexNormals()
  return g
}

function bananaPlant(x, z, r, out, s = 1, sucker = false) {
  const h = (1.5 + r() * 0.7) * s
  const jx = (r() - 0.5) * 0.12 * s
  const jz = (r() - 0.5) * 0.12 * s
  const top = V(x + jx * 1.5, h, z + jz * 1.5)
  const green = C('#4f7d36')
  const streak = C('#3f4a26')
  const dry = C('#5a5436')
  const off = Math.floor(r() * 7)
  // pseudostem of overlapping leaf sheaths: streaky, drier near the ground
  out.solid.push(prep(tube([V(x, 0, z), V(x + jx, h * 0.5, z + jz), top], 8, 14,
    (t) => (0.17 - 0.07 * t) * s * (1 + 0.3 * Math.exp(-t * 10)),
    (t, j) => (j + off) % 7 === 0 ? streak : t < 0.18 + ((j * 13) % 5) * 0.03 ? dry : shade(green, 0.9 + ((j * 7) % 3) * 0.08),
  )))
  const n = 6 + Math.floor(r() * 3)
  for (let k = 0; k < n; k++) {
    const az = k * 2.4 + r() * 0.4
    const dir = V(Math.cos(az), 0, Math.sin(az))
    const age = k / (n - 1)
    const dead = age > 0.86
    // petiole: a short stalk out of the crown
    const elev = dead ? -0.9 : 1.25 - age * 0.85
    const pet = arcPoints(top, dir, elev + 0.15, 0.35 * s, 0.15, 3)
    out.solid.push(prep(tube(pet, 3, 5, (t) => 0.035 * s * (1 - t * 0.4), () => (dead ? dry : C('#6f8c40')))))
    const L = (dead ? 1.3 : 1.8 + r() * 0.7) * s
    const col = dead ? C('#7a6232') : C(r() > 0.5 ? '#4a8a3c' : '#559444').lerp(C('#7a8a3a'), age * 0.35)
    out.banana.push(prep(bananaBlade(pet[pet.length - 1], dir, elev, L, dead ? 0.5 : 1.0 + age * 1.5 + r() * 0.3, col, r)))
  }
  // the newest leaf, still rolled into a spike
  const spike = new THREE.ConeGeometry(0.04 * s, 0.7 * s, 6)
  spike.translate(top.x, top.y + 0.35 * s, top.z)
  out.solid.push(prep(spike, '#7aa04a'))
  if (sucker) return
  // a fruit bunch on some plants: curved stalk, hands of bananas, purple heart
  if (r() < 0.4) {
    const az = r() * TAU
    const stalk = arcPoints(top, V(Math.cos(az), 0, Math.sin(az)), 0.6, 1.0 * s, 2.6, 8)
    out.solid.push(prep(tube(stalk, 8, 5, () => 0.03 * s, () => C('#5a6a30'))))
    for (let hnd = 0; hnd < 4; hnd++) {
      const { p } = along(stalk, 0.35 + hnd * 0.1)
      for (let f = 0; f < 8; f++) {
        const a = (f / 8) * TAU
        const fin = new THREE.CapsuleGeometry(0.028 * s, 0.13 * s, 2, 6)
        fin.rotateZ(0.5)
        fin.rotateY(-a)
        fin.translate(p.x + Math.cos(a) * 0.07 * s, p.y, p.z + Math.sin(a) * 0.07 * s)
        out.solid.push(prep(fin, '#6c8a2e'))
      }
    }
    const heart = new THREE.ConeGeometry(0.07 * s, 0.24 * s, 8)
    heart.rotateX(Math.PI)
    const end = stalk[stalk.length - 1]
    heart.translate(end.x, end.y - 0.1 * s, end.z)
    out.solid.push(prep(heart, '#5a2240'))
  }
  // young suckers around the base
  for (let k = 0, m = Math.floor(r() * 3); k < m; k++) {
    const a = r() * TAU
    bananaPlant(x + Math.cos(a) * 0.45 * s, z + Math.sin(a) * 0.45 * s, r, out, s * (0.35 + r() * 0.2), true)
  }
}

// ----- foliage cards -----
// Quads with the leafy card texture scattered around `center`. Their normals
// point away from the canopy's middle, so the crown shades like one rounded
// mass instead of flat planes; colour darkens toward the inside and bottom.
export function foliageCards(b, center, spread, count, size, canopyC, canopyR, col, r) {
  for (let i = 0; i < count; i++) {
    const c = center.clone().add(V(r() - 0.5, (r() - 0.5) * 0.8, r() - 0.5).multiplyScalar(spread * 2))
    const n = V(r() - 0.5, r() - 0.5, r() - 0.5).normalize()
    const a = new THREE.Vector3().crossVectors(n, Math.abs(n.y) < 0.9 ? UP : V(1, 0, 0)).normalize()
    const bb = new THREE.Vector3().crossVectors(n, a).normalize()
    const hs = size * (0.75 + r() * 0.5) * 0.5
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => {
      const v = c.clone().addScaledVector(a, sx * hs).addScaledVector(bb, sy * hs)
      const rel = v.clone().sub(canopyC)
      const nrm = rel.clone().normalize().addScaledVector(UP, 0.35).normalize()
      const outer = Math.min(1, rel.length() / canopyR)
      const height = Math.max(0, Math.min(1, rel.y / canopyR * 0.5 + 0.5))
      const k = (0.45 + 0.35 * outer + 0.3 * height) * (0.85 + r() * 0.2)
      return [v, [(sx + 1) / 2, (sy + 1) / 2], shade(col, k), nrm]
    })
    b.quad(...corners)
  }
}

// ----- mango tree -----
// Push a sphere's vertices in and out (leafy lumps) and vary its colour:
// darker underneath and in the hollows, lighter on top.
export function lumpy(geo, rad, r, color) {
  const pos = geo.attributes.position
  const base = new THREE.Color(color)
  const cols = new Float32Array(pos.count * 3)
  const seeds = Array.from({ length: 7 }, () => [r() * 6, r() * 6, r() * 6, 1.5 + r() * 2.5])
  const v = new THREE.Vector3()
  const key = (p) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}` // same offset at shared seams
  const cache = new Map()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i)
    const k = key(v)
    let n = cache.get(k)
    if (n === undefined) {
      const u = v.clone().normalize()
      n = 0
      for (const [a, b, c, f] of seeds) n += Math.sin(u.x * f * 3 + a) * Math.sin(u.y * f * 3 + b) * Math.sin(u.z * f * 3 + c)
      n /= seeds.length
      cache.set(k, n)
    }
    const u = v.clone().normalize()
    v.multiplyScalar(1 + n * 0.55 - Math.max(0, -u.y) * 0.25) // flatter underside
    pos.setXYZ(i, v.x, v.y, v.z)
    const l = (0.55 + 0.45 * (u.y * 0.5 + 0.5)) * (0.8 + n * 1.2)
    cols.set([base.r * l, base.g * l, base.b * l], i * 3)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3))
  geo.computeVertexNormals()
}

const BARK = C('#5a4838')
export const barkCol = (t, j, i) => shade(BARK, 0.8 + 0.2 * Math.sin(j * 2.1 + i))

export function branch(start, dir, len, r0, depth, r, out, tips) {
  const jit = V(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(len * 0.25)
  const mid = start.clone().addScaledVector(dir, len * 0.5).add(jit)
  const end = start.clone().addScaledVector(dir, len).addScaledVector(UP, len * 0.08)
  out.bark.push(prep(tube([start, mid, end], 6, 7, (t) => r0 * (1 - 0.38 * t), barkCol)))
  if (depth === 0) {
    tips.push(end)
    return
  }
  if (depth === 1) tips.push(mid)
  const n = 2 + (r() < 0.4 ? 1 : 0)
  for (let k = 0; k < n; k++) {
    const axis = new THREE.Vector3().crossVectors(dir, V(r() - 0.5, r() - 0.5, r() - 0.5)).normalize()
    const nd = dir.clone().applyAxisAngle(axis, 0.35 + r() * 0.45)
    nd.y += 0.12
    branch(end, nd.normalize(), len * (0.68 + r() * 0.1), r0 * 0.62, depth - 1, r, out, tips)
  }
}

export function mangoTree(x, z, s, r, out) {
  const trunkH = (1.4 + r() * 0.5) * s
  const top = V(x + (r() - 0.5) * 0.3, trunkH, z + (r() - 0.5) * 0.3)
  out.bark.push(prep(tube([V(x, 0, z), V(x + (top.x - x) * 0.3, trunkH * 0.5, z + (top.z - z) * 0.3), top], 10, 10,
    (t) => 0.27 * s * (1 - 0.3 * t) * (1 + 0.7 * Math.exp(-t * 14)), barkCol)))
  const tips = []
  const limbs = 3 + Math.floor(r() * 2)
  for (let k = 0; k < limbs; k++) {
    const az = (k / limbs) * TAU + r() * 0.5
    const tilt = 0.45 + r() * 0.35
    branch(top, V(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az)), (1.2 + r() * 0.4) * s, 0.17 * s, 2, r, out, tips)
  }
  const center = tips.reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(tips.length)
  const R = Math.max(...tips.map((p) => p.distanceTo(center))) + 0.6 * s
  const col = C(r() > 0.5 ? '#3a6a34' : '#2f5f30')
  // dark inner mass so the crown never looks see-through
  const core = new THREE.IcosahedronGeometry(R * 0.62, 2)
  lumpy(core, R * 0.62, r, shade(col, 0.55))
  core.scale(1, 0.72, 1)
  core.translate(center.x, center.y - 0.1 * s, center.z)
  out.canopy.push(prep(core))
  const b = new Builder()
  for (const p of tips) foliageCards(b, p, 0.45 * s, 8, 1.6 * s, center, R, col, r)
  // fill out the dome's outer shell
  for (let i = 0; i < 18; i++) {
    const d = V(r() - 0.5, r() * 0.9 - 0.25, r() - 0.5).normalize()
    const p = center.clone().addScaledVector(d, R * 0.85)
    p.y = center.y + (p.y - center.y) * 0.75
    foliageCards(b, p, 0.3 * s, 3, 1.5 * s, center, R, col, r)
  }
  out.foliage.push(prep(b.geometry()))
}

// ----- bamboo -----
function bambooClump(x, z, r, out, s = 1) {
  const b = new Builder()
  const n = 10 + Math.floor(r() * 5)
  for (let i = 0; i < n; i++) {
    const ox = x + (r() - 0.5) * 1.0 * s
    const oz = z + (r() - 0.5) * 1.0 * s
    const h = (5.5 + r() * 3.5) * s
    const rad0 = (0.05 + r() * 0.035) * s
    const az = Math.atan2(oz - z, ox - x) + (r() - 0.5) * 0.6
    const dir = V(Math.cos(az), 0, Math.sin(az))
    // near vertical culms that arch outward at the top
    const pts = arcPoints(V(ox, 0, oz), dir, 1.5 - r() * 0.15, h, 0.55 + r() * 0.6, 12, 2.2)
    const nodes = Math.round(h / (0.38 * s))
    const base = C(r() > 0.35 ? '#6f9a3a' : '#9c9a4c')
    const node = C('#46602a')
    out.bark.push(prep(tube(pts, nodes * 2, 8,
      (t, k) => rad0 * (1 - 0.55 * t) * (k % 2 === 0 ? 1.13 : 1), // swollen nodes
      (t, j, k) => (k % 2 === 0 ? node : shade(base, 0.88 + 0.12 * Math.sin(k * 0.9 + j * 0.3))),
      0.3,
    )))
    // leaf sprays hanging off the upper culm, and a fan at the tip
    const leafCol = C('#5a8a36')
    for (let k = Math.floor(nodes * 0.42); k <= nodes; k++) {
      if (r() < 0.3 && k < nodes) continue
      const { p, tan } = along(pts, k / nodes)
      const right = sideOf(tan, dir).applyAxisAngle(UP, (r() - 0.5) * 2.4)
      const outv = new THREE.Vector3().crossVectors(UP, right).normalize()
      if (r() < 0.5) outv.negate()
      const down = V(0, -0.75, 0).addScaledVector(outv, 0.65).normalize()
      const w = (0.6 + r() * 0.35) * s
      const hgt = (1.0 + r() * 0.5) * s
      const tl = p.clone().addScaledVector(right, -w / 2)
      const tr = p.clone().addScaledVector(right, w / 2)
      const nrm = outv.clone().addScaledVector(UP, 0.6).normalize()
      const lit = shade(leafCol, 0.75 + 0.35 * (k / nodes) + r() * 0.1)
      const dim = shade(lit, 0.75)
      b.quad([tl, [0, 1], lit, nrm], [tr, [1, 1], lit, nrm],
        [tr.clone().addScaledVector(down, hgt), [1, 0], dim, nrm], [tl.clone().addScaledVector(down, hgt), [0, 0], dim, nrm])
    }
  }
  out.bambooLeaf.push(prep(b.geometry()))
}

function bahayKubo(x, z, rotY, mats) {
  const g = new THREE.Group()
  g.position.set(x, 0, z)
  g.rotation.y = rotY
  const post = new THREE.CylinderGeometry(0.08, 0.09, 1.3, 8)
  for (const [px, pz] of [[-1.2, -0.9], [1.2, -0.9], [-1.2, 0.9], [1.2, 0.9]]) {
    const m = new THREE.Mesh(post, mats.wood)
    m.position.set(px, 0.65, pz)
    g.add(m)
  }
  const floor = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 2.1), mats.wood)
  floor.position.y = 1.3
  g.add(floor)
  const walls = new THREE.Mesh(new THREE.BoxGeometry(2.5, 1.45, 1.9), mats.sawali)
  walls.position.y = 2.05
  g.add(walls)
  // steep nipa roof
  const roof = new THREE.Mesh(new THREE.ConeGeometry(2.35, 1.9, 4, 1), mats.thatch)
  roof.rotation.y = Math.PI / 4
  roof.scale.set(1.15, 1, 0.92)
  roof.position.y = 3.7
  g.add(roof)
  // warm window light and the door
  const win = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 0.55), mats.window)
  win.position.set(-0.55, 2.15, 0.96)
  g.add(win)
  const door = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 1.05), mats.window)
  door.position.set(0.6, 1.88, 0.96)
  g.add(door)
  // bamboo ladder
  for (const sx of [-0.25, 0.25]) {
    const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.6, 6), mats.bamboo)
    rail.position.set(0.6 + sx, 0.75, 1.35)
    rail.rotation.x = -0.35
    g.add(rail)
  }
  for (let i = 0; i < 4; i++) {
    const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.55, 6), mats.bamboo)
    rung.rotation.z = Math.PI / 2
    rung.position.set(0.6, 0.25 + i * 0.33, 1.53 - i * 0.12)
    g.add(rung)
  }
  // parol (star lantern) hanging by the window
  const star = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2
    const rr = i % 2 ? 0.13 : 0.32
    star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr)
  }
  const parol = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.08, bevelEnabled: false }), mats.parol)
  parol.position.set(-1.45, 2.6, 1.05)
  g.add(parol)
  const glow = new THREE.Sprite(mats.parolGlow)
  glow.scale.setScalar(1.6)
  glow.position.set(-1.45, 2.6, 1.15)
  g.add(glow)
  for (const [tx, len] of [[-0.06, 0.5], [0.06, 0.42]]) {
    const tail = new THREE.Mesh(new THREE.PlaneGeometry(0.05, len), mats.parol)
    tail.position.set(-1.45 + tx, 2.6 - 0.3 - len / 2, 1.06)
    g.add(tail)
  }
  const winGlow = new THREE.Sprite(mats.windowGlow)
  winGlow.scale.setScalar(2.4)
  winGlow.position.set(-0.2, 2.05, 1.05)
  g.add(winGlow)
  return g
}

// ---------- the scene ----------
// Foliage cards are lit by the rounded normals they were built with on both
// sides, instead of three.js flipping the normal for the back face.
export function keepNormals(m) {
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;', 'float faceDirection = 1.0;')
  }
  return m
}

export function createFilipinoNight() {
  const disposables = []
  const D = (x) => (disposables.push(x), x)
  const foliageTex = D(foliageCardTexture())
  const sprayTex = D(bambooSprayTexture())
  const bananaTex = D(bananaTexture())
  const bark = barkTextures()
  const leaves = leafTextures()
  for (const t of [bark.map, bark.normal, leaves.map, leaves.normal]) D(t)
  bark.map.repeat.set(1, 1)
  leaves.map.repeat.set(3, 3)
  leaves.normal.repeat.set(3, 3)
  const rockTex = rockTextures()
  for (const t of [rockTex.map, rockTex.normal]) D(t).repeat.set(2, 2)
  const mats = {
    bark: D(new THREE.MeshStandardMaterial({ vertexColors: true, map: bark.map, normalMap: bark.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.95 })),
    frond: D(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.7 })),
    foliage: D(keepNormals(new THREE.MeshStandardMaterial({ vertexColors: true, map: foliageTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8 }))),
    bambooLeaf: D(keepNormals(new THREE.MeshStandardMaterial({ vertexColors: true, map: sprayTex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.75 }))),
    banana: D(new THREE.MeshStandardMaterial({ vertexColors: true, map: bananaTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.65 })),
    canopy: D(new THREE.MeshStandardMaterial({ vertexColors: true, map: leaves.map, normalMap: leaves.normal, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.8 })),
    solid: D(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 })),
    rock: D(new THREE.MeshStandardMaterial({ vertexColors: true, map: rockTex.map, normalMap: rockTex.normal, normalScale: new THREE.Vector2(1.3, 1.3), roughness: 0.88 })),
    vine: D(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 })),
    wood: D(new THREE.MeshStandardMaterial({ color: '#5a4530', roughness: 0.85 })),
    bamboo: D(new THREE.MeshStandardMaterial({ color: '#9a8a52', roughness: 0.7 })),
    sawali: D(new THREE.MeshStandardMaterial({ map: D(sawaliTexture()), roughness: 0.85 })),
    thatch: D(new THREE.MeshStandardMaterial({ map: D(thatchTexture()), roughness: 0.95 })),
    window: D(new THREE.MeshBasicMaterial({ color: '#ffb766', fog: false })),
    parol: D(new THREE.MeshBasicMaterial({ color: '#ff5a3c', side: THREE.DoubleSide })),
    parolGlow: D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(255,140,90,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })),
    windowGlow: D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(255,180,100,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.55 })),
  }
  mats.sawali.map.repeat.set(2, 1.2)
  mats.thatch.map.repeat.set(3, 2)

  // One tile of plants, merged into a few meshes.
  const r = rng(42)
  const out = { bark: [], frond: [], banana: [], canopy: [], foliage: [], bambooLeaf: [], solid: [], rock: [], vine: [] }
  const taken = []
  const place = (minZ, maxZ, gap, minX = 0, maxX = PERIOD) => {
    for (let k = 0; k < 40; k++) {
      const x = minX + r() * (maxX - minX)
      const z = minZ + r() * (maxZ - minZ)
      if (Math.abs(z - riverZ(x, PERIOD)) < riverHalf(x, PERIOD) + 0.4 + gap * 0.25) continue // not in the river
      if (taken.every(([tx, tz, tg]) => Math.hypot(tx - x, tz - z) > Math.max(gap, tg))) {
        taken.push([x, z, gap])
        return [x, z]
      }
    }
    return null
  }
  // keep a clearing around the hut
  const hutX = 15
  const hutZ = -15
  taken.push([hutX, hutZ, 4.2 * KUBO])
  // near row (just behind the character), mid rows, and a dense far tree line
  // Solid footprints [x, z, radius] in tile coordinates: what the character
  // bumps into (trunk bases, bamboo clumps, the hut). Leaves and fronds are not solid.
  const solids = [[hutX, hutZ, 1.75 * KUBO]]
  // the far forest: river, falls, rocks, ferns, giants (reserves its own clearings first)
  populateForest({ period: PERIOD, r, out, place, taken, solids })
  // the barrio corner (side road toward the camera, house, store): keep it clear,
  // then the trees on the road's right, as in the sketch. Near the main path they
  // are palms and bananas (thin trunks, crowns above the frame), so they frame
  // the shots instead of walling them off; the bulky mango trees stand further out.
  for (let z = 4; z < SIDE_ROAD.to; z += 5) taken.push([SIDE_ROAD.x, z, 2.6])
  for (const p of POLES) taken.push([POLE_X, p.z, 1.5])
  // the abandoned jeep in the trees right of the road (jeep.js)
  taken.push([JEEP.x, JEEP.z, 5])
  solids.push(...JEEP.solids, ...barrioSolids(), ...YARD_SOLIDS)
  // the lived-in yard and its stilt house (yard.js): kept clear of trees
  taken.push([YARD.x, YARD.z, 8.5], [HOUSE2.x, HOUSE2.z, 5])
  // acacias: a few big rain trees spreading over the road's edges
  for (let i = 0; i < 6; i++) {
    const left = i % 2 === 0
    const p = left ? place(18, 108, 12, 1, SIDE_ROAD.x - 7) : place(20, 108, 12, SIDE_ROAD.x + 7, PERIOD)
    if (p) {
      const { trunkR } = acaciaTree(p[0], p[1], TREE * (0.95 + r() * 0.35), r, out)
      solids.push([p[0], p[1], trunkR])
    }
  }
  // papayas round the houses and along the road
  for (let i = 0; i < 14; i++) {
    const left = i < 9
    const p = left ? place(50, 104, 2.6, 2, SIDE_ROAD.x - 2.6) : place(10, 100, 3, SIDE_ROAD.x + 2.6, SIDE_ROAD.x + 9)
    if (p) {
      papayaTree(p[0], p[1], TREE * (0.75 + r() * 0.25), r, out)
      solids.push([p[0], p[1], 0.25 * TREE])
    }
  }
  // rocks: big ones along the roadsides and in the trees, small ones scattered
  for (let i = 0; i < 12; i++) {
    const left = i % 2 === 0
    const p = left ? place(8, 110, 5, 1, SIDE_ROAD.x - 2.4) : place(8, 110, 5, SIDE_ROAD.x + 2.4, PERIOD)
    if (!p) continue
    const size = 0.9 + r() * 1.4
    boulder(p[0], p[1], size, r, out, { moss: 0.5 + r() * 0.4, flat: 0.55 + r() * 0.25 })
    solids.push([p[0], p[1], size * 0.85])
  }
  for (let i = 0; i < 60; i++) {
    const x = 1 + r() * (PERIOD - 2)
    const z = 3 + r() * 108
    if (Math.abs(x - SIDE_ROAD.x) < SIDE_ROAD.width * 0.6) continue
    if (taken.some(([tx, tz, tg]) => Math.hypot(tx - x, tz - z) < Math.min(tg, 2.5))) continue
    boulder(x, z, 0.15 + r() * 0.35, r, out, { moss: r() * 0.6, flat: 0.6, detail: 2, sink: 0.4 })
  }
  for (const b of [STORE, HOUSE]) taken.push([b.x + 1, b.z, (b.w * b.k) / 2 + 2])
  const RX = SIDE_ROAD.x + SIDE_ROAD.width / 2 + 1.0
  for (let i = 0; i < 8; i++) { const p = place(3, 12, 3.2, RX + 0.5, PERIOD - 1); if (p) { bananaPlant(p[0], p[1], r, out, TREE * 1.1); solids.push([p[0], p[1], 0.22 * TREE]) } }
  for (let i = 0; i < 36; i++) { const p = place(4, 110, 4.4, RX + 1, PERIOD - 0.5); if (p) { coconutPalm(p[0], p[1], (5.5 + r() * 2.5) * TREE, 0.5 + r() * 1.6, r, out); solids.push([p[0], p[1], 0.32 * TREE]) } }
  for (let i = 0; i < 22; i++) { const p = place(16, 112, 7, RX + 2, PERIOD); if (p) { const s = (1 + r() * 0.4) * TREE; mangoTree(p[0], p[1], s, r, out); solids.push([p[0], p[1], 0.36 * s]) } }
  const LX = SIDE_ROAD.x - SIDE_ROAD.width / 2 - 1.0
  for (let i = 0; i < 26; i++) { const p = place(13, 110, 4.6, 2, LX - 0.5); if (p) { coconutPalm(p[0], p[1], (5.5 + r() * 2.5) * TREE, 0.5 + r() * 1.6, r, out); solids.push([p[0], p[1], 0.32 * TREE]) } }
  for (let i = 0; i < 18; i++) { const p = place(13, 108, 3.6, 2, LX); if (p) { bananaPlant(p[0], p[1], r, out, TREE * 1.1); solids.push([p[0], p[1], 0.22 * TREE]) } }
  { const fb = new Builder(); for (let i = 0; i < 44; i++) fern(RX + r() * (PERIOD - RX), 2.4 + r() * 100, (0.6 + r() * 0.5) * 1.4, r, out, fb); out.frond.push(prep(fb.geometry())) }
  for (let i = 0; i < 9; i++) { const p = place(-10, -6.5, 3.4); if (p) { bananaPlant(p[0], p[1], r, out, TREE * 1.1); solids.push([p[0], p[1], 0.22 * TREE]) } }
  for (let i = 0; i < 12; i++) { const p = place(-14, -7.5, 4.4); if (p) { coconutPalm(p[0], p[1], (5 + r() * 2.5) * TREE, 0.6 + r() * 1.6, r, out); solids.push([p[0], p[1], 0.32 * TREE]) } }
  for (let i = 0; i < 5; i++) { const p = place(-17, -10, 4.8); if (p) { bambooClump(p[0], p[1], r, out, TREE); solids.push([p[0], p[1], 0.65 * TREE]) } }
  for (let i = 0; i < 8; i++) { const p = place(-27, -14, 6.5); if (p) { const s = (1 + r() * 0.5) * TREE; mangoTree(p[0], p[1], s, r, out); solids.push([p[0], p[1], 0.36 * s]) } }
  for (let i = 0; i < 14; i++) { const p = place(-36, -20, 4.8); if (p) { coconutPalm(p[0], p[1], (6 + r() * 3) * TREE, 0.4 + r() * 1.8, r, out, 0.75); solids.push([p[0], p[1], 0.32 * TREE]) } }
  for (let i = 0; i < 10; i++) { const p = place(-42, -28, 7); if (p) { const s = (1.4 + r() * 0.6) * TREE; mangoTree(p[0], p[1], s, r, out); solids.push([p[0], p[1], 0.36 * s]) } }

  const tile = new THREE.Group()
  for (const [k, list] of Object.entries(out)) {
    if (!list.length) continue
    const geo = D(mergeGeometries(list))
    const m = new THREE.Mesh(geo, mats[k])
    m.castShadow = true
    m.receiveShadow = true
    tile.add(m)
  }
  const kubo = bahayKubo(hutX, hutZ, 0.25, mats)
  kubo.scale.setScalar(KUBO)
  tile.add(kubo)
  const water = createWater(PERIOD, D)
  tile.add(water.group)

  // fireflies: little glowing points drifting around the plants
  const N = 130
  const fpos = new Float32Array(N * 3)
  const phase = new Float32Array(N)
  for (let i = 0; i < N; i++) {
    const fx = r() * PERIOD
    const overWater = i % 3 === 0 // a third of them dance over the river
    fpos.set([fx, 0.4 + r() * 2.6, overWater ? riverZ(fx, PERIOD) + (r() - 0.5) * 5 : -6 - r() * 12], i * 3)
    phase[i] = r() * 100
  }
  const fgeo = D(new THREE.BufferGeometry())
  fgeo.setAttribute('position', new THREE.BufferAttribute(fpos, 3))
  fgeo.setAttribute('phase', new THREE.BufferAttribute(phase, 1))
  const fmat = D(new THREE.PointsMaterial({
    size: 0.22, map: D(glowTexture('rgba(220,255,140,1)')), color: '#e8ff9a',
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
  }))
  const time = { value: 0 }
  const barrio = createBarrio(time, D)
  tile.add(barrio.group)
  tile.add(abandonedJeep(D))
  fmat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time
    sh.vertexShader = 'attribute float phase;\nuniform float uTime;\nvarying float vBlink;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      transformed += vec3(sin(uTime * 0.5 + phase) * 0.6, sin(uTime * 0.8 + phase * 1.7) * 0.35, cos(uTime * 0.4 + phase) * 0.6);
      vBlink = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * 2.2 + phase * 3.0), 3.0);`,
    )
    sh.fragmentShader = 'varying float vBlink;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vBlink;')
  }
  tile.add(new THREE.Points(fgeo, fmat))

  // three copies side by side so the walk can scroll forever
  const scroll = new THREE.Group()
  for (const k of [-1, 0, 1]) {
    const c = k === 0 ? tile : tile.clone()
    c.position.x = k * PERIOD - PERIOD / 2
    scroll.add(c)
  }

  // the full moon (fixed in the sky, beyond the fog)
  const sky = new THREE.Group()
  const moonMat = D(new THREE.MeshBasicMaterial({ map: D(moonTexture()), fog: false }))
  const moon = new THREE.Mesh(D(new THREE.CircleGeometry(2.6, 64)), moonMat)
  moon.position.set(9, 12, -48)
  sky.add(moon)
  const halo = new THREE.Sprite(D(new THREE.SpriteMaterial({
    map: D(glowTexture('rgba(255,245,215,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.5, fog: false,
  })))
  halo.scale.setScalar(20)
  halo.position.set(9, 12, -48.5)
  sky.add(halo)
  // the low afternoon sun (golden hour), to the right where the key light comes from
  const sunMat = D(new THREE.MeshBasicMaterial({ color: '#fff0c8', fog: false }))
  const sun = new THREE.Mesh(D(new THREE.CircleGeometry(2.2, 48)), sunMat)
  sun.position.set(28, 6.5, -50)
  sky.add(sun)
  const sunHalo = new THREE.Sprite(D(new THREE.SpriteMaterial({
    map: D(glowTexture('rgba(255,210,140,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8, fog: false,
  })))
  sunHalo.scale.setScalar(26)
  sunHalo.position.set(28, 6.5, -50.5)
  sky.add(sunHalo)

  // distant mountains, dark against the moonlit sky (slow parallax)
  const hills = new THREE.Group()
  for (const [z, hgt, col, seed] of [[-62, 9, '#1a2744', 3], [-52, 6, '#16233a', 8]]) {
    const hr = rng(seed)
    const shape = new THREE.Shape()
    shape.moveTo(-120, -2)
    const peaks = Array.from({ length: 8 }, () => [hr() * 240 - 120, 0.4 + hr() * 0.6, 8 + hr() * 18])
    for (let x = -120; x <= 120; x += 2) {
      let y = 0
      for (const [px, ph, pw] of peaks) y = Math.max(y, ph * hgt * Math.exp(-(((x - px) / pw) ** 2)))
      y += Math.sin(x * 0.7 + seed) * 0.25 + Math.sin(x * 0.23) * 0.6
      shape.lineTo(x, Math.max(0, y))
    }
    shape.lineTo(120, -2)
    const mesh = new THREE.Mesh(D(new THREE.ShapeGeometry(shape)), D(new THREE.MeshBasicMaterial({ color: col, fog: false })))
    mesh.position.set(0, 0, z)
    hills.add(mesh)
  }
  // a nearer ridge of rainforest, its canopy line bumpy with crowns
  hills.add(canopyRidge(-46, 3.5, '#111d30', 5, D))
  // the hills' colours by time of day: far range, near range, forest ridge
  const HILLS = {
    night: ['#1a2744', '#16233a', '#111d30'],
    day: ['#9db4cc', '#86a3b4', '#5d7d5e'],
    golden: ['#c08a8a', '#a07078', '#5e4550'],
  }

  const ground = createNightGround({
    keepGLSL: riverKeepGLSL(PERIOD).replace('keepExtra', 'keepRiver') + barrioKeepGLSL(PERIOD) +
      '\nfloat keepExtra(vec2 w, vec2 tr) { return min(keepRiver(w, tr), keepBarrio(w, tr)); }',
  })

  const group = new THREE.Group()
  group.name = 'filipino-night'
  group.add(scroll, sky, hills, ground.group)

  // Hut window light reaching the nearby plants
  const lamp = new THREE.PointLight('#ffa860', 6, 14, 1.6)
  lamp.position.set(0, 2.2, 1.6)
  // follows the middle copy's hut
  tile.children.find((c) => c.isGroup)?.add(lamp)
  // the sari-sari store's bulb lights the road in front of it (middle copy only)
  const storeLamp = new THREE.PointLight('#ffe2b0', 14, 16, 1.4)
  storeLamp.position.copy(barrio.store.userData.lampAt)
  barrio.store.add(storeLamp)
  // the store's tube light spilling out of the window onto the apron
  const shopLight = new THREE.PointLight('#e8f2ff', 5, 12, 1.6)
  shopLight.position.copy(barrio.store.userData.shopAt)
  barrio.store.add(shopLight)
  // and the carinderia's kitchen light spilling out of its serving window
  const kitchenLight = new THREE.PointLight('#ffc070', 5, 12, 1.6)
  kitchenLight.position.copy(barrio.store.userData.kitchenAt)
  barrio.store.add(kitchenLight)
  barrio.addLights() // the street lights' own lights (middle copy only)

  let darkness = 1
  // day | golden | night: the sun or moon, hill haze, which lights are on, the water
  function setTimeOfDay(tod) {
    const night = tod === 'night'
    moon.visible = halo.visible = night
    sun.visible = sunHalo.visible = tod === 'golden'
    hills.children.forEach((m, i) => {
      m.userData.base = new THREE.Color((HILLS[tod] || HILLS.night)[i])
    })
    fmat.visible = night // fireflies only come out at night
    const glow = { day: 0, golden: 0.4, night: 1 }[tod] ?? 1
    mats.window.color.set({ day: '#3a2a1c', golden: '#d0905a', night: '#ffb766' }[tod] || '#ffb766')
    mats.windowGlow.opacity = 0.55 * glow
    mats.parolGlow.opacity = glow
    lamp.intensity = 6 * glow
    storeLamp.intensity = 14 * glow
    shopLight.intensity = 5 * glow
    kitchenLight.intensity = 5 * glow
    water.setTimeOfDay(tod)
    barrio.setTimeOfDay(tod)
    api.setDarkness(darkness)
  }
  const api = {
    group,
    setTimeOfDay,
    // Where the character is in tile coordinates: x = (travel.x + PERIOD / 2) mod PERIOD,
    // z = travel.z (the middle tile sits at -PERIOD / 2 and scrolls by -travel).
    obstacles: { period: PERIOD, offsetX: PERIOD / 2, list: solids, boxes: barrioBoxes() },
    moonDirection: new THREE.Vector3(9, 12, -48).normalize(),
    // 1 = full moonlight, toward 0 = the moon behind thick cloud. Hut lights,
    // the parol and fireflies are their own light and stay bright.
    setDarkness(k) {
      darkness = k
      moonMat.color.setScalar(0.25 + 0.75 * k)
      sunMat.color.set('#fff0c8').multiplyScalar(0.4 + 0.6 * k)
      sunHalo.material.opacity = 0.8 * k
      halo.material.opacity = 0.5 * k
      water.setDarkness(k)
      hills.children.forEach((m) => {
        m.userData.base ??= m.material.color.clone()
        m.material.color.copy(m.userData.base).multiplyScalar(0.3 + 0.7 * k)
      })
    },
    update(travel, t) {
      const mod = (v) => ((v % PERIOD) + PERIOD) % PERIOD
      // Trees, ground, path and grass all slide by the same amount, sideways
      // and in depth, so nothing floats. Sideways the trees repeat forever.
      // Walking away from the camera goes into the forest; the trunks are
      // solid (see obstacles), so the walk is stopped by them, not capped.
      const z = travel.z
      scroll.position.x = -mod(travel.x)
      scroll.position.z = -z
      hills.position.x = -travel.x * 0.04
      time.value = t
      water.update(t)
      barrio.update(t)
      ground.update({ x: travel.x, z }, t)
    },
    dispose() {
      ground.dispose()
      for (const d of disposables) d.dispose?.()
    },
  }
  return api
}
