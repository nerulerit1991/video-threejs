// The sculpted head, written as signed distance functions.
// Shapes are blended with smooth unions, so the nose, cheeks, ears and lids
// flow into one surface instead of being separate parts stuck together.
// Units: the head is about 2 units tall, +z is the front, +y is up.

const { sqrt, abs, max, min, hypot, atan2, sign } = Math

// ---------- primitives ----------
export const sdSphere = (x, y, z, r) => hypot(x, y, z) - r

export function sdEllipsoid(x, y, z, a, b, c) {
  const k0 = hypot(x / a, y / b, z / c)
  const k1 = hypot(x / (a * a), y / (b * b), z / (c * c))
  if (k1 < 1e-9) return -min(a, b, c) // exact center: avoid 0 / 0
  return (k0 * (k0 - 1)) / k1
}

export function smin(a, b, k) {
  const h = max(k - abs(a - b), 0) / k
  return min(a, b) - h * h * k * 0.25
}
export const smax = (a, b, k) => -smin(-a, -b, k)

// Cone with round ends between points A and B (radii r1, r2). After Inigo Quilez.
export function sdRoundCone(px, py, pz, ax, ay, az, bx, by, bz, r1, r2) {
  const bax = bx - ax
  const bay = by - ay
  const baz = bz - az
  const l2 = bax * bax + bay * bay + baz * baz
  const rr = r1 - r2
  const a2 = l2 - rr * rr
  const il2 = 1 / l2
  const pax = px - ax
  const pay = py - ay
  const paz = pz - az
  const y = pax * bax + pay * bay + paz * baz
  const z = y - l2
  const qx = pax * l2 - bax * y
  const qy = pay * l2 - bay * y
  const qz = paz * l2 - baz * y
  const x2 = qx * qx + qy * qy + qz * qz
  const y2 = y * y * l2
  const z2 = z * z * l2
  const k = sign(rr) * rr * rr * x2
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1
}

function sdRoundRect(x, y, hw, hh, r) {
  const qx = abs(x) - hw + r
  const qy = abs(y) - hh + r
  return hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r
}

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)))
  return t * t * (3 - 2 * t)
}

// A tapered lock along a quadratic curve S → C → E, as a chain of round cones.
function makeLock(S, Cp, E, r0, r1 = 0.006, seg = 9) {
  const pts = []
  for (let i = 0; i <= seg; i++) {
    const t = i / seg
    const u = 1 - t
    const p = [0, 1, 2].map((a) => u * u * S[a] + 2 * u * t * Cp[a] + t * t * E[a])
    // full body, then a quick taper into a pointed (but rounded) tip
    const r = r1 + (r0 - r1) * Math.pow(1 - t, 0.9) * (0.85 + 0.45 * Math.sin(Math.PI * t))
    pts.push({ p, r })
  }
  // bounding sphere for a cheap early-out
  const c = [0, 1, 2].map((a) => pts.reduce((s, q) => s + q.p[a], 0) / pts.length)
  const br = Math.max(...pts.map((q) => Math.hypot(q.p[0] - c[0], q.p[1] - c[1], q.p[2] - c[2]) + q.r))
  return { pts, c, br }
}

function sdLock(L, x, y, z, k) {
  const out = hypot(x - L.c[0], y - L.c[1], z - L.c[2]) - L.br
  if (out > k + 0.05) return out
  let d = Infinity
  for (let i = 0; i < L.pts.length - 1; i++) {
    const a = L.pts[i]
    const b = L.pts[i + 1]
    d = min(d, sdRoundCone(x, y, z, a.p[0], a.p[1], a.p[2], b.p[0], b.p[1], b.p[2], a.r, b.r))
  }
  return d
}

// ---------- the character ----------
// Look of the sculpt: 'memoji' (round toy) or 'anime' (small nose, straight bangs).
let STYLE = 'memoji'
// 'drawn': same head, but a smooth face (eyes, nose and mouth are a 2D drawing, see face2d.js).
export function setStyle(style) {
  STYLE = style === 'anime' || style === 'drawn' ? style : 'memoji'
}

// The hairs that are 3D meshes from the reference folder (see hairmesh.js and
// haircuts.js). They replace the sculpted hair, so hair() adds nothing for them.
import { MESH_HAIR_CUTS } from './haircuts.js'
export { MESH_HAIR_CUTS }
// Hairstyle of the drawn character: 'messy' (default), 'swept', 'spiky', 'buzz'.
export const HAIR_CUTS = ['messy', 'swept', 'spiky', 'buzz', ...MESH_HAIR_CUTS]
let CUT = 'messy'
export function setHairCut(cut) {
  CUT = HAIR_CUTS.includes(cut) ? cut : 'messy'
}
export const hairCut = () => CUT

// Face shape of the jaw and cheeks: 'default', 'square', 'oval', 'diamond'.
export const FACE_SHAPES = ['default', 'square', 'oval', 'diamond']
let SHAPE = 'default'
export function setFaceShape(shape) {
  SHAPE = FACE_SHAPES.includes(shape) ? shape : 'default'
}

function sdRoundBox(x, y, z, hx, hy, hz, r) {
  const qx = abs(x) - hx + r
  const qy = abs(y) - hy + r
  const qz = abs(z) - hz + r
  return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, max(qy, qz)), 0) - r
}

// The lower face (jaw, cheeks, chin) of the drawn head, by face shape.
function lowerFace(d, x, y, z) {
  const ax = abs(x)
  if (SHAPE === 'square') {
    // a broad jaw with corners and a wide, flat chin
    d = smin(d, sdEllipsoid(x, y + 0.3, z - 0.02, 0.97, 0.6, 0.84), 0.3)
    d = smin(d, sdRoundBox(x, y + 0.52, z - 0.1, 0.86, 0.38, 0.62, 0.2), 0.12)
    return smin(d, sdEllipsoid(x, y + 0.76, z - 0.22, 0.64, 0.24, 0.5), 0.16)
  }
  if (SHAPE === 'oval') {
    // narrower and longer: slim cheeks, a lower, softly rounded chin
    d = smin(d, sdEllipsoid(x, y + 0.4, z - 0.04, 0.82, 0.7, 0.82), 0.3)
    d = smin(d, sdSphere(ax - 0.44, y + 0.46, z - 0.28, 0.36), 0.3)
    return smin(d, sdEllipsoid(x, y + 0.88, z - 0.2, 0.36, 0.26, 0.44), 0.28)
  }
  if (SHAPE === 'diamond') {
    // wide, high cheekbones; a narrow jaw that tapers to a pointed chin
    d = smin(d, sdEllipsoid(x, y + 0.32, z - 0.02, 0.84, 0.6, 0.82), 0.3)
    d = smin(d, sdSphere(ax - 0.64, y + 0.1, z - 0.2, 0.4), 0.22)
    return smin(d, sdRoundCone(x, y, z, 0, -0.48, 0.3, 0, -0.98, 0.36, 0.3, 0.07), 0.18)
  }
  // default: wide and soft, cheeks full and low at the sides, a short rounded chin
  d = smin(d, sdEllipsoid(x, y + 0.3, z - 0.02, 0.95, 0.6, 0.84), 0.3)
  d = smin(d, sdSphere(ax - 0.52, y + 0.42, z - 0.28, 0.42), 0.32)
  return smin(d, sdEllipsoid(x, y + 0.66, z - 0.26, 0.42, 0.26, 0.5), 0.3)
}

export const EYE = { x: 0.35, y: -0.04, z: 0.73, r: 0.205 }
// Ears of the drawn character, and the room the hair leaves around them.
export const EAR = { x: 1.07, y: -0.16, z: -0.02 }
const earGap = (x, y, z) => sdEllipsoid(abs(x) - EAR.x - 0.02, y - EAR.y - 0.02, z - EAR.z, 0.3, 0.42, 0.34)
export const LIDS = { up: 0.86, low: -0.44 } // lid edge height, as a fraction of the eye radius
export const GLASSES = { x: 0.37, y: -0.04, z: 1.0, hw: 0.28, hh: 0.23, r: 0.19, tilt: 0.22, ring: 0.017 }

// The mouth opening for open = 0 (lips together: a thin smiling crease)
// … 1 (the big "D" grin). The upper lip stays put; the jaw drops.
export function mouthCavity(x, y, z, open = 1) {
  const h = 0.024 + 0.146 * open // half-height of the opening
  const w = 0.34 + 0.08 * open // half-width
  // bend the opening along the smile so even closed lips curve up at the corners
  const yb = y - (0.7 - 0.2 * open) * x * x
  let c = sdEllipsoid(x, yb + 0.45 + 0.3 * h, z - 0.78, w, h, 0.3)
  // flat-ish upper lip that curves up at the corners
  c = smax(c, y + 0.45 - 0.85 * x * x, 0.01 + 0.02 * open)
  return c
}

// open: how far the mouth is open, 0 (lips together) … 1 (full grin).
export function skin(x, y, z, open = 1) {
  const ax = abs(x)
  // skull + face + jaw
  let d = sdEllipsoid(x, y - 0.16, z + 0.04, 0.97, 1.05, 0.94)
  if (STYLE === 'drawn') {
    // chibi anime face: wide and soft, cheeks full and low at the sides,
    // a short rounded chin, and a fairly flat front for the drawn features
    d = lowerFace(d, x, y, z)
  } else {
  d = smin(d, sdEllipsoid(x, y + 0.3, z - 0.1, 0.86, 0.62, 0.8), 0.3)
  // full cheeks (pushed up by the smile) and a soft chin
  d = smin(d, sdSphere(ax - 0.47, y + 0.36, z - 0.44, 0.4), 0.3)
  d = smin(d, sdSphere(x, y + 0.74, z - 0.4, 0.28), 0.28)
  // muzzle: the full, rounded area around the mouth
  d = smin(d, sdEllipsoid(x, y + 0.47, z - 0.55, 0.44, 0.3, 0.37), 0.25)
  }
  // neck
  d = smin(d, sdRoundCone(x, y, z, 0, -0.7, -0.12, 0, -1.2, -0.12, 0.17, 0.18), 0.3)
  // ears with a hollow
  if (STYLE === 'drawn') {
    // chibi ears: round, sticking out at eye level past the wide cheeks
    // (the hair is cut away around them, see EAR_GAP)
    const ex = ax - EAR.x
    const ey = y - EAR.y
    const ez = z - EAR.z
    // tilt the ear outward: lean its top away from the head
    const tx = ex * 0.92 - ey * 0.4
    const ty = ex * 0.4 + ey * 0.92
    let ear = sdEllipsoid(tx, ty, ez, 0.15, 0.33, 0.23)
    ear = smax(ear, -sdEllipsoid(tx - 0.11, ty + 0.01, ez - 0.05, 0.09, 0.22, 0.13), 0.05)
    d = smin(d, ear, 0.08)
  } else {
  let ear = sdEllipsoid(ax - 0.96, y + 0.12, z + 0.02, 0.16, 0.31, 0.23)
  ear = smax(ear, -sdEllipsoid(ax - 1.07, y + 0.13, z - 0.03, 0.09, 0.19, 0.13), 0.05)
  d = smin(d, ear, 0.1)
  }
  if (STYLE === 'drawn') {
    // only a hint of a nose; the features are drawn on
    return smin(d, sdEllipsoid(x, y + 0.22, z - 0.93, 0.07, 0.06, 0.06), 0.09)
  }
  if (STYLE === 'anime') {
    // anime: just a small soft point of a nose
    d = smin(d, sdEllipsoid(x, y + 0.2, z - 0.9, 0.06, 0.05, 0.07), 0.07)
  } else {
  // nose: soft bridge into a round tip, with nostrils
  let nose = sdEllipsoid(x, y + 0.25, z - 0.97, 0.19, 0.16, 0.15)
  nose = smin(nose, sdRoundCone(x, y, z, 0, 0.08, 0.86, 0, -0.2, 0.98, 0.045, 0.08), 0.12)
  nose = smax(nose, -sdSphere(ax - 0.075, y + 0.34, z - 0.99, 0.038), 0.035)
  d = smin(d, nose, 0.12)
  }
  // eye sockets and lids (shells around the eyeball, blended into the face)
  const ex = ax - EYE.x
  const ey = y - EYE.y
  const ez = z - EYE.z
  d = smax(d, -sdSphere(ex, ey, ez, EYE.r + 0.02), 0.06)
  const shell = max(sdSphere(ex, ey, ez, EYE.r + 0.05), -sdSphere(ex, ey, ez, EYE.r + 0.008))
  const upper = max(shell, EYE.r * LIDS.up - ey)
  const lower = max(shell, ey - EYE.r * LIDS.low)
  d = smin(d, min(upper, lower), 0.035)
  // mouth
  d = smax(d, -mouthCavity(x, y, z, open), 0.012 + 0.023 * open)
  return d
}

// Hairline height by angle from the front (0) to the back (pi).
function hairline(a) {
  const pts = [[0, 0.86], [0.55, 0.8], [0.95, 0.45], [1.3, 0.06], [1.6, 0.13], [2.2, -0.15], [Math.PI, -0.42]]
  const t = abs(a)
  for (let i = 1; i < pts.length; i++) {
    if (t <= pts[i][0]) {
      const [x0, y0] = pts[i - 1]
      const [x1, y1] = pts[i]
      return y0 + (y1 - y0) * smooth(0, 1, (t - x0) / (x1 - x0))
    }
  }
  return pts[pts.length - 1][1]
}

// Memoji-style quiff: a few big locks that rise from the front hairline,
// sweep up and back, and end in points that flick up and to one side.
const LOCKS = [
  // front locks: rise off the hairline (well above the brows, leaving a forehead),
  // then sweep up and over to the character's left (+x)
  makeLock([-0.05, 0.85, 0.52], [-0.12, 1.45, 0.5], [0.45, 1.72, 0.1], 0.24),
  makeLock([0.35, 0.82, 0.46], [0.32, 1.35, 0.44], [0.85, 1.48, -0.05], 0.21),
  makeLock([-0.45, 0.78, 0.4], [-0.55, 1.4, 0.36], [0.0, 1.7, -0.1], 0.22),
  makeLock([-0.72, 0.5, 0.25], [-0.88, 1.12, 0.2], [-0.45, 1.5, -0.3], 0.19),
  makeLock([0.7, 0.5, 0.3], [0.85, 1.05, 0.25], [1.0, 1.22, -0.25], 0.18),
  // crown, swept back
  makeLock([0.0, 1.12, 0.15], [0.1, 1.52, -0.15], [0.45, 1.5, -0.55], 0.22),
  makeLock([-0.45, 1.06, 0.05], [-0.5, 1.42, -0.25], [-0.2, 1.44, -0.6], 0.2),
]
for (let i = 0; i < 5; i++) {
  const u = (i / 4) * 2 - 1
  LOCKS.push(makeLock([0.42 * u, 1.06, -0.05], [0.6 * u, 1.05, -0.6], [0.7 * u, 0.45, -0.95], 0.2))
}

// Anime: a full helmet of straight hair, bangs hanging over the forehead in
// pointed strands, long locks framing the face, and a fuller back down to the nape.
const ANIME_LOCKS = []
{
  // bangs: from the crown, over the forehead, tips at brow/eye level
  const bangs = [
    // x at the tip, tip height, thickness
    [-0.66, 0.22, 0.17], [-0.42, 0.12, 0.19], [-0.17, 0.3, 0.17], [0.0, -0.02, 0.15],
    [0.16, 0.28, 0.17], [0.4, 0.1, 0.19], [0.64, 0.24, 0.17],
  ]
  for (const [tx, ty, r] of bangs) {
    const zTip = 0.94 * Math.sqrt(Math.max(0.05, 1 - (tx / 1.0) ** 2)) + 0.05
    ANIME_LOCKS.push(makeLock([tx * 0.4, 1.15, 0.45], [tx * 0.95, 0.95, zTip + 0.12], [tx, ty, zTip], r, 0.008, 10))
  }
  // side locks framing the face, down past the cheeks
  for (const s of [-1, 1]) {
    ANIME_LOCKS.push(makeLock([s * 0.75, 0.75, 0.45], [s * 1.02, 0.2, 0.42], [s * 0.98, -0.72, 0.36], 0.17, 0.01, 12))
    ANIME_LOCKS.push(makeLock([s * 0.88, 0.7, 0.1], [s * 1.12, 0.0, 0.1], [s * 1.06, -0.62, 0.02], 0.19, 0.01, 12))
  }
  // back: a ring of locks falling to the nape
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.38 + (i / 6) * 1.24) // around the back
    const sx = Math.sin(a)
    const sz = Math.cos(a)
    ANIME_LOCKS.push(makeLock([sx * 0.5, 1.15, sz * 0.5], [sx * 1.06, 0.5, sz * 1.06], [sx * 0.8, -0.5, sz * 0.8], 0.22, 0.01, 12))
  }
  // a few points on the crown
  ANIME_LOCKS.push(makeLock([0.0, 1.15, 0.1], [0.05, 1.42, -0.2], [0.15, 1.38, -0.5], 0.2))
  ANIME_LOCKS.push(makeLock([-0.3, 1.12, 0.0], [-0.35, 1.38, -0.3], [-0.25, 1.3, -0.62], 0.18))
}

// Messy chibi hair (the 'drawn' style): full and round, pointed bangs over the
// forehead (a longer clump between the eyes), side locks flicking out at the
// cheeks, spiky tufts poking out at the sides, layered back, a curl on top.
const MESSY_LOCKS = []
{
  // face surface (front) at (x, y), so bangs sit just in front of it
  const zFace = (x, y) => 0.94 * Math.sqrt(Math.max(0.04, 1 - (x / 0.97) ** 2 - ((y - 0.16) / 1.05) ** 2)) - 0.04
  // bangs: a few chunky clumps that sweep a little sideways, pointed tips of
  // different lengths, a longer one hanging between the eyes. [tip x, tip y, thickness, sweep]
  const bangs = [
    [-0.72, 0.06, 0.2, -0.12], [-0.43, -0.06, 0.22, -0.1], [-0.1, -0.2, 0.22, 0.08],
    [0.17, 0.0, 0.2, 0.12], [0.44, -0.09, 0.22, 0.12], [0.73, 0.05, 0.19, 0.14],
  ]
  for (const [tx, ty, r, sw] of bangs) {
    const tz = zFace(tx, ty) + 0.08
    const cx = tx - sw * 0.8
    MESSY_LOCKS.push(makeLock([tx * 0.3 - sw * 2, 1.2, 0.4], [cx, 0.66, zFace(cx, 0.66) + 0.3], [tx, ty, tz], r, 0.008, 12))
  }
  for (const s of [-1, 1]) {
    // side locks in front of the ears, ending in an outward flick at the cheeks
    MESSY_LOCKS.push(makeLock([s * 0.78, 0.78, 0.38], [s * 1.12, 0.1, 0.46], [s * 1.04, -0.42, 0.56], 0.16, 0.008, 12))
    MESSY_LOCKS.push(makeLock([s * 0.92, 0.7, 0.05], [s * 1.24, 0.05, 0.12], [s * 1.26, -0.36, 0.18], 0.17, 0.008, 12))
    // spiky tufts poking out at the sides
    MESSY_LOCKS.push(makeLock([s * 0.85, 0.75, -0.15], [s * 1.28, 0.62, -0.12], [s * 1.5, 0.74, -0.05], 0.15, 0.006, 10))
    MESSY_LOCKS.push(makeLock([s * 0.9, 0.35, -0.35], [s * 1.3, 0.22, -0.36], [s * 1.44, 0.3, -0.28], 0.15, 0.006, 10))
    // big front-top clumps that give the round silhouette
    MESSY_LOCKS.push(makeLock([s * 0.2, 1.25, 0.2], [s * 0.95, 1.2, 0.35], [s * 1.18, 0.75, 0.42], 0.22, 0.008, 11))
  }
  // back: layered locks down to the nape, flicking out a little
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * (0.42 + (i / 7) * 1.16)
    const sx = Math.sin(a)
    const sz = Math.cos(a)
    const len = i % 2 ? -0.38 : -0.5
    MESSY_LOCKS.push(makeLock([sx * 0.45, 1.2, sz * 0.45], [sx * 1.18, 0.55, sz * 1.18], [sx * 1.12, len, sz * 1.1], 0.23, 0.008, 12))
  }
  // the curl sticking up on top
  MESSY_LOCKS.push(makeLock([-0.05, 1.32, 0.05], [0.05, 1.72, 0.05], [0.32, 1.6, -0.05], 0.065, 0.006, 12))
}

// front of the face at (x, y), for placing bangs just in front of it
const zFront = (x, y) => 0.94 * Math.sqrt(Math.max(0.04, 1 - (x / 0.97) ** 2 - ((y - 0.16) / 1.05) ** 2)) - 0.04

// Side-swept: parted on his right, long bangs sweeping across the forehead to
// the other side (one long clump between the eyes), smooth sides over the ears,
// a soft rounded back.
const SWEPT_LOCKS = []
{
  const part = 0.36
  // bangs from the part, sweeping left: [tip x, tip y, thickness]
  for (const [tx, ty, r, k] of [[-0.06, -0.22, 0.24, 0], [-0.36, -0.1, 0.24, 1], [-0.64, 0.0, 0.23, 2], [-0.88, 0.08, 0.2, 3], [-1.0, 0.18, 0.17, 4]]) {
    // the lock leaves the part going sideways, then falls: a diagonal sweep
    const sx = part - 0.1 - k * 0.12
    const cx = sx - 0.25 - k * 0.12
    SWEPT_LOCKS.push(makeLock([sx, 1.18, zFront(sx, 1.0) - 0.15], [cx, 0.92, zFront(cx, 0.92) + 0.3], [tx, ty, zFront(tx, ty) + 0.09], r, 0.008, 14))
  }
  // a couple falling the short way, to the right of the part
  SWEPT_LOCKS.push(makeLock([part, 1.2, zFront(part, 1.0) - 0.1], [0.3, 0.85, zFront(0.3, 0.85) + 0.3], [0.22, -0.06, zFront(0.22, -0.06) + 0.1], 0.22, 0.008, 12))
  SWEPT_LOCKS.push(makeLock([part + 0.05, 1.22, 0.32], [0.62, 0.85, zFront(0.62, 0.85) + 0.28], [0.56, 0.0, zFront(0.56, 0.0) + 0.1], 0.19, 0.008, 12))
  SWEPT_LOCKS.push(makeLock([part + 0.1, 1.2, 0.25], [0.88, 0.8, zFront(0.88, 0.8) + 0.24], [0.85, 0.12, zFront(0.85, 0.12) + 0.12], 0.17, 0.008, 12))
  // volume over the crown, combed back from the part
  SWEPT_LOCKS.push(makeLock([part - 0.1, 1.2, 0.45], [-0.25, 1.32, 0.1], [-0.8, 0.98, -0.45], 0.26, 0.02, 12))
  SWEPT_LOCKS.push(makeLock([part + 0.05, 1.2, 0.4], [0.62, 1.22, 0.0], [0.92, 0.85, -0.5], 0.24, 0.02, 12))
  for (const s of [-1, 1]) {
    // sideburn locks in front of the ears and locks over the ears, pointed ends
    SWEPT_LOCKS.push(makeLock([s * 0.72, 0.85, 0.42], [s * 1.08, 0.3, 0.5], [s * 0.98, -0.3, 0.58], 0.15, 0.008, 12))
    SWEPT_LOCKS.push(makeLock([s * 0.85, 0.9, 0.05], [s * 1.18, 0.3, 0.12], [s * 1.12, -0.32, 0.16], 0.18, 0.008, 12))
    SWEPT_LOCKS.push(makeLock([s * 0.8, 0.9, -0.3], [s * 1.15, 0.3, -0.34], [s * 1.08, -0.28, -0.3], 0.18, 0.008, 12))
  }
  for (let i = 0; i < 7; i++) {
    const a = Math.PI * (0.55 + (i / 6) * 0.9)
    const sx = Math.sin(a)
    const sz = Math.cos(a)
    SWEPT_LOCKS.push(makeLock([sx * 0.4, 1.2, sz * 0.4], [sx * 1.15, 0.5, sz * 1.15], [sx * 1.0, i % 2 ? -0.38 : -0.48, sz * 0.98], 0.24, 0.01, 12))
  }
}

// Spiky: big wild spikes all around (up, out to the sides and back) and short
// pointed bangs over the forehead.
const SPIKY_LOCKS = []
{
  for (const [tx, ty, sw] of [[-0.7, 0.12, -0.16], [-0.38, -0.04, -0.1], [-0.04, 0.06, 0.04], [0.3, -0.06, 0.1], [0.66, 0.1, 0.16]]) {
    const cx = tx - sw
    SPIKY_LOCKS.push(makeLock([tx * 0.35, 1.2, 0.4], [cx, 0.72, zFront(cx, 0.72) + 0.32], [tx + sw * 0.6, ty, zFront(tx, ty) + 0.12], 0.25, 0.006, 12))
  }
  const c = [0, 0.24, -0.02]
  // [azimuth (0 = front), elevation, length]
  const spikes = []
  for (const [el, n, len, skip] of [[1.3, 3, 1.3, 0], [0.8, 7, 1.3, 0.8], [0.3, 7, 1.26, 1.15], [-0.15, 5, 1.18, 1.5]]) {
    for (let i = 0; i < n; i++) {
      const az = -Math.PI + ((i + 0.5) / n) * Math.PI * 2 + el * 0.7
      if (Math.abs(Math.atan2(Math.sin(az), Math.cos(az))) < skip) continue // keep the face clear
      spikes.push([az, el + Math.sin(i * 2.3) * 0.12, len + Math.sin(i * 1.7) * 0.04])
    }
  }
  spikes.forEach(([az, el, len], i) => {
    const d = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]
    // sideways direction around the head; spikes alternate which way they swirl
    const side = [Math.cos(az), 0, -Math.sin(az)]
    const sw = (i % 2 ? 1 : -1) * (0.12 + 0.04 * Math.sin(i * 1.3))
    // curl: low side spikes flick up strongly, top ones bend back a little
    const curl = 0.22 * (1 - Math.max(0, el) / 1.4) + 0.05
    const at = (k, up = 0, s = 0) => [c[0] + d[0] * k + side[0] * s, c[1] + d[1] * k + up, c[2] + d[2] * k + side[2] * s]
    SPIKY_LOCKS.push(makeLock(at(0.5), at(1.0, -0.05, sw * 0.3), at(len - 0.05, curl, sw), 0.3, 0.006, 12))
  })

  // Short spikes all along the outline (the user's zigzag sketch): find where
  // the hair above ends in each direction and poke a small pointed spike out
  // of it, so the silhouette reads as a jagged edge, not a round blob.
  const big = SPIKY_LOCKS.slice()
  const roughHair = (x, y, z) => {
    let d = sdEllipsoid(x, y - 0.24, z + 0.02, 1.06, 1.1, 1.06)
    for (const L of big) d = min(d, sdLock(L, x, y, z, 0.05))
    return d
  }
  const outline = (d) => {
    let k = 2.1
    while (k > 0.6 && roughHair(c[0] + d[0] * k, c[1] + d[1] * k, c[2] + d[2] * k) > 0) k -= 0.02
    return k
  }
  // [elevation, count, face gap (azimuth kept clear in front)]
  for (const [el0, n, skip] of [[1.45, 4, 0], [1.1, 10, 0.5], [0.75, 14, 0.75], [0.4, 14, 1.0], [0.05, 12, 1.25], [-0.25, 9, 1.4]]) {
    for (let i = 0; i < n; i++) {
      const az = -Math.PI + ((i + 0.5) / n) * Math.PI * 2 + el0 * 1.3
      if (Math.abs(Math.atan2(Math.sin(az), Math.cos(az))) < skip) continue
      const el = el0 + Math.sin(i * 3.1 + el0 * 5) * 0.07
      const d = [Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)]
      const k = outline(d)
      if (k < 0.9) continue
      // short: about a third of the big spikes, flicking up a touch at the sides
      const len = 0.16 + 0.04 * Math.sin(i * 2.7 + el0 * 4)
      const up = 0.05 * (1 - Math.max(0, el) / 1.5)
      const p = (kk, u = 0) => [c[0] + d[0] * kk, c[1] + d[1] * kk + u, c[2] + d[2] * kk]
      SPIKY_LOCKS.push(makeLock(p(k - 0.14), p(k + len * 0.45, up * 0.4), p(k + len, up), 0.09, 0.005, 6))
    }
  }
}

// Buzz cut: a short close-cropped cap that follows the skull, crisp hairline
// with short sideburns.
function buzzHairline(a) {
  const t = abs(a)
  // [angle, height]: forehead, temples, sideburn, above the ear, nape
  const K = [[0, 0.64], [0.62, 0.5], [1.12, -0.06], [1.32, -0.06], [1.55, 0.22], [2.1, 0.12], [Math.PI, -0.42]]
  for (let i = 0; i < K.length - 1; i++) {
    if (t <= K[i + 1][0]) {
      const u = (t - K[i][0]) / (K[i + 1][0] - K[i][0])
      const w = u * u * (3 - 2 * u)
      return K[i][1] + (K[i + 1][1] - K[i][1]) * w
    }
  }
  return K[K.length - 1][1]
}

function animeHairline(a) {
  // the bangs cover the forehead; the cap itself stops at the temples and nape
  const t = abs(a)
  return 0.55 + (-0.5 - 0.55) * smooth(0.6, 2.6, t)
}

// The back of the head down to the nape: a layer of hair just outside the
// skin. The cap and the back locks stop halfway down the back of the skull,
// and their tips ended just under the skin there (dark spots through the skin,
// bare skin below). Behind the ears only (the ears and the face stay clear);
// the hairline dips lowest at the middle of the nape.
const NAPE = { from: 1.95, full: 2.35, low: -0.7, high: -0.3, thick: 0.055 }
function napeHair(x, y, z, a) {
  const t = abs(a)
  if (t < NAPE.from - 0.15 || y > 0.45 || y < NAPE.low - 0.15) return Infinity
  const shell = skin(x, y, z) - NAPE.thick
  const line = NAPE.high + (NAPE.low - NAPE.high) * smooth(NAPE.from, Math.PI, t) // the nape hairline
  const side = (NAPE.from - t) * 1.05 // fades in behind the ears
  return smax(smax(shell, line - y, 0.05), side, 0.08)
}

function drawnLocks() {
  return CUT === 'swept' ? SWEPT_LOCKS : CUT === 'spiky' ? SPIKY_LOCKS : CUT === 'buzz' ? [] : MESSY_LOCKS
}

export function hair(x, y, z) {
  if (MESH_HAIR_CUTS.includes(CUT)) return Infinity // the mesh hair covers the head
  const a = atan2(x, z)
  if (STYLE === 'drawn') {
    if (CUT === 'buzz') {
      // a thin shell over the skull, cut at the hairline
      const shell = sdEllipsoid(x, y - 0.17, z + 0.04, 1.015, 1.09, 0.985)
      return smax(smax(shell, buzzHairline(a) - y, 0.025), -earGap(x, y, z), 0.04)
    }
    // full round helmet; the bangs and side locks cover the face edge
    const spiky = CUT === 'spiky'
    let cap = spiky ? sdEllipsoid(x, y - 0.24, z + 0.02, 1.06, 1.1, 1.06) : sdEllipsoid(x, y - 0.24, z + 0.02, 1.07, 1.12, 1.07)
    cap = smax(cap, 0.5 + (-0.45 - 0.5) * smooth(0.7, 2.5, abs(a)) - y, 0.1)
    let locks = Infinity
    for (const L of drawnLocks()) locks = smin(locks, sdLock(L, x, y, z, 0.05), 0.05)
    // leave the ears showing
    return smax(smin(smin(cap, locks, 0.08), napeHair(x, y, z, a), 0.06), -earGap(x, y, z), 0.06)
  }
  if (STYLE === 'anime') {
    let cap = sdEllipsoid(x, y - 0.2, z + 0.02, 1.05, 1.13, 1.06)
    cap = smax(cap, animeHairline(a) - y, 0.1)
    let locks = Infinity
    for (const L of ANIME_LOCKS) locks = smin(locks, sdLock(L, x, y, z, 0.05), 0.05)
    return smin(cap, locks, 0.1)
  }
  let cap = sdEllipsoid(x, y - 0.17, z + 0.04, 1.0, 1.13, 1.02)
  cap = smax(cap, hairline(a) - y, 0.07)
  // locks stay distinct from each other, but flow smoothly out of the cap
  let locks = Infinity
  for (const L of LOCKS) locks = smin(locks, sdLock(L, x, y, z, 0.09), 0.09)
  return smin(cap, locks, 0.16)
}

// Strand direction on the hair surface at (x, y, z) with normal n: along the
// nearest lock where there is one, otherwise combed back and down.
export function hairFlow(x, y, z, nx, ny, nz) {
  let tx = 0
  let ty = -0.55
  let tz = -1
  let best = Infinity
  let dx = 0
  let dy = 0
  let dz = 0
  for (const L of STYLE === 'anime' ? ANIME_LOCKS : STYLE === 'drawn' ? drawnLocks() : LOCKS) {
    if (hypot(x - L.c[0], y - L.c[1], z - L.c[2]) - L.br > 0.25) continue
    for (let i = 0; i < L.pts.length - 1; i++) {
      const a = L.pts[i]
      const b = L.pts[i + 1]
      const ex = b.p[0] - a.p[0]
      const ey = b.p[1] - a.p[1]
      const ez = b.p[2] - a.p[2]
      const l2 = ex * ex + ey * ey + ez * ez
      const t = Math.min(1, Math.max(0, ((x - a.p[0]) * ex + (y - a.p[1]) * ey + (z - a.p[2]) * ez) / l2))
      const d = hypot(x - a.p[0] - ex * t, y - a.p[1] - ey * t, z - a.p[2] - ez * t) - (a.r + (b.r - a.r) * t)
      if (d < best) {
        best = d
        const l = Math.sqrt(l2)
        dx = ex / l
        dy = ey / l
        dz = ez / l
      }
    }
  }
  const w = Math.exp(-Math.max(best, 0) / 0.06)
  tx += (dx - tx) * w
  ty += (dy - ty) * w
  tz += (dz - tz) * w
  // keep it in the surface
  const dn = tx * nx + ty * ny + tz * nz
  tx -= nx * dn
  ty -= ny * dn
  tz -= nz * dn
  const l = hypot(tx, ty, tz) || 1
  return [tx / l, ty / l, tz / l]
}

export const BROW_CENTER = [0.35, 0.42, 0.8]

export function brows(x, y, z) {
  const ax = abs(x)
  const a = sdRoundCone(ax, y, z, 0.16, 0.41, 0.86, 0.35, 0.45, 0.8, 0.028, 0.03)
  const b = sdRoundCone(ax, y, z, 0.35, 0.45, 0.8, 0.56, 0.38, 0.67, 0.03, 0.018)
  return smin(a, b, 0.03)
}

export function teeth(x, y, z) {
  // upper teeth: a rounded bar bent to follow the jaw
  const zz = z - 0.78 + 0.95 * x * x
  const yy = y + 0.475 - 0.85 * x * x
  const qx = abs(x) - 0.27
  const qy = abs(yy) - 0.022
  const qz = abs(zz) - 0.05
  return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - 0.02
}

export function tongue(x, y, z) {
  return sdEllipsoid(x, y + 0.66, z - 0.66, 0.24, 0.07, 0.14)
}

export function glasses(x, y, z) {
  const G = GLASSES
  const ax = abs(x)
  // each lens frame is tilted to follow the face
  const lx = ax - G.x
  const lz = z - G.z
  const c = Math.cos(G.tilt)
  const s = Math.sin(G.tilt)
  const rx = lx * c - lz * s
  const rz = lx * s + lz * c
  const ry = y - G.y
  const ring = abs(sdRoundRect(rx, ry, G.hw, G.hh, G.r)) - G.ring
  const depth = abs(rz) - 0.014
  let d = hypot(max(ring, 0), max(depth, 0)) + min(max(ring, depth), 0) - 0.012
  // bridge and arms
  d = min(d, sdRoundCone(ax, y, z, 0, 0.06, 1.05, 0.12, 0.05, 1.03, 0.022, 0.022))
  d = min(d, sdRoundCone(ax, y, z, G.x + G.hw * c - 0.02, 0.04, G.z - G.hw * s, 0.92, 0.05, 0.02, 0.02, 0.018))
  return d
}

// Everything at once, for ambient occlusion.
// Conical hat (see hat.js): rim height, apex height above the rim, rim radius.
// It rests on the crown of the hair cap.
export const HAT = { y0: 0.54, H: 0.85, R: 1.75 }

// Height of the hat's inner surface above the point (x, z).
export const hatSurfaceY = (x, z) => HAT.y0 + HAT.H * (1 - Math.hypot(x, z) / HAT.R)

// Hair pressed under the hat: anything above the hat's inner surface is cut away.
export function hairUnderHat(x, y, z) {
  if (MESH_HAIR_CUTS.includes(CUT)) return Infinity
  return smax(hair(x, y, z), y - hatSurfaceY(x, z) + 0.025, 0.04)
}

// Baseball cap: a dome crown over the hair, its band at y = edge, brim in front.
export const CAP = { cy: 0.3, rx: 1.17, ry: 1.13, rz: 1.17, edge: 0.45 }
// Hair kept only inside the crown or below its band (the rest is under the cap).
export function hairUnderCap(x, y, z) {
  if (MESH_HAIR_CUTS.includes(CUT)) return Infinity
  const inside = sdEllipsoid(x, y - CAP.cy, z, CAP.rx - 0.05, CAP.ry - 0.05, CAP.rz - 0.05)
  return smax(hair(x, y, z), min(inside, y - CAP.edge), 0.03)
}

export function scene(x, y, z, withGlasses, open = 1) {
  let d = min(skin(x, y, z, open), hair(x, y, z), brows(x, y, z))
  d = min(d, sdSphere(abs(x) - EYE.x, y - EYE.y, z - EYE.z, EYE.r))
  if (withGlasses) d = min(d, glasses(x, y, z))
  return d
}

// Per-vertex color tints (multiplied with the material color).
export function skinTint(x, y, z, open = 1) {
  if (STYLE === 'drawn') {
    // the blush is drawn; just the warm ears
    const ax = abs(x)
    const earGlow = smooth(0.75, 0.95, ax) * smooth(0.25, -0.1, abs(y + 0.1))
    return [1, 1 - 0.05 * earGlow, 1 - 0.06 * earGlow]
  }
  const m = mouthCavity(x, y, z, open)
  const inside = smooth(0.012 + 0.018 * open, 0.0, m) // inside the mouth: dark red
  const lip = smooth(0.08, 0.02, m) * (1 - inside) * smooth(-0.9, -0.62, y) // rosy lips
  const ax = abs(x)
  const blush = (STYLE === 'anime' ? 2.4 : 1) * Math.exp(-((ax - 0.5) ** 2 + (y + 0.22) ** 2) / 0.03) * smooth(0.2, 0.6, z)
  const earGlow = smooth(0.75, 0.95, ax) * smooth(0.25, -0.1, abs(y + 0.1))
  let r = 1 - 0.0 * blush
  let g = 1 - 0.1 * blush - 0.14 * lip - 0.05 * earGlow
  let b = 1 - 0.1 * blush - 0.12 * lip - 0.06 * earGlow
  r = r * (1 - inside) + 0.26 * inside
  g = g * (1 - inside) + 0.05 * inside
  b = b * (1 - inside) + 0.07 * inside
  return [r, g, b]
}

// ---------- facial hair ----------
// Both are a layer on the skin (so they follow the face shape), cut to a region.
const mouthY = () => (STYLE === 'drawn' ? -0.53 : -0.47)

// Distance to the skin, corrected near the surface: the blended shapes give a
// value that runs ahead of the true distance, which made layers too thick.
function skinDist(x, y, z) {
  const s = skin(x, y, z, 0)
  if (abs(s) > 0.25) return s
  const e = 0.004
  const gx = skin(x + e, y, z, 0) - s
  const gy = skin(x, y + e, z, 0) - s
  const gz = skin(x, y, z + e, 0) - s
  const g = hypot(gx, gy, gz) / e
  return g > 0.2 ? s / g : s
}

// Full beard: along the jaw and chin, up the cheeks to sideburns in front of
// the ears, open round the mouth.
export function beard(x, y, z) {
  const s = skinDist(x, y, z)
  if (s > 0.12) return s - 0.05 // far from the face: no need for the rest
  const ax = abs(x)
  const my = mouthY()
  // a jawline beard: low at the front, rising to sideburns at the ears; the
  // top edge wanders a little, as a real beard line does
  const side = min(1, ax / 0.86)
  const top = min(0.0, my - 0.12 + 0.6 * side ** 4) + 0.018 * Math.sin(x * 19 + 1.3) + 0.01 * Math.sin(x * 47)
  const back = -0.08 + 0.3 * smooth(-0.55, -0.05, y) // under the jaw it wraps back; sideburns stay forward
  let m = max(y - top, back - z)
  m = max(m, -0.98 - y)
  // the mouth stays clear
  const hole = (hypot(x / 0.16, (y - my) / 0.07) - 1) * 0.07
  m = max(m, -hole)
  // thin, and thinner still toward its edges so it fades into the skin
  // instead of ending in a step; fullest on the chin
  const fade = smooth(0, 0.2, -m)
  const chin = smooth(-0.66, -0.95, y) * (1 - smooth(0.25, 0.6, ax))
  const t = 0.003 + (0.01 + 0.014 * chin) * fade + 0.002 * Math.sin(x * 71 + y * 53) * Math.sin(z * 67 - y * 41) * fade
  return smax(max(s - t, -(s + 0.015)), m, 0.01)
}

// distance in the face plane (x, y) to a polyline, with the radius along it
function stroke2(px, py, pts) {
  let best = 1e9
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, ay, ar] = pts[i]
    const [bx, by, br] = pts[i + 1]
    const vx = bx - ax
    const vy = by - ay
    const h = Math.min(1, Math.max(0, ((px - ax) * vx + (py - ay) * vy) / (vx * vx + vy * vy)))
    const dist = hypot(px - ax - vx * h, py - ay - vy * h) - (ar + (br - ar) * h)
    if (dist < best) best = dist
  }
  return best
}

// Moustache: a full one over the lip, drooping a little at the corners.
export function mustache(x, y, z) {
  const s = skinDist(x, y, z)
  if (s > 0.1) return s - 0.04
  const my = mouthY()
  const ax = abs(x)
  // thin over the lip, thinning out toward the corners
  const pts = [[0, my + 0.085, 0.028], [0.09, my + 0.08, 0.034], [0.16, my + 0.062, 0.027], [0.21, my + 0.038, 0.013]]
  const m = max(stroke2(ax, y, pts), 0.35 - z)
  const t = 0.004 + 0.02 * smooth(0, 0.028, -m) + 0.002 * Math.sin(x * 90)
  return smax(max(s - t, -(s + 0.015)), m, 0.008)
}

// facial hair grows down and a little outward
export function beardFlow(x, y, z, nx, ny, nz) {
  let tx = x * 0.25
  let ty = -1
  let tz = 0
  const dn = tx * nx + ty * ny + tz * nz
  tx -= nx * dn
  ty -= ny * dn
  tz -= nz * dn
  const l = Math.hypot(tx, ty, tz) || 1
  return [tx / l, ty / l, tz / l]
}
