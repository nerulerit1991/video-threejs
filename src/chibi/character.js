import * as THREE from 'three'
import { createMouthDecal, MOUTH_PATCH } from './face.js'
import { PRESETS, DEFAULT_PRESET } from './presets.js'

// A procedural chibi in a soft "3D toy" style: sculpted eyes, lids, brows,
// nose and hair clumps, clay-like materials. Each joint is an Object3D pivot.

const HEAD_R = 1
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))
const lerp = (a, b, t) => a + (b - a) * t

const smoothstep = (e0, e1, x) => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}

// Toy-style head: taller than wide (an egg), full cheeks, a jaw that tapers
// to a soft chin, a rounder skull at the back. Not a ball.
export function headShape(dir, radius = HEAD_R) {
  const { x, y, z } = dir
  const front = Math.max(0, z)
  let X = x * 0.96
  let Y = y * (y < 0 ? 0.98 : 1.04)
  let Z = z * 0.94
  // Jaw taper toward the chin
  const jaw = smoothstep(-0.15, -0.95, y)
  X *= 1 - 0.13 * jaw
  Z *= 1 - 0.1 * jaw * (1 - front)
  // Full cheeks low on the face, at the front-sides
  const cheek = Math.exp(-((y + 0.38) ** 2) / 0.05) * Math.pow(front, 1.2) * Math.min(1, Math.abs(x) * 2.2)
  X += Math.sign(x) * 0.07 * cheek
  Z += 0.05 * cheek
  // Soft chin that comes forward a little
  Z += 0.03 * Math.exp(-((y + 0.88) ** 2) / 0.02) * front
  // Slightly flatter face plane, rounder skull at the back
  Z *= 1 - 0.05 * smoothstep(0.55, 0.95, z) * (1 - jaw)
  if (z < 0) Z *= 1 + 0.08 * Math.max(0, y + 0.3)
  // Narrower temples
  X *= 1 - 0.05 * Math.exp(-((y - 0.25) ** 2) / 0.05) * front
  return new THREE.Vector3(X, Y, Z).multiplyScalar(radius)
}

// Surface normal of the head shape at a direction (numeric).
function headNormal(a, theta) {
  const e = 0.002
  const p = headShape(sphereDir(a, theta))
  const pa = headShape(sphereDir(a + e, theta)).sub(p)
  const pt = headShape(sphereDir(a, theta + e)).sub(p)
  return new THREE.Vector3().crossVectors(pa, pt).normalize().negate()
}

// a = angle from the front (+ is the character's left / +x), theta from the top.
function sphereDir(a, theta) {
  return new THREE.Vector3(Math.sin(a) * Math.sin(theta), Math.cos(theta), Math.cos(a) * Math.sin(theta))
}

function shapeGeometry(geometry, radius) {
  const pos = geometry.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize()
    const p = headShape(v, radius)
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  geometry.computeVertexNormals()
  return geometry
}

// Optional ink outline ("inverted hull"); off by default in this style.
const outlineMaterial = new THREE.MeshBasicMaterial({ color: 0x2b1c1a, side: THREE.BackSide })
outlineMaterial.userData.thickness = { value: 0 }
outlineMaterial.visible = false
outlineMaterial.onBeforeCompile = (shader) => {
  shader.uniforms.thickness = outlineMaterial.userData.thickness
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nuniform float thickness;')
    .replace('#include <begin_vertex>', 'vec3 transformed = position + normal * thickness;')
}
export function setOutline(width) {
  outlineMaterial.userData.thickness.value = width
  outlineMaterial.visible = width > 0
}

function mesh(geometry, material, { outline = true, shadow = true } = {}) {
  const m = new THREE.Mesh(geometry, material)
  m.castShadow = shadow
  m.receiveShadow = true
  if (outline) {
    const o = new THREE.Mesh(geometry, outlineMaterial)
    o.castShadow = false
    m.add(o)
  }
  return m
}

// One smooth tube for a whole limb (thigh + shin, or upper arm + forearm) that bends
// softly at the joint, so clothes have no seam or step at the knee/elbow.
// Hangs down from its pivot; `bend` is the joint's distance down the tube.
// Skinned to two bones (bound later, once the rig is assembled — see bindLimbs).
function limbTube(length, bend, radius, material) {
  const pts = []
  const r1 = radius(1)
  for (let i = 0; i <= 6; i++) {
    // rounded end at the bottom
    const a = (-Math.PI / 2) * (1 - i / 6)
    pts.push(new THREE.Vector2(Math.max(0.001, r1 * Math.cos(a)), -length + r1 * 0.6 * Math.sin(a)))
  }
  const N = 40
  for (let k = N - 1; k >= 1; k--) {
    const t = k / N
    pts.push(new THREE.Vector2(radius(t), -t * length))
  }
  const r0 = radius(0)
  for (let i = 0; i <= 8; i++) {
    // dome at the top (tucked inside the body)
    const a = (Math.PI / 2) * (i / 8)
    pts.push(new THREE.Vector2(Math.max(0.001, r0 * Math.cos(a)), r0 * Math.sin(a)))
  }
  const geo = new THREE.LatheGeometry(pts, 40)
  geo.computeVertexNormals()
  const pos = geo.attributes.position
  const idx = []
  const wts = []
  for (let i = 0; i < pos.count; i++) {
    const w = smoothstep(-bend + 0.09, -bend - 0.09, pos.getY(i))
    idx.push(0, 1, 0, 0)
    wts.push(1 - w, w, 0, 0)
  }
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(idx, 4))
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(wts, 4))
  const m = new THREE.SkinnedMesh(geo, material)
  m.castShadow = true
  m.receiveShadow = true
  m.frustumCulled = false
  m.userData.noInk = true // a static ink hull would not bend with it
  return m
}

function capsule(radius, length, material, opts) {
  const g = new THREE.CapsuleGeometry(radius, length, 16, 32)
  g.translate(0, -length / 2, 0) // hang down from the pivot
  return mesh(g, material, opts)
}

function ellipsoid(r, sx, sy, sz, material, opts) {
  const g = new THREE.SphereGeometry(r, 40, 28)
  g.scale(sx, sy, sz)
  return mesh(g, material, opts)
}

// Seeded random so a look is the same every run.
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0
    return s / 4294967296
  }
}

// ---------- Hair ----------

// A hair clump: a fat leaf shape that runs along -y and curls along +z (away from the head).
function clumpGeometry({ length, width, thick, hug, flare, side = 0, twist = 0 }) {
  const g = new THREE.SphereGeometry(1, 24, 36)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const s = (1 - y) / 2 // 0 root → 1 tip
    // Fat lock with a rounded (not needle) tip
    const w = (0.72 + 0.28 * Math.sin(Math.PI * (0.25 + 0.75 * s))) * Math.sqrt(Math.max(0, 1 - Math.pow(s, 2.2)))
    const tw = twist * s
    const px = x * width * w
    const pz = z * thick * (0.35 + 0.65 * w)
    const rx = px * Math.cos(tw) - pz * Math.sin(tw)
    const rz = px * Math.sin(tw) + pz * Math.cos(tw)
    pos.setXYZ(i, rx + side * s * s * length, -s * length, rz + (hug + flare * s) * s * length)
  }
  g.computeVertexNormals()
  return g
}

// Piecewise-linear lookup on |a| for hairlines.
function curve(points, a) {
  const x = Math.abs(a)
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1]
    const [x1, y1] = points[i]
    if (x <= x1) return y0 + (y1 - y0) * ((x - x0) / (x1 - x0))
  }
  return points[points.length - 1][1]
}

// The hair is one sculpted volume around the head, like a toy figure:
// thick above the hairline, with a rounded rim that tucks into the scalp,
// and soft grooves between big locks.
function hairVolume(spec, material) {
  const g = new THREE.SphereGeometry(1, 200, 150)
  const pos = g.attributes.position
  const v = new THREE.Vector3()
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).normalize()
    const a = Math.atan2(v.x, v.z)
    const theta = Math.acos(clamp(v.y, -1, 1))
    const hl = spec.hairline(a)
    const inside = smoothstep(hl + 0.03, hl - 0.17, theta) // 1 on the hair, 0 below the hairline
    const lip = Math.sqrt(inside) // rounded rim profile
    let t = spec.thickness(a, theta)
    // grooves between locks, flowing from the crown
    const flow = spec.grooves
    if (flow) {
      const groove = Math.pow(0.5 + 0.5 * Math.cos(flow.count * a + flow.twist * theta + (flow.phase || 0)), flow.power || 6)
      t -= flow.depth * groove * smoothstep(0.15, 0.6, theta) * inside
    }
    const r = 0.95 + (1 + t - 0.95) * lip
    const p = headShape(v, r)
    pos.setXYZ(i, p.x, p.y, p.z)
  }
  g.computeVertexNormals()
  return mesh(g, material)
}

// ---- Curve-swept hair locks ("polystrips from curves") ----
// Each lock is a guide curve over the head, given as (a, theta) from root to tip,
// swept with a flat rounded cross-section that lies on the head surface.
function lockGeometry(o, rand) {
  const N = 40 // samples along the lock
  const K = 14 // cross-section verts
  const pts = []
  const normals = []
  for (let i = 0; i <= N; i++) {
    const s = i / N
    // Quadratic path in (a, theta) with a sideways sweep through the middle.
    const a = lerp(o.a0, o.a1, s) + (o.sweep ?? 0) * Math.sin(Math.PI * s)
    const th = lerp(o.t0, o.t1, s)
    const off = (o.base ?? 0.08) + (o.lift ?? 0.08) * Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.15)), 0.8) + (o.tipLift ?? 0) * s * s * s
    pts.push(headShape(sphereDir(a, th), 1 + off))
    normals.push(headNormal(a, th))
  }
  const W = o.width ?? 0.3
  const TH = o.thick ?? 0.08
  const position = []
  const color = []
  const T = new THREE.Vector3()
  const B = new THREE.Vector3()
  const Nn = new THREE.Vector3()
  const shade = 0.82 + 0.12 * rand()
  for (let i = 0; i <= N; i++) {
    const s = i / N
    const prev = pts[Math.max(0, i - 1)]
    const next = pts[Math.min(N, i + 1)]
    T.subVectors(next, prev).normalize()
    Nn.copy(normals[i]).addScaledVector(T, -normals[i].dot(T)).normalize()
    B.crossVectors(T, Nn).normalize()
    // Rounded tip, slightly narrower root, fuller middle.
    const taper = Math.sqrt(Math.max(0, 1 - Math.pow(s, 3)))
    const w = W * (0.7 + 0.3 * Math.sin(Math.PI * Math.min(1, s * 1.4))) * taper
    const t = TH * (0.6 + 0.4 * taper) * taper
    const c = lerp(shade * 0.78, shade * 1.06, Math.min(1, s * 1.6)) // darker at the root
    for (let k = 0; k < K; k++) {
      const phi = (k / K) * Math.PI * 2
      const cy = Math.sin(phi)
      const p = pts[i].clone().addScaledVector(B, Math.cos(phi) * w).addScaledVector(Nn, cy * t * (cy < 0 ? 0.45 : 1))
      position.push(p.x, p.y, p.z)
      color.push(c, c, c)
    }
  }
  const index = []
  for (let i = 0; i < N; i++) {
    for (let k = 0; k < K; k++) {
      const a = i * K + k
      const b = i * K + ((k + 1) % K)
      const c = (i + 1) * K + k
      const d = (i + 1) * K + ((k + 1) % K)
      index.push(a, c, b, b, c, d)
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(color, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

function buildHair(style, material) {
  const hair = new THREE.Group()
  const rand = rng(style.length * 131 + 17)
  const lockMat = material.clone()
  lockMat.vertexColors = true
  const capMat = material.clone()
  capMat.color.multiplyScalar(0.75)
  hair.userData.materials = [lockMat, capMat]

  const lock = (o) => hair.add(mesh(lockGeometry(o, rand), lockMat))
  const cap = (hairline) => hair.add(hairVolume({ hairline, thickness: () => 0.07 }, capMat))
  const jitter = (v) => (rand() - 0.5) * v

  if (style === 'mop' || style === 'buns') {
    const long = style === 'buns' ? 0.3 : 0
    const hl = (a) => curve([[0, 1.0], [0.8, 1.1], [1.2, 1.38], [1.6, 1.5], [2.3, 2.0 + long], [Math.PI, 2.3 + long]], a)
    cap(hl)
    // Back and sides: locks fall from the crown to the hairline.
    const n = 24
    for (let k = 0; k < n; k++) {
      const a = 0.95 + (k / (n - 1)) * (Math.PI * 2 - 1.9)
      lock({ a0: a + jitter(0.1), t0: 0.24, a1: a + 0.12 + jitter(0.1), t1: hl(a > Math.PI ? a - Math.PI * 2 : a) + 0.12 + jitter(0.06), width: 0.34, thick: 0.08, lift: 0.04 + 0.04 * Math.max(0, -Math.cos(a)), base: 0.05, tipLift: 0.03 })
    }
    // Crown: a few shorter locks that add height and break the outline.
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2 + jitter(0.3)
      lock({ a0: a, t0: 0.22, a1: a + 0.3, t1: 0.85 + jitter(0.1), width: 0.34, thick: 0.1, lift: 0.12, base: 0.12, tipLift: 0.06 })
    }
    // Side-swept fringe: locks start up and to the left, sweep across the forehead.
    const f = 9
    for (let k = 0; k < f; k++) {
      const a1 = -1.0 + (k / (f - 1)) * 2.0
      lock({
        a0: a1 + 0.85 + jitter(0.08),
        t0: 0.22 + jitter(0.06),
        a1: a1 + jitter(0.06),
        t1: 1.3 + 0.06 * Math.abs(a1) + jitter(0.07),
        sweep: -0.2,
        width: 0.33 + jitter(0.06),
        thick: 0.1,
        lift: 0.13,
        base: 0.08 + (k % 2) * 0.03,
        tipLift: 0.05,
      })
    }
    if (style === 'buns') {
      for (const s of [-1, 1]) {
        const p = headShape(sphereDir(s * 0.8, 0.5), 1.2)
        const bun = ellipsoid(0.34, 1, 0.95, 1, lockMat)
        bun.geometry.setAttribute('color', new THREE.Float32BufferAttribute(new Array(bun.geometry.attributes.position.count * 3).fill(0.92), 3))
        bun.position.copy(p)
        hair.add(bun)
      }
    }
  } else if (style === 'quiff') {
    const hl = (a) => curve([[0, 0.98], [0.7, 1.05], [1.2, 1.32], [1.6, 1.45], [2.3, 1.92], [Math.PI, 2.15]], a)
    cap(hl)
    // Short back and sides
    const n = 22
    for (let k = 0; k < n; k++) {
      const a = 0.9 + (k / (n - 1)) * (Math.PI * 2 - 1.8)
      lock({ a0: a + jitter(0.1), t0: 0.3, a1: a + 0.1, t1: hl(a > Math.PI ? a - Math.PI * 2 : a) + 0.08, width: 0.32, thick: 0.07, lift: 0.04, base: 0.06 })
    }
    // Pompadour: locks rise from the front hairline, arc high, and sweep back.
    const q = 9
    for (let k = 0; k < q; k++) {
      const a0 = -0.85 + (k / (q - 1)) * 1.7
      lock({
        a0,
        t0: hl(a0) - 0.02,
        a1: a0 * 0.5 + 0.35 + jitter(0.1),
        t1: 0.12 + jitter(0.05),
        width: 0.36,
        thick: 0.13,
        lift: 0.38 - Math.abs(a0) * 0.12 + jitter(0.04),
        base: 0.06,
        tipLift: 0.02,
      })
    }
  } else {
    // spiky
    const hl = (a) => curve([[0, 1.05], [0.7, 1.1], [1.2, 1.35], [1.6, 1.45], [2.3, 1.9], [Math.PI, 2.1]], a)
    cap(hl)
    for (let ring = 0; ring < 2; ring++) {
      const count = ring ? 14 : 8
      for (let k = 0; k < count; k++) {
        const a = (k / count) * Math.PI * 2 + ring * 0.25
        const t0 = ring ? hl(a > Math.PI ? a - Math.PI * 2 : a) - 0.1 : 0.55
        lock({ a0: a, t0, a1: a + jitter(0.15), t1: ring ? 0.5 : 0.08, width: 0.34, thick: 0.12, lift: 0.1, base: 0.06, tipLift: 0.45 + jitter(0.1) })
      }
    }
  }
  return hair
}

// ---------- Face parts ----------

function irisTexture(color) {
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 256
  const g = c.getContext('2d')
  // y = 0 is the center of the eye (pole of the cap), y = 256 its rim.
  const grad = g.createLinearGradient(0, 0, 0, 256)
  // Keep the hue, but make sure the iris is bright and saturated enough to read.
  const hsl = new THREE.Color(color).getHSL({})
  const sat = hsl.s < 0.2 ? hsl.s : Math.max(hsl.s, 0.45)
  const base = new THREE.Color().setHSL(hsl.h, sat, clamp(hsl.l, 0.3, 0.42))
  const light = new THREE.Color().setHSL(hsl.h, sat * 0.9, 0.6)
  const dark = new THREE.Color().setHSL(hsl.h, sat, 0.14)
  grad.addColorStop(0, '#0b0a0c')
  grad.addColorStop(0.42, '#0b0a0c')
  grad.addColorStop(0.47, '#' + dark.getHexString())
  grad.addColorStop(0.7, '#' + light.getHexString())
  grad.addColorStop(0.88, '#' + base.getHexString())
  grad.addColorStop(0.95, '#' + dark.getHexString())
  grad.addColorStop(1, '#' + dark.getHexString())
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function buildEye(s, cfg, mats) {
  const r = 0.19 * cfg.eyeSize
  const a = s * 0.37
  const eye = new THREE.Group()
  eye.position.copy(headShape(sphereDir(a, 1.7), 0.935))
  eye.rotation.y = a * 0.55
  eye.scale.set(1, 1.12, 0.8)

  const ball = new THREE.Group() // turns to look around
  eye.add(ball)
  ball.add(mesh(new THREE.SphereGeometry(r, 48, 32), mats.eyeWhite, { outline: false, shadow: false }))
  const irisGeo = new THREE.SphereGeometry(r * 1.004, 48, 16, 0, Math.PI * 2, 0, 0.66)
  irisGeo.rotateX(Math.PI / 2)
  ball.add(new THREE.Mesh(irisGeo, mats.iris))

  // Catchlights stay put while the eye looks around.
  const spark = new THREE.Mesh(new THREE.SphereGeometry(r * 0.13, 16, 12), mats.spark)
  spark.position.set(-r * 0.3, r * 0.32, r * 0.92)
  eye.add(spark)
  const spark2 = new THREE.Mesh(new THREE.SphereGeometry(r * 0.07, 12, 8), mats.spark)
  spark2.position.set(r * 0.26, -r * 0.26, r * 0.96)
  eye.add(spark2)

  // Lids: skin shells that rotate over the eyeball.
  const tilt = new THREE.Group()
  eye.add(tilt)
  const upper = mesh(new THREE.SphereGeometry(r * 1.08, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), mats.skin, { outline: false })
  tilt.add(upper)
  const lash = new THREE.Mesh(new THREE.TorusGeometry(r * 1.08, r * 0.075, 10, 40, Math.PI), mats.lash)
  lash.rotation.x = Math.PI / 2
  upper.add(lash)
  const lower = mesh(new THREE.SphereGeometry(r * 1.035, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mats.skin, { outline: false })
  eye.add(lower)

  return { eye, ball, tilt, upper, lower, side: s }
}

function browGeometry(s) {
  const g = new THREE.SphereGeometry(1, 40, 16)
  const pos = g.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    const y = pos.getY(i)
    const z = pos.getZ(i)
    const inner = (1 - x * s) / 2 // 1 at the inner end
    const th = 0.75 + 0.45 * inner
    pos.setXYZ(i, x * 0.17, y * 0.042 * th + 0.035 * (1 - x * x), z * 0.03 - 0.06 * x * x)
  }
  g.computeVertexNormals()
  return g
}

function buildGlasses(eyes, cfg, material) {
  const group = new THREE.Group()
  const lensMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.12, roughness: 0.05, clearcoat: 1 })
  const centers = []
  for (const e of eyes) {
    const c = e.eye.position.clone()
    const n = c.clone().normalize()
    c.addScaledVector(n, 0.1)
    c.z += 0.08
    centers.push(c)
    const frame = new THREE.Mesh(new THREE.TorusGeometry(0.24 * cfg.eyeSize, 0.026, 14, 64), material)
    frame.scale.set(1.12, 0.92, 1)
    frame.position.copy(c)
    frame.rotation.y = e.eye.rotation.y * 0.6
    frame.castShadow = true
    group.add(frame)
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.24 * cfg.eyeSize, 48), lensMat)
    lens.scale.copy(frame.scale)
    lens.position.copy(c)
    lens.rotation.copy(frame.rotation)
    group.add(lens)
    // Arm back to the ear
    const s = e.side
    const start = c.clone().add(new THREE.Vector3(s * 0.26 * cfg.eyeSize, 0.03, -0.02))
    const end = headShape(sphereDir(s * 1.5, 1.6), 1.03)
    const arm = new THREE.Mesh(
      new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(start, new THREE.Vector3(end.x * 1.02, start.y, start.z * 0.5), end), 16, 0.02, 8),
      material,
    )
    group.add(arm)
  }
  const bridge = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.QuadraticBezierCurve3(
        centers[0].clone().add(new THREE.Vector3(-0.26 * cfg.eyeSize, 0.04, 0)),
        new THREE.Vector3(0, centers[0].y + 0.1, centers[0].z + 0.04),
        centers[1].clone().add(new THREE.Vector3(0.26 * cfg.eyeSize, 0.04, 0)),
      ),
      12,
      0.022,
      8,
    ),
    material,
  )
  group.add(bridge)
  return group
}

// ---------- Character ----------

import { buildSculptedHead } from '../sdf/head.js'
import { toonify } from '../sdf/toon.js'
import { loadMeshHair, MESH_HAIR_FILES } from '../sdf/hairmesh.js'

export function createCharacter(config = PRESETS[DEFAULT_PRESET]) {
  const cfg = { ...PRESETS[DEFAULT_PRESET], ...config }
  const disposables = []
  const M = (m) => (disposables.push(m), m)

  const fabric = (color) =>
    M(
      new THREE.MeshPhysicalMaterial({
        color,
        roughness: 0.82,
        sheen: 0.8,
        sheenRoughness: 0.7,
        sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.4),
      }),
    )
  const mats = {
    skin: M(new THREE.MeshPhysicalMaterial({ color: cfg.skin, roughness: 0.52, sheen: 0.45, sheenRoughness: 0.55, sheenColor: 0xff9f8a, clearcoat: 0.08, clearcoatRoughness: 0.6 })),
    skinDark: M(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(cfg.skin).multiplyScalar(0.86), roughness: 0.6 })),
    nose: M(new THREE.MeshPhysicalMaterial({ color: new THREE.Color(cfg.skin).lerp(new THREE.Color('#ff9a8a'), 0.12), roughness: 0.48, sheen: 0.4, sheenColor: 0xff9f8a })),
    hair: M(new THREE.MeshPhysicalMaterial({ color: cfg.hair, roughness: 0.58, sheen: 0.3, sheenRoughness: 0.45, sheenColor: new THREE.Color(cfg.hair).lerp(new THREE.Color('#ffffff'), 0.25), envMapIntensity: 0.45 })),
    top: fabric(cfg.top),
    collar: fabric(new THREE.Color(cfg.top).multiplyScalar(0.8)),
    bottom: fabric(cfg.bottom),
    shoe: M(new THREE.MeshPhysicalMaterial({ color: cfg.shoes, roughness: 0.5, clearcoat: 0.3 })),
    sole: M(new THREE.MeshPhysicalMaterial({ color: 0xf7f3ee, roughness: 0.7 })),
    eyeWhite: M(new THREE.MeshStandardMaterial({ color: 0xfbfaf8, roughness: 0.35, envMapIntensity: 0.4 })),
    iris: M(new THREE.MeshStandardMaterial({ map: irisTexture(cfg.eyes), roughness: 0.35, envMapIntensity: 0.25 })),
    spark: M(new THREE.MeshBasicMaterial({ color: 0xffffff })),
    lash: M(new THREE.MeshStandardMaterial({ color: new THREE.Color(cfg.hair).lerp(new THREE.Color('#2a1c1a'), 0.7), roughness: 0.6 })),
    brow: M(new THREE.MeshPhysicalMaterial({ color: cfg.hair, roughness: 0.55, sheen: 0.4 })),
    glasses: M(new THREE.MeshPhysicalMaterial({ color: 0x2a2a30, roughness: 0.3, clearcoat: 0.6 })),
  }

  const j = {}
  const pivot = (name, parent, x = 0, y = 0, z = 0) => {
    const o = new THREE.Object3D()
    o.name = name
    o.position.set(x, y, z)
    parent.add(o)
    j[name] = o
    return o
  }

  const root = new THREE.Group()
  root.name = 'chibi'
  j.root = root
  const hips = pivot('hips', root, 0, 0.76, 0)
  const spine = pivot('spine', hips, 0, 0.02, 0)

  // Torso: soft bell (lathe)
  const prof = [new THREE.Vector2(0.001, 0)]
  for (let i = 0; i <= 28; i++) {
    const t = i / 28
    const r = (0.3 + 0.16 * Math.sin(Math.PI * (0.15 + 0.6 * t)) - 0.15 * t * t - 0.05 * Math.pow(t, 8)) *
      Math.sqrt(Math.min(1, 0.15 + t / 0.09)) // soft rounded hem, no hard lip
    prof.push(new THREE.Vector2(Math.max(0.02, r), t * 0.78))
  }
  prof.push(new THREE.Vector2(0.001, 0.78))
  const torsoGeo = new THREE.LatheGeometry(prof, 48)
  torsoGeo.scale(1, 1, 0.8)
  torsoGeo.computeVertexNormals()
  const torso = mesh(torsoGeo, mats.top)
  torso.position.y = -0.08
  spine.add(torso)
  // torso surface radius at height y (spine space), from the lathe profile above
  const torsoR = (y) => {
    const t = clamp((y + 0.08) / 0.78, 0, 1)
    return 0.3 + 0.16 * Math.sin(Math.PI * (0.15 + 0.6 * t)) - 0.15 * t * t - 0.05 * Math.pow(t, 8)
  }
  const top = cfg.topStyle || 'sweater'
  if (top !== 'sando') {
    const collar = mesh(new THREE.TorusGeometry(0.17, 0.045, 16, 48), mats.collar)
    collar.rotation.x = Math.PI / 2
    collar.scale.set(1, 0.85, 1)
    collar.position.y = 0.68
    spine.add(collar)
  }
  if (top === 'hoodie') {
    // the hood, bunched up behind the neck: a fat half ring around the back
    const hoodGeo = new THREE.TorusGeometry(0.22, 0.1, 20, 40, Math.PI * 1.25)
    hoodGeo.rotateZ(-Math.PI * 0.125) // centre the arc on the back
    hoodGeo.rotateX(Math.PI / 2)
    hoodGeo.rotateY(Math.PI / 2)
    hoodGeo.scale(1.15, 1.5, 1.05)
    const hood = mesh(hoodGeo, mats.collar)
    hood.position.set(0, 0.63, -0.06)
    spine.add(hood)
    // kangaroo pocket on the belly
    const py = 0.16
    const pocket = ellipsoid(0.2, 1.25, 0.62, 0.3, mats.collar)
    pocket.position.set(0, py, torsoR(py) * 0.8 - 0.035)
    spine.add(pocket)
    // drawstrings hanging from the neck, with white tips
    const cord = M(new THREE.MeshStandardMaterial({ color: 0xf2efe9, roughness: 0.7 }))
    for (const s of [-1, 1]) {
      const pts = []
      for (let i = 0; i <= 8; i++) {
        const y = 0.64 - (i / 8) * 0.24
        pts.push(new THREE.Vector3(s * (0.07 + 0.01 * i / 8), y, torsoR(y) * 0.8 + 0.015))
      }
      const string = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.014, 8), cord, { outline: false })
      spine.add(string)
      const tip = capsule(0.02, 0.04, cord, { outline: false })
      tip.position.copy(pts[pts.length - 1])
      spine.add(tip)
    }
  }
  if (top === 'sando') {
    // sleeveless: bare shoulders and a scooped neckline (skin over the shirt)
    for (const s of [-1, 1]) {
      const sh = ellipsoid(0.13, 1.05, 0.9, 1, mats.skin)
      sh.position.set(s * 0.29, 0.56, 0)
      spine.add(sh)
    }
    const ny = 0.6
    const chest = ellipsoid(0.15, 1.25, 0.75, 0.4, mats.skin, { outline: false })
    chest.position.set(0, ny, torsoR(ny) * 0.8 - 0.035)
    spine.add(chest)
  }

  if (cfg.topStyle === 'dress') {
    const sk = []
    for (let i = 0; i <= 20; i++) {
      const t = i / 20
      sk.push(new THREE.Vector2(0.38 + 0.26 * t * t + 0.02 * Math.sin(t * 9), 0.2 - t * 0.52))
    }
    sk.reverse()
    sk.unshift(new THREE.Vector2(0.001, sk[0].y))
    const skirtGeo = new THREE.LatheGeometry(sk, 48)
    skirtGeo.scale(1, 1, 0.85)
    skirtGeo.computeVertexNormals()
    hips.add(mesh(skirtGeo, mats.top))
  } else {
    const shortsGeo = new THREE.SphereGeometry(0.4, 48, 24, 0, Math.PI * 2, Math.PI * 0.42, Math.PI * 0.58)
    shortsGeo.scale(1.02, 0.7, 0.84)
    const shorts = mesh(shortsGeo, mats.bottom)
    shorts.position.y = 0.04
    hips.add(shorts)
  }

  const neck = pivot('neck', spine, 0, 0.72, 0)
  const neckMesh = capsule(0.13, 0.08, mats.skin, { outline: false })
  neckMesh.position.y = 0.14
  neck.add(neckMesh)

  const head = pivot('head', neck, 0, 0.1, 0)
  const hc = new THREE.Group()
  hc.position.y = 0.86
  head.add(hc)

  // Sculpted head: smooth one-piece head + hair from the signed-distance model.
  const sculpted = cfg.head === 'sculpted' ? buildSculptedHead(cfg) : null
  let meshHair = null
  let meshHairReady = null
  if (sculpted) {
    sculpted.group.scale.setScalar(0.9)
    sculpted.group.position.y = -0.05
    hc.add(sculpted.group)
    neckMesh.visible = false
    // The anime hairs are 3D meshes from the reference folder, fitted offline.
    if (MESH_HAIR_FILES[cfg.hairCut]) {
      meshHairReady = loadMeshHair(cfg.hairCut, cfg.hair)
        .then((h) => {
          if (!h) return
          meshHair = h
          sculpted.group.add(h.group)
        })
        .catch(() => {}) // no hair file: the head is still fine
    }
  }
  const classic = sculpted ? null : buildClassicHead()

  function buildClassicHead() {
  hc.add(mesh(shapeGeometry(new THREE.SphereGeometry(1, 128, 96), HEAD_R), mats.skin))

  // Mouth + blush decal
  const mouth = createMouthDecal(cfg.skin)
  const { azimuth, thetaStart, thetaLength } = MOUTH_PATCH
  const decal = new THREE.Mesh(
    shapeGeometry(new THREE.SphereGeometry(1, 64, 48, Math.PI / 2 - azimuth / 2, azimuth, thetaStart, thetaLength), HEAD_R * 1.003),
    M(new THREE.MeshPhysicalMaterial({ map: mouth.texture, transparent: true, roughness: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })),
  )
  decal.renderOrder = 1
  hc.add(decal)

  // Eyes, brows, nose, ears
  const eyes = [buildEye(1, cfg, mats), buildEye(-1, cfg, mats)]
  for (const e of eyes) hc.add(e.eye)

  const brows = eyes.map((e) => {
    const s = e.side
    const holder = new THREE.Group()
    const base = headShape(sphereDir(s * 0.38, 1.34), 1.0)
    holder.position.copy(base)
    holder.rotation.y = s * 0.38 * 0.8
    holder.rotation.x = -0.25
    const brow = mesh(browGeometry(s), mats.brow, { outline: false })
    holder.add(brow)
    hc.add(holder)
    return { holder, brow, base, side: s }
  })

  const nose = ellipsoid(0.095, 1.3, 0.9, 0.9, mats.nose, { outline: false })
  nose.position.copy(headShape(sphereDir(0, 1.9), 0.985))
  hc.add(nose)

  for (const s of [-1, 1]) {
    const ear = new THREE.Group()
    ear.position.copy(headShape(sphereDir(s * 1.56, 1.76), 0.96))
    ear.rotation.y = s * 0.25
    ear.add(ellipsoid(0.19, 0.48, 1, 0.78, mats.skin))
    const inner = ellipsoid(0.12, 0.3, 0.75, 0.5, mats.skinDark, { outline: false })
    inner.position.set(s * 0.05, -0.01, 0.02)
    ear.add(inner)
    hc.add(ear)
  }

  hc.add(buildHair(cfg.hairStyle, mats.hair))
  if (cfg.glasses) hc.add(buildGlasses(eyes, cfg, mats.glasses))
  return { eyes, brows, mouth }
  }

  const limbs = [] // skinned sleeves / trouser legs, bound once the rig is built
  // Arms
  const longSleeve = top === 'sweater' || top === 'hoodie'
  const bareArm = top === 'sando'
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    const shoulder = pivot('shoulder' + side, spine, s * 0.36, 0.56, 0)
    let upperArm = null // the short-sleeve capsule, stretched with the arm (see applyPose)
    if (!longSleeve && !bareArm) shoulder.add((upperArm = capsule(0.11, 0.2, cfg.topStyle === 'dress' ? mats.skin : mats.top)))
    if (cfg.topStyle === 'tee') {
      const cuff = ellipsoid(0.13, 1, 0.9, 1, mats.top)
      cuff.position.y = -0.06
      shoulder.add(cuff)
    }
    const elbow = pivot('elbow' + side, shoulder, 0, -0.3, 0)
    if (longSleeve) {
      // the whole sleeve is one soft tube, slightly loose at the wrist
      const sleeve = limbTube(0.55, 0.3, (t) => 0.118 - 0.02 * smoothstep(0, 0.55, t) + 0.008 * smoothstep(0.8, 1, t), mats.top)
      shoulder.add(sleeve)
      limbs.push({ mesh: sleeve, a: shoulder, b: elbow })
    } else if (bareArm) {
      // a bare arm: one smooth skin tube, slimmer than a sleeve
      const arm = limbTube(0.55, 0.3, (t) => 0.1 - 0.025 * smoothstep(0, 0.55, t), mats.skin)
      shoulder.add(arm)
      limbs.push({ mesh: arm, a: shoulder, b: elbow })
    } else {
      elbow.add(capsule(0.1, 0.15, mats.skin))
    }
    const hand = new THREE.Group()
    hand.position.y = -0.31
    hand.add(ellipsoid(0.12, 0.9, 1.05, 0.8, mats.skin))
    const thumb = ellipsoid(0.05, 1, 1.3, 1, mats.skin)
    thumb.position.set(-s * 0.02, 0.02, 0.08)
    thumb.rotation.x = 0.5
    hand.add(thumb)
    elbow.add(hand)
    // cartoon arm stretch: applyPose moves the elbow and hand down the arm
    j['arm' + side] = { elbow, hand, upperArm, elbowY: elbow.position.y, handY: hand.position.y }
  }

  // Legs
  for (const [s, side] of [[1, 'L'], [-1, 'R']]) {
    const hip = pivot('hip' + side, hips, s * 0.17, -0.04, 0)
    const knee = pivot('knee' + side, hip, 0, -0.3, 0)
    if (cfg.bottomStyle === 'pants') {
      // one trouser leg from hip to ankle: no seam at the knee
      const leg = limbTube(0.6, 0.3, (t) => 0.152 - 0.03 * smoothstep(0, 0.5, t) + 0.006 * smoothstep(0.75, 1, t), mats.bottom)
      hip.add(leg)
      limbs.push({ mesh: leg, a: hip, b: knee })
    } else {
      hip.add(capsule(0.14, 0.17, mats.bottom))
      knee.add(capsule(0.115, 0.17, mats.skin))
    }
    const ankle = pivot('ankle' + side, knee, 0, -0.3, 0)
    const shoe = ellipsoid(0.16, 0.98, 0.64, 1.42, mats.shoe)
    shoe.position.set(0, -0.02, 0.06)
    ankle.add(shoe)
    const soleGeo = new THREE.CylinderGeometry(0.145, 0.15, 0.045, 40)
    soleGeo.scale(1, 1, 1.5)
    const sole = mesh(soleGeo, mats.sole, { outline: false })
    sole.position.set(0, -0.095, 0.06)
    ankle.add(sole)
  }

  j.shoulderL.rotation.z = 0.12
  j.shoulderR.rotation.z = -0.12

  // Bind the skinned limbs in the rest pose: one bone at each pivot.
  root.updateMatrixWorld(true)
  for (const L of limbs) {
    const bones = [L.a, L.b].map((p) => {
      const bone = new THREE.Bone()
      p.add(bone)
      return bone
    })
    root.updateMatrixWorld(true)
    const skeleton = new THREE.Skeleton(bones)
    L.mesh.bind(skeleton)
    // its ink line bends with it (same skeleton)
    const ink = new THREE.SkinnedMesh(L.mesh.geometry, outlineMaterial)
    ink.frustumCulled = false
    ink.userData.inked = true
    L.mesh.add(ink)
    ink.bind(skeleton, L.mesh.bindMatrix)
  }

  // Drive the face from an expression state (see animate.js).
  let lastFace = null
  function updateFace(f) {
    lastFace = f
    if (sculpted) return sculpted.updateFace(f)
    const { eyes, brows, mouth } = classic
    const e = f.expr
    const lid = clamp(e.lid + (1 - e.lid) * f.blink, -0.15, 1)
    for (const eye of eyes) {
      eye.tilt.rotation.z = eye.side * e.tilt
      eye.upper.rotation.x = -0.6 + 2.22 * Math.sign(lid) * Math.pow(Math.abs(lid), 1.7)
      eye.lower.rotation.x = lerp(0.85, 0.25, clamp(e.squint + f.blink * 0.15, 0, 1))
      eye.ball.rotation.y = f.lookX * 0.4
      eye.ball.rotation.x = -f.lookY * 0.3
    }
    for (const b of brows) {
      b.holder.position.copy(b.base)
      b.holder.position.y += e.browY - f.blink * 0.02
      b.brow.rotation.z = -e.brow * b.side * 0.8
    }
    const talk = f.talk
    mouth.update({
      open: clamp(e.open * (talk > 0 ? 0.4 : 1) + talk * 0.75, 0, 1),
      smile: e.smile,
      width: e.width * (1 - talk * 0.12),
      round: e.round,
      blush: e.blush,
    })
  }

  function dispose() {
    root.traverse((o) => {
      o.geometry?.dispose()
      for (const m of o.userData.materials || []) m.dispose()
    })
    for (const m of disposables) {
      m.map?.dispose()
      m.dispose()
    }
    classic?.mouth.texture.dispose()
    meshHair?.dispose()
    sculpted?.dispose()
  }

  // Resolves once every part is built (the sculpted head meshes in the background,
  // and the mesh hair is read), so a render never starts without them.
  const ready = sculpted
    ? Promise.all([sculpted.ready, meshHairReady]).then(() => {
        if (lastFace) sculpted.updateFace(lastFace)
      })
    : Promise.resolve()

  // Anime style: the whole body gets the same cel shading and ink as the head.
  const untoon = sculpted && cfg.style === 'anime' ? toonify(root, { outline: 0.018 }) : null

  // A plastic chair for the "sit" action; hidden unless the pose sits (see applyPose).
  {
    const plastic = M(new THREE.MeshStandardMaterial({ color: 0xeae6dc, roughness: 0.55 }))
    const chair = new THREE.Group()
    chair.name = 'chair'
    chair.visible = false
    const part = (geo, x, y, z, rx = 0, rz = 0) => {
      const m = mesh(geo, plastic)
      m.position.set(x, y, z)
      m.rotation.set(rx, 0, rz)
      chair.add(m)
      return m
    }
    const SEAT = 0.25
    const seatGeo = new THREE.BoxGeometry(0.7, 0.05, 0.6)
    part(seatGeo, 0, SEAT, -0.1)
    part(new THREE.BoxGeometry(0.7, 0.62, 0.05), 0, SEAT + 0.33, -0.43, -0.12)
    for (const sx of [-1, 1]) {
      part(new THREE.BoxGeometry(0.05, 0.05, 0.5), sx * 0.34, SEAT + 0.22, -0.12) // arm rest
      part(new THREE.BoxGeometry(0.04, 0.22, 0.04), sx * 0.34, SEAT + 0.11, 0.1)
      for (const sz of [-0.36, 0.16]) part(new THREE.CylinderGeometry(0.025, 0.032, SEAT, 10), sx * 0.31, SEAT / 2, sz, 0, sx * -0.08)
    }
    root.add(chair)
    j.chair = chair
  }

  return { root, joints: j, updateFace, dispose: () => (dispose(), untoon?.()), ready, config: cfg }
}
