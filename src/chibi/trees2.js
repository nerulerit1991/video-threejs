// More Filipino trees for the barrio: the acacia (rain tree, "akasya"), a short
// massive trunk splitting into long limbs that spread wide and low under a
// broad flat umbrella crown, the kind that shades a whole barangay plaza; and
// the papaya, a thin scarred grey trunk topped with a crown of big lobed leaves
// on long stalks, green and ripening fruit clustered under them.
// They go into the same merged buckets as the other trees (out.bark, .canopy,
// .foliage, .frond).
import * as THREE from 'three'
import { prep, tube, Builder, foliageCards, lumpy, branch } from './scenery.js'

const TAU = Math.PI * 2
const V = (x, y, z) => new THREE.Vector3(x, y, z)
const C = (hex) => new THREE.Color(hex)
const shade = (c, k) => c.clone().multiplyScalar(k)

// ----- acacia (rain tree) -----
const ACACIA_BARK = C('#4a3e34')
const acaciaBark = (t, j, i) => shade(ACACIA_BARK, 0.75 + 0.25 * Math.sin(j * 1.7 + i * 0.6) * Math.sin(j * 0.9 + i * 1.3))

export function acaciaTree(x, z, s, r, out) {
  const trunkH = (1.6 + r() * 0.6) * s
  const top = V(x + (r() - 0.5) * 0.4 * s, trunkH, z + (r() - 0.5) * 0.4 * s)
  // a thick fluted trunk flaring into buttress roots
  out.bark.push(prep(tube([V(x, -0.2, z), V(x, trunkH * 0.45, z), top], 10, 14,
    (t, i) => 0.42 * s * (1 - 0.25 * t) * (1 + 0.9 * Math.exp(-t * 9)), acaciaBark)))
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * TAU + r() * 0.5
    const d = V(Math.cos(a), 0, Math.sin(a))
    out.bark.push(prep(tube([V(x, 0.7 * s, z).addScaledVector(d, 0.15 * s), V(x, 0.25 * s, z).addScaledVector(d, 0.7 * s), V(x, -0.05, z).addScaledVector(d, 1.3 * s)], 5, 6,
      (t) => 0.18 * s * (1 - 0.8 * t), acaciaBark)))
  }
  // long limbs leaving low, spreading out almost level
  const tips = []
  const limbs = 4 + Math.floor(r() * 3)
  for (let k = 0; k < limbs; k++) {
    const az = (k / limbs) * TAU + r() * 0.6
    const tilt = 0.95 + r() * 0.35 // from vertical: wide open
    const dir = V(Math.sin(tilt) * Math.cos(az), Math.cos(tilt), Math.sin(tilt) * Math.sin(az))
    branch(top, dir, (2.0 + r() * 0.8) * s, 0.24 * s, 2, r, out, tips)
  }
  const center = tips.reduce((a, p) => a.add(p), V(0, 0, 0)).divideScalar(tips.length)
  const R = Math.max(...tips.map((p) => Math.hypot(p.x - center.x, p.z - center.z))) + 1.0 * s
  center.y = Math.max(...tips.map((p) => p.y)) + 0.2 * s
  const col = C(r() > 0.5 ? '#3c6a2e' : '#46742f')
  // the umbrella: a wide, flat, lumpy dome; darker underneath
  const core = new THREE.IcosahedronGeometry(R * 0.78, 3)
  lumpy(core, R * 0.78, r, shade(col, 0.6))
  core.scale(1, 0.32, 1)
  core.translate(center.x, center.y, center.z)
  out.canopy.push(prep(core))
  const b = new Builder()
  for (const p of tips) foliageCards(b, V(p.x, center.y - 0.1 * s, p.z), 0.55 * s, 6, 1.7 * s, center, R, col, r)
  for (let i = 0; i < 40; i++) {
    const a = r() * TAU
    const rr = Math.sqrt(r()) * R * 0.95
    const p = V(center.x + Math.cos(a) * rr, center.y + (0.25 - (rr / R) * 0.55) * R * 0.32 + (r() - 0.5) * 0.3 * s, center.z + Math.sin(a) * rr)
    foliageCards(b, p, 0.35 * s, 3, 1.6 * s, center, R, col, r)
  }
  out.foliage.push(prep(b.geometry()))
  return { R, trunkR: 0.45 * s }
}

// ----- papaya -----
// One big leaf: a lobed palmate blade (7 lobes, each lobed again) on a long
// hollow stalk, drooping.
function papayaLeaf(base, dir, elev, stalkL, size, col, r, out) {
  const stalkEnd = base.clone().addScaledVector(dir, Math.cos(elev) * stalkL)
  stalkEnd.y += Math.sin(elev) * stalkL
  const mid = base.clone().lerp(stalkEnd, 0.5)
  mid.y += stalkL * 0.08
  out.frond.push(prep(tube([base, mid, stalkEnd], 6, 4, (t) => 0.035 * size * (1 - 0.4 * t), () => C('#9aa65a'))))
  // the blade, laid out in its own plane then turned to face up and droop
  const shape = new THREE.Shape()
  const lobes = 7
  const pts = []
  for (let i = 0; i <= lobes * 6; i++) {
    const a = -Math.PI * 0.95 + (i / (lobes * 6)) * Math.PI * 1.9
    const lobe = Math.abs(Math.sin((i / 6) * Math.PI))
    const sub = 0.82 + 0.18 * Math.abs(Math.sin((i / 2) * Math.PI))
    const rad = size * (0.25 + 0.75 * lobe * sub)
    pts.push(new THREE.Vector2(Math.sin(a) * rad, Math.cos(a) * rad))
  }
  shape.setFromPoints([new THREE.Vector2(0, 0), ...pts])
  const geo = new THREE.ShapeGeometry(shape)
  // droop: bend the blade down away from the stalk
  const p = geo.attributes.position
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i)
    const xx = p.getX(i)
    const d = Math.hypot(xx, y)
    p.setZ(i, -d * d * 0.35 / size + Math.abs(xx) * 0.15)
  }
  geo.rotateX(-Math.PI / 2 + 0.2) // blade faces up, tip out along -z
  geo.rotateY(Math.atan2(-dir.x, -dir.z) + Math.PI)
  geo.translate(stalkEnd.x, stalkEnd.y, stalkEnd.z)
  const colors = new Float32Array(p.count * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i)
    const k = 0.75 + 0.35 * Math.min(1, v.distanceTo(stalkEnd) / size) + (r() - 0.5) * 0.08
    colors.set([col.r * k, col.g * k, col.b * k], i * 3)
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  out.frond.push(prep(geo))
}

export function papayaTree(x, z, s, r, out) {
  const h = (3.2 + r() * 1.6) * s
  const lean = V((r() - 0.5) * 0.5 * s, 0, (r() - 0.5) * 0.5 * s)
  const top = V(x, h, z).add(lean)
  const midP = V(x, h * 0.5, z).addScaledVector(lean, 0.3)
  // grey-green trunk ringed with leaf scars
  out.bark.push(prep(tube([V(x, 0, z), midP, top], 24, 8, (t) => 0.13 * s * (1 - 0.35 * t),
    (t, j, i) => shade(C('#8a8a74'), i % 3 === 0 ? 0.68 : 0.95 + 0.05 * Math.sin(j)))))
  // the crown: young leaves up, old ones drooping, a yellowed dying one or two
  const n = 12 + Math.floor(r() * 5)
  for (let k = 0; k < n; k++) {
    const az = k * 2.4 + r() * 0.3
    const age = k / n
    const dir = V(Math.cos(az), 0, Math.sin(az))
    const base = top.clone().addScaledVector(V(0, -1, 0), age * 0.35 * s)
    const col = age > 0.85 && r() < 0.6 ? C('#b0a040') : C(r() > 0.5 ? '#4a8a36' : '#3e7a30')
    papayaLeaf(base, dir, 1.0 - age * 1.5, (0.9 + age * 0.6) * s, (0.55 + r() * 0.15) * s, col, r, out)
  }
  // the fruit hugging the trunk under the leaves, ripening from the bottom
  for (let k = 0; k < 9; k++) {
    const az = r() * TAU
    const y = h - 0.35 * s - Math.floor(k / 3) * 0.28 * s
    const ripe = k > 5 ? 0.7 : r() * 0.25
    const fruit = new THREE.SphereGeometry(0.12 * s, 8, 6)
    fruit.scale(1, 1.5, 1)
    const t = (y / h)
    const at = V(x, y, z).addScaledVector(lean, t).add(V(Math.cos(az) * 0.2 * s, 0, Math.sin(az) * 0.2 * s))
    fruit.translate(at.x, at.y, at.z)
    out.frond.push(prep(fruit, C('#4e8a30').lerp(C('#e8a030'), ripe).getStyle()))
  }
}
