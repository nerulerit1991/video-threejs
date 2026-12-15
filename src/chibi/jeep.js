// An old army-style jeep left to rot in the trees right of the side road: faded
// olive paint eaten by rust, black-green mould and moss on every flat top, mud
// caked up the sides, tyres flat, one wheel gone (the axle on a pile of hollow
// blocks), the windshield frame broken and its glass smashed, seats torn open,
// the bonnet sprung, vines climbing over it and ferns round it.
// Built in metres-ish units (the store's), scaled by JEEP.k. Tile coords.
import * as THREE from 'three'
import { fbm, normalMap, toTexture } from './ground.js'
import { planarUV } from './storeDetail.js'

export const JEEP = {
  x: 29,
  z: 44,
  k: 2,
  // where he can't walk: the body front and back (it lies along z)
  solids: [
    [29, 41.6, 1.9],
    [29, 44.4, 1.9],
    [29, 46.8, 1.6],
  ],
}

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const clamp01 = (x) => Math.min(1, Math.max(0, x))

// The body: paint → rust → mould, and mud from the ground up. `mossy` for the
// tops (bonnet, tub rims, fenders): far more mould and moss where rain sits.
function wreckTexture(seed, mossy) {
  const S = 512
  const SIZE = 2 // metres per repeat
  const big = fbm(S, 5, 4, seed)
  const rust = fbm(S, 9, 4, seed + 3)
  const mould = fbm(S, 26, 3, seed + 7)
  const fine = fbm(S, 64, 2, seed + 11)
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const hgt = new Float32Array(S * S)
  const PAINT = hex('#4a5236')
  const FADED = hex('#6c6c54')
  const RUST = hex('#4e2a16')
  const RUST2 = hex('#7a4422')
  const MOULD = hex('#1c2614')
  const MOSS = hex('#4a6a24')
  const MUD = hex('#4e3e2a')
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const i = py * S + px
      const y = ((S - py) / S) * SIZE // height on the side faces
      let col = mix(PAINT, FADED, clamp01(big[i] * 1.2 - 0.2)).map((v) => v * (0.85 + fine[i] * 0.25))
      let h = 0.5 + fine[i] * 0.08
      // rust: patches that bubble the paint, darker at their heart
      const r = rust[i] + (mossy ? 0.05 : 0)
      if (r > 0.6) {
        col = mix(RUST2, RUST, clamp01((r - 0.6) * 6)).map((v) => v * (0.8 + fine[i] * 0.4))
        h += 0.06 + fine[i] * 0.08
      } else if (r > 0.57) col = mix(col, RUST2, 0.35)
      // mould: black-green blotches; moss where it is thick on the tops
      const md = mould[i] + (mossy ? 0.14 : 0) + big[i] * 0.1
      if (md > 0.62) {
        col = mix(col, mossy && md > 0.7 ? MOSS : MOULD, clamp01((md - 0.62) * 7) * 0.9)
        h += mossy ? 0.1 : 0.02
      }
      // mud splashed and dried up the sides from the ground
      if (!mossy && y < 0.75) col = mix(col, MUD.map((v) => v * (0.8 + fine[i] * 0.4)), clamp01((0.75 - y) / 0.6) * (0.5 + big[i] * 0.5))
      // grime streaks running down
      col = col.map((v) => v * (0.9 + 0.1 * Math.sin(px * 0.21 + big[i] * 9)))
      img.data[i * 4] = col[0]
      img.data[i * 4 + 1] = col[1]
      img.data[i * 4 + 2] = col[2]
      img.data[i * 4 + 3] = 255
      hgt[i] = h
    }
  }
  g.putImageData(img, 0, 0)
  const rep = [1 / SIZE, 1 / SIZE]
  return { map: toTexture(c, { repeat: rep }), normalMap: toTexture(normalMap(hgt, S, S, 5), { srgb: false, repeat: rep }) }
}

export function abandonedJeep(D) {
  const body = wreckTexture(71, false)
  const top = wreckTexture(83, true)
  for (const t of [body.map, body.normalMap, top.map, top.normalMap]) D(t)
  const planar = (tex, rough) => {
    const m = D(new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, roughness: rough, metalness: 0.25 }))
    m.userData.planar = true
    return m
  }
  const M = {
    body: planar(body, 0.85),
    top: planar(top, 0.95),
    rubber: D(new THREE.MeshStandardMaterial({ color: '#1c1b18', roughness: 0.95 })),
    rust: D(new THREE.MeshStandardMaterial({ color: '#3a2618', roughness: 0.95, metalness: 0.2 })),
    dark: D(new THREE.MeshStandardMaterial({ color: '#141210', roughness: 1 })),
    seat: D(new THREE.MeshStandardMaterial({ color: '#2a2a22', roughness: 0.8 })),
    foam: D(new THREE.MeshStandardMaterial({ color: '#b8a070', roughness: 1 })),
    glass: D(new THREE.MeshStandardMaterial({ color: '#8a9e94', roughness: 0.3, transparent: true, opacity: 0.35, side: THREE.DoubleSide })),
    block: D(new THREE.MeshStandardMaterial({ color: '#7a776e', roughness: 1 })),
    vine: D(new THREE.MeshStandardMaterial({ color: '#3a4a1e', roughness: 0.9 })),
    leaf: D(new THREE.MeshStandardMaterial({ color: '#2e6a26', roughness: 0.8, side: THREE.DoubleSide })),
  }
  const g = new THREE.Group()
  g.name = 'jeep'
  g.position.set(JEEP.x, -0.12, JEEP.z)
  g.scale.setScalar(JEEP.k)
  // sunk, nose down a little and leaning onto the missing wheel's side
  g.rotation.set(0.04, 0.35, 0.07)
  const jeep = new THREE.Group()
  g.add(jeep)
  const box = (w, h, d, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const geo = new THREE.BoxGeometry(w, h, d)
    if (mat.userData?.planar) planarUV(geo, x, y, z)
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    m.castShadow = m.receiveShadow = true
    jeep.add(m)
    return m
  }
  const part = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
    const m = new THREE.Mesh(geo, mat)
    m.position.set(x, y, z)
    m.rotation.set(rx, ry, rz)
    m.castShadow = m.receiveShadow = true
    jeep.add(m)
    return m
  }
  // frame rails
  for (const x of [-0.45, 0.45]) box(0.1, 0.12, 3.2, M.rust, x, 0.42, 0.1)
  // the rear tub: floor, sides, back, open top, its rims mossy
  box(1.5, 0.05, 1.55, M.body, 0, 0.62, 0.7)
  for (const x of [-0.73, 0.73]) {
    box(0.05, 0.62, 1.55, M.body, x, 0.93, 0.7)
    box(0.09, 0.04, 1.55, M.top, x, 1.25, 0.7)
    // wheel arch cut-outs read as a dark panel
    box(0.06, 0.22, 0.7, M.dark, x * 1.01, 0.7, 0.95)
  }
  box(1.5, 0.62, 0.05, M.body, 0, 0.93, 1.47)
  box(1.5, 0.04, 0.09, M.top, 0, 1.25, 1.47)
  // the cowl and dash
  box(1.5, 0.55, 0.3, M.body, 0, 0.97, -0.25)
  box(1.5, 0.04, 0.32, M.top, 0, 1.26, -0.25)
  // the engine bay and its block, the bonnet sprung up at the back and skewed
  box(1.1, 0.45, 1.15, M.dark, 0, 0.9, -1.0)
  box(0.6, 0.35, 0.7, M.rust, 0, 1.0, -1.0)
  box(1.2, 0.05, 1.2, M.top, 0.03, 1.22, -1.02, 0.12, 0.04, 0.02)
  // grille with its vertical slots, one headlight hole empty, the other a rusty ring
  box(1.22, 0.68, 0.06, M.body, 0, 0.98, -1.63)
  for (let i = 0; i < 7; i++) box(0.05, 0.42, 0.02, M.dark, -0.27 + i * 0.09, 1.0, -1.665)
  part(new THREE.TorusGeometry(0.1, 0.025, 6, 16), M.rust, -0.47, 1.08, -1.67)
  part(new THREE.CircleGeometry(0.09, 14), M.dark, -0.47, 1.08, -1.665, 0, Math.PI)
  part(new THREE.CircleGeometry(0.1, 14), M.dark, 0.47, 1.08, -1.665, 0, Math.PI)
  // flat front fenders over the wheels, one bent down
  box(0.3, 0.05, 1.05, M.top, -0.72, 1.0, -1.05)
  box(0.3, 0.05, 1.05, M.top, 0.72, 0.94, -1.05, 0.08, 0, -0.22)
  // the front bumper, bent
  box(1.65, 0.12, 0.12, M.rust, 0.04, 0.55, -1.72, 0, 0.08, 0.06)
  // the windshield frame: one post snapped, the frame hanging; shards of glass left
  box(0.05, 0.62, 0.05, M.body, 0.7, 1.55, -0.38, -0.28)
  box(0.05, 0.25, 0.05, M.body, -0.7, 1.38, -0.38, -0.28) // the snapped one
  box(1.45, 0.05, 0.05, M.body, 0.02, 1.8, -0.31, 0, 0, -0.22) // the top bar, dropped on one side
  const shard = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0.68, 1.3, -0.4), new THREE.Vector3(0.68, 1.8, -0.28), new THREE.Vector3(0.25, 1.4, -0.38)])
  shard.computeVertexNormals()
  part(shard, M.glass, 0, 0, 0)
  // seats: torn, the foam showing; the steering wheel on its column
  for (const x of [-0.38, 0.38]) {
    box(0.48, 0.12, 0.45, M.seat, x, 0.82, 0.2)
    box(0.48, 0.48, 0.1, M.seat, x, 1.08, 0.45, -0.15 + (x > 0 ? 0.35 : 0))
  }
  box(0.22, 0.04, 0.2, M.foam, -0.3, 0.885, 0.15)
  box(0.2, 0.18, 0.04, M.foam, 0.42, 1.1, 0.41, 0.2)
  part(new THREE.CylinderGeometry(0.02, 0.02, 0.5, 6), M.rust, -0.38, 1.1, -0.15, 0.9)
  part(new THREE.TorusGeometry(0.17, 0.018, 6, 18), M.dark, -0.38, 1.28, 0.02, 0.6)
  // wheels: tyres flat and cracked; the back left one gone, the axle on blocks
  const wheel = (x, z, flat) => {
    const tyre = part(new THREE.TorusGeometry(0.28, 0.13, 10, 20), M.rubber, x, 0.32, z, 0, Math.PI / 2)
    tyre.scale.set(1, 1, 1)
    tyre.scale.y = flat // squashed where it sits
    tyre.position.y = 0.41 * flat
    part(new THREE.CylinderGeometry(0.17, 0.17, 0.2, 14), M.rust, x, 0.41 * flat, z, 0, 0, Math.PI / 2)
  }
  wheel(-0.78, -1.05, 0.82)
  wheel(0.78, -1.05, 0.72)
  wheel(0.78, 0.95, 0.8)
  part(new THREE.CylinderGeometry(0.05, 0.05, 0.25, 8), M.rust, -0.8, 0.36, 0.95, 0, 0, Math.PI / 2) // bare hub
  for (let i = 0; i < 2; i++) box(0.38, 0.19, 0.18, M.block, -0.82, 0.1 + i * 0.19, 0.95, 0, i * 0.4)
  // the spare tyre still bolted on the back, and a fallen-off one leaning on a tree
  part(new THREE.TorusGeometry(0.28, 0.12, 10, 20), M.rubber, 0, 0.95, 1.6)
  part(new THREE.TorusGeometry(0.28, 0.12, 10, 20), M.rubber, -1.35, 0.35, -0.2, 0.2, 0.9, 0.35)
  // vines climbing up over the bonnet and through the tub, leaves along them
  const vine = (pts, r) => {
    const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)))
    part(new THREE.TubeGeometry(curve, 30, r, 5), M.vine, 0, 0, 0)
    for (let i = 1; i < 14; i++) {
      const p = curve.getPoint(i / 14)
      const leaf = part(new THREE.CircleGeometry(0.07, 6), M.leaf, p.x, p.y + 0.03, p.z, -1.2 + (i % 3) * 0.6, i * 1.3, 0)
      leaf.scale.set(1, 1.6, 1)
    }
  }
  vine([[-0.9, 0, -1.4], [-0.75, 0.9, -1.5], [-0.4, 1.26, -1.2], [0.1, 1.3, -0.9], [0.5, 1.25, -0.5], [0.8, 1.0, -0.3]], 0.018)
  vine([[0.95, 0, 0.4], [0.78, 0.9, 0.6], [0.5, 1.28, 0.9], [0, 1.0, 1.2], [-0.5, 1.28, 1.4], [-0.8, 0.6, 1.6], [-0.9, 0, 1.7]], 0.015)
  vine([[0.3, 0, -1.9], [0.35, 0.7, -1.7], [0.2, 1.1, -1.66], [-0.2, 1.3, -1.3]], 0.012)
  return g
}
