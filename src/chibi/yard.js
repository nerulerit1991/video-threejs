// A lived-in barrio yard on the left of the side road, before the house with
// the Christmas lights: a second wooden house on stilts with a rusty roof, a
// bare dirt yard, a clothesline of laundry swaying between two posts, a sooty
// pot hanging from a tripod over a firewood fire (glowing and flickering), a
// wooden table by the road with a blue cooler, its lid up, a hand-painted
// sign nailed to a post, a rusty trash drum, a basin and a bucket.
// Tile coords for where things stand; each piece is built in the store's units
// (a person about 1.5 tall) and scaled by K.
import * as THREE from 'three'
import { planarUV, paintedSign } from './storeDetail.js'

const K = 2
export const YARD = { x: 13.5, z: 67, rx: 6.5, rz: 8 } // the bare dirt patch
export const HOUSE2 = { x: 9.4, z: 61.5, w: 3.0, d: 2.6, k: K, apron: 1.0 }
const FIRE = [15.6, 66.2]
const TABLE = [18.2, 69.6]
const SIGN = [19.5, 61.8]
const DRUM = [14.0, 72.0]
const LINE = [[11.6, 65.6], [12.2, 74.0]]

// round things he can't walk through (tile coords)
export const YARD_SOLIDS = [
  [...FIRE, 1.2],
  [...TABLE, 1.3],
  [...SIGN, 0.3],
  [...DRUM, 0.7],
  [...LINE[0], 0.25],
  [...LINE[1], 0.25],
]

const rand = (seed) => {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

// Six garments side by side, cut out (alpha): t-shirt, shorts, striped towel,
// a basketball jersey, a duster dress, jeans.
function laundryTexture() {
  return canvasTex(768, 128, (g) => {
    const r = rand(5)
    const fabric = (x, col, path) => {
      g.save()
      g.translate(x, 0)
      g.fillStyle = col
      g.beginPath()
      path(g)
      g.fill()
      // creases and wear
      for (let i = 0; i < 14; i++) {
        g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.08})`
        g.fillRect(10 + r() * 100, 8 + r() * 110, 2 + r() * 3, 10 + r() * 30)
      }
      g.restore()
    }
    const shirt = (p) => {
      p.moveTo(30, 6); p.lineTo(52, 2); p.quadraticCurveTo(64, 14, 76, 2); p.lineTo(98, 6)
      p.lineTo(122, 30); p.lineTo(106, 44); p.lineTo(98, 36); p.lineTo(98, 122); p.lineTo(30, 122); p.lineTo(30, 36); p.lineTo(22, 44); p.lineTo(6, 30); p.closePath()
    }
    fabric(0, '#d8d0c0', shirt)
    fabric(128, '#2a4a8a', (p) => { p.moveTo(20, 4); p.lineTo(108, 4); p.lineTo(116, 96); p.lineTo(70, 100); p.lineTo(64, 50); p.lineTo(58, 100); p.lineTo(12, 96); p.closePath() })
    fabric(256, '#c83a3a', (p) => { p.rect(18, 2, 92, 124) })
    g.fillStyle = '#f2e8d0'
    for (let y = 14; y < 120; y += 24) g.fillRect(256 + 18, y, 92, 8)
    fabric(384, '#e8c020', (p) => { p.moveTo(34, 4); p.lineTo(50, 4); p.quadraticCurveTo(64, 24, 78, 4); p.lineTo(94, 4); p.lineTo(98, 30); p.lineTo(104, 122); p.lineTo(24, 122); p.lineTo(30, 30); p.closePath() })
    g.fillStyle = '#7a1a2a'
    g.font = 'bold 46px "Arial Black", Impact, sans-serif'
    g.textAlign = 'center'
    g.fillText('24', 384 + 64, 84)
    fabric(512, '#8a4aa0', (p) => { p.moveTo(40, 2); p.lineTo(88, 2); p.lineTo(96, 40); p.lineTo(118, 124); p.lineTo(10, 124); p.lineTo(32, 40); p.closePath() })
    g.fillStyle = 'rgba(255,255,255,0.5)'
    for (let i = 0; i < 30; i++) g.fillRect(512 + 24 + r() * 80, 20 + r() * 100, 5, 5) // little flowers
    fabric(640, '#3a5a7a', (p) => { p.moveTo(28, 2); p.lineTo(100, 2); p.lineTo(104, 124); p.lineTo(70, 124); p.lineTo(64, 40); p.lineTo(58, 124); p.lineTo(24, 124); p.closePath() })
  })
}

function flameTexture() {
  return canvasTex(64, 128, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h * 0.78, 2, w / 2, h * 0.6, h * 0.55)
    grad.addColorStop(0, 'rgba(255,250,210,1)')
    grad.addColorStop(0.25, 'rgba(255,190,70,0.95)')
    grad.addColorStop(0.6, 'rgba(230,90,20,0.5)')
    grad.addColorStop(1, 'rgba(160,30,0,0)')
    g.fillStyle = grad
    g.beginPath()
    g.moveTo(w / 2, 4)
    g.bezierCurveTo(w * 0.95, h * 0.5, w * 0.95, h * 0.95, w / 2, h - 2)
    g.bezierCurveTo(w * 0.05, h * 0.95, w * 0.05, h * 0.5, w / 2, 4)
    g.fill()
  })
}

// Bare, trodden dirt with pebbles, its edge fading into the grass.
function dirtTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rand(9)
    g.fillStyle = '#7a6448'
    g.fillRect(0, 0, w, h)
    for (let i = 0; i < 2500; i++) {
      const v = r()
      g.fillStyle = v < 0.5 ? `rgba(60,45,30,${0.1 + r() * 0.2})` : `rgba(170,150,115,${0.08 + r() * 0.15})`
      g.beginPath()
      g.arc(r() * w, r() * h, 1 + r() * (v < 0.1 ? 14 : 4), 0, Math.PI * 2)
      g.fill()
    }
    for (let i = 0; i < 160; i++) {
      g.fillStyle = `rgba(${150 + r() * 60},${140 + r() * 50},${120 + r() * 40},0.9)`
      g.beginPath()
      g.ellipse(r() * w, r() * h, 1.5 + r() * 3, 1 + r() * 2, r() * 3, 0, Math.PI * 2)
      g.fill()
    }
    // fade out at the edge (alpha)
    const img = g.getImageData(0, 0, w, h)
    const n = rand(3)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = Math.hypot((x - w / 2) / (w / 2), (y - h / 2) / (h / 2))
        const ragged = d + Math.sin(Math.atan2(y - h / 2, x - w / 2) * 7 + 1) * 0.04 + (n() - 0.5) * 0.05
        img.data[(y * w + x) * 4 + 3] = 255 * Math.min(1, Math.max(0, (1 - ragged) / 0.25))
      }
    }
    g.putImageData(img, 0, 0)
  })
}

export function createYard(m, D) {
  const group = new THREE.Group()
  group.name = 'yard'
  const M = {
    laundry: D(new THREE.MeshStandardMaterial({ map: D(laundryTexture()), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 })),
    flame: D(new THREE.SpriteMaterial({ map: D(flameTexture()), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })),
    ember: D(new THREE.MeshBasicMaterial({ color: '#ff7a2a' })),
    char: D(new THREE.MeshStandardMaterial({ color: '#2a2018', roughness: 1 })),
    log: D(new THREE.MeshStandardMaterial({ color: '#5a4430', roughness: 1 })),
    soot: D(new THREE.MeshStandardMaterial({ color: '#1a1816', roughness: 0.7, metalness: 0.4 })),
    stone: D(new THREE.MeshStandardMaterial({ color: '#77736a', roughness: 1, flatShading: true })),
    rustDrum: D(new THREE.MeshStandardMaterial({ color: '#5e3a22', roughness: 0.9, metalness: 0.3 })),
    basin: D(new THREE.MeshStandardMaterial({ color: '#d84a7a', roughness: 0.5 })),
    bucket: D(new THREE.MeshStandardMaterial({ color: '#2a8a5a', roughness: 0.5 })),
    sign: D(new THREE.MeshStandardMaterial({
      map: D(paintedSign([['BENTA', 64, '#7a1410'], ['ICE CANDY P5', 40], ['PUSO P10', 50], ['LUMPIA P15', 40]], '#d4c2a0', '#5a1410', 512, 420, 12)),
      roughness: 0.95,
    })),
    dirt: D(new THREE.MeshStandardMaterial({ map: D(dirtTexture()), transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2 })),
  }
  // a piece of the yard: a group at a tile point, in store units
  const at = (x, z, rotY = 0) => {
    const g = new THREE.Group()
    g.position.set(x, 0, z)
    g.scale.setScalar(K)
    g.rotation.y = rotY
    group.add(g)
    return g
  }
  const box = (p, w, h, d, mat, x, y, z) => {
    const geo = new THREE.BoxGeometry(w, h, d)
    if (mat.userData?.planar) planarUV(geo, x, y, z)
    const o = new THREE.Mesh(geo, mat)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    p.add(o)
    return o
  }
  const add = (p, geo, mat, x, y, z, shadow = true) => {
    const o = new THREE.Mesh(geo, mat)
    o.position.set(x, y, z)
    o.castShadow = shadow
    o.receiveShadow = true
    p.add(o)
    return o
  }
  const cyl = (a, b, h, s = 12) => new THREE.CylinderGeometry(a, b, h, s)

  // ---- the dirt yard ----
  const dirt = new THREE.Mesh(new THREE.PlaneGeometry(YARD.rx * 2.3, YARD.rz * 2.3), M.dirt)
  dirt.rotation.x = -Math.PI / 2
  dirt.position.set(YARD.x, 0.025, YARD.z)
  dirt.receiveShadow = true
  group.add(dirt)

  // ---- the wooden house on stilts ----
  {
    const h = at(HOUSE2.x, HOUSE2.z, Math.PI / 2) // its front (+z) to the road
    const W = HOUSE2.w
    const Dd = HOUSE2.d
    const FL = 0.85 // floor height
    const H = 1.9
    const front = Dd / 2
    for (const x of [-W / 2 + 0.1, 0, W / 2 - 0.1]) for (const z of [-front + 0.1, front - 0.1]) box(h, 0.12, FL, 0.12, m.wood, x, FL / 2, z)
    box(h, W + 0.1, 0.08, Dd + 0.1, m.wood, 0, FL, 0)
    const y0 = FL + 0.04
    const wall = (w, hh, x, y, z, d = 0.08) => box(h, w, hh, d, m.plankWall, x, y0 + y, z)
    // front: door at the left, window at the right
    const door = [-1.05, -0.3]
    const win = [0.35, 1.25, 0.75, 1.45]
    wall(door[0] + W / 2, H, (-W / 2 + door[0]) / 2, H / 2, front)
    wall(door[1] - door[0], H - 1.75, (door[0] + door[1]) / 2, (H + 1.75) / 2, front)
    wall(win[0] - door[1], H, (door[1] + win[0]) / 2, H / 2, front)
    wall(win[1] - win[0], win[2], (win[0] + win[1]) / 2, win[2] / 2, front)
    wall(win[1] - win[0], H - win[3], (win[0] + win[1]) / 2, (H + win[3]) / 2, front)
    wall(W / 2 - win[1], H, (win[1] + W / 2) / 2, H / 2, front)
    wall(W, H, 0, H / 2, -front)
    wall(0.08, H, -W / 2, H / 2, 0, Dd)
    wall(0.08, H, W / 2, H / 2, 0, Dd)
    // inside: dark through the door, a lamp's glow through the window at night
    add(h, new THREE.PlaneGeometry(door[1] - door[0], 1.75), m.dark, (door[0] + door[1]) / 2, y0 + 0.875, front - 0.3, false)
    add(h, new THREE.PlaneGeometry(win[1] - win[0], win[3] - win[2]), m.window, (win[0] + win[1]) / 2, y0 + (win[2] + win[3]) / 2, front - 0.25, false)
    // the window's wooden shutter, propped open on a stick
    const shutter = new THREE.Mesh(new THREE.BoxGeometry(win[1] - win[0] + 0.1, 0.04, 0.72), m.plankWall)
    shutter.geometry.translate(0, 0, 0.36)
    shutter.position.set((win[0] + win[1]) / 2, y0 + win[3] + 0.04, front + 0.04)
    shutter.rotation.x = 0.55
    shutter.castShadow = true
    h.add(shutter)
    add(h, cyl(0.015, 0.015, 0.8, 6), m.wood, win[1] - 0.05, y0 + win[2] + 0.35, front + 0.3).rotation.x = 0.7
    // steps up to the door
    // steps up to the door: treads between two sloping side boards
    const stepRun = 0.95
    for (let i = 0; i < 3; i++) box(h, 0.7, 0.05, 0.28, m.wood, (door[0] + door[1]) / 2, (FL / 3.4) * (i + 0.8), front + stepRun - (i + 0.6) * (stepRun / 3.2))
    for (const sx of [-0.37, 0.37]) {
      const side = box(h, 0.05, 0.16, Math.hypot(stepRun, FL) + 0.05, m.wood, (door[0] + door[1]) / 2 + sx, FL / 2, front + stepRun / 2)
      side.rotation.x = Math.atan2(FL, stepRun)
    }
    // gable roof of rusty GI, the ridge along the house
    const run = Dd / 2 + 0.45
    const rise = 0.75
    const slope = Math.atan2(rise, run)
    const len = Math.hypot(run, rise)
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const sw = (W + 0.6) / 3
        const sheet = box(h, sw + 0.03, 0.035, len, m.roofs[(i + (side > 0 ? 1 : 2)) % m.roofs.length], -W / 2 - 0.3 + sw * (i + 0.5), y0 + H + rise / 2, (side * run) / 2)
        sheet.rotation.x = side * slope
      }
    }
    box(h, W + 0.6, 0.06, 0.12, m.steel, 0, y0 + H + rise + 0.02, 0)
    // gable ends: plank triangles
    for (const sx of [-W / 2, W / 2]) {
      const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(sx, y0 + H, -Dd / 2), new THREE.Vector3(sx, y0 + H, Dd / 2), new THREE.Vector3(sx, y0 + H + rise, 0)])
      tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 0.5], 2))
      tri.computeVertexNormals()
      add(h, tri, new THREE.MeshStandardMaterial({ color: '#6a5038', roughness: 1, side: THREE.DoubleSide }), 0, 0, 0)
    }
    // firewood stacked under the floor, a basin and an old tyre
    for (let i = 0; i < 12; i++) {
      const l = add(h, cyl(0.05, 0.05, 0.8, 7), M.log, -0.8 + (i % 4) * 0.11, 0.06 + Math.floor(i / 4) * 0.1, -0.4)
      l.rotation.x = Math.PI / 2
    }
    add(h, new THREE.TorusGeometry(0.25, 0.1, 8, 16), m.cable, 0.8, 0.1, -0.2).rotation.x = Math.PI / 2
  }

  // ---- the clothesline and the laundry ----
  const laundry = []
  {
    const [a, b] = LINE
    const lineY = 1.75
    for (const [x, z] of LINE) {
      const p = at(x, z)
      box(p, 0.08, lineY + 0.1, 0.08, m.wood, 0, (lineY + 0.1) / 2, 0)
    }
    // the line itself, sagging
    const pts = []
    for (let i = 0; i <= 20; i++) {
      const t = i / 20
      pts.push(new THREE.Vector3(a[0] + (b[0] - a[0]) * t, (lineY - 0.18 * 4 * t * (1 - t)) * K, a[1] + (b[1] - a[1]) * t))
    }
    const curve = new THREE.CatmullRomCurve3(pts)
    add(group, new THREE.TubeGeometry(curve, 30, 0.012 * K, 4), m.cable, 0, 0, 0, false)
    const r = rand(17)
    const n = 9
    for (let i = 0; i < n; i++) {
      const t = 0.07 + (i / (n - 1)) * 0.86
      const p = curve.getPoint(t)
      const k = Math.floor(r() * 6)
      const sz = [0.55, 0.42, 0.5, 0.55, 0.7, 0.75][k]
      const geo = new THREE.PlaneGeometry(sz * 0.8, sz)
      geo.translate(0, -sz / 2, 0) // hung by its top edge
      const uv = geo.attributes.uv
      for (let j = 0; j < uv.count; j++) uv.setX(j, (k + uv.getX(j)) / 6)
      const cloth = new THREE.Mesh(geo, M.laundry)
      cloth.castShadow = true
      const holder = new THREE.Group()
      holder.position.copy(p)
      holder.scale.setScalar(K)
      holder.rotation.y = Math.atan2(b[0] - a[0], b[1] - a[1]) + Math.PI / 2
      holder.add(cloth)
      group.add(holder)
      laundry.push({ cloth, phase: r() * 6 })
    }
  }

  // ---- the cooking fire: stones, firewood, a pot on a tripod ----
  const flames = []
  let fireAt = null
  {
    const f = at(...FIRE)
    const r = rand(23)
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      const s = add(f, new THREE.DodecahedronGeometry(0.1 + r() * 0.04, 0), M.stone, Math.cos(a) * 0.38, 0.06, Math.sin(a) * 0.38)
      s.rotation.set(r() * 3, r() * 3, r() * 3)
    }
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.3
      const l = add(f, cyl(0.04, 0.05, 0.6, 7), i % 2 ? M.log : M.char, Math.cos(a) * 0.16, 0.08, Math.sin(a) * 0.16)
      l.rotation.set(0, -a, Math.PI / 2 - 0.25)
      l.rotateY(0)
    }
    const embers = add(f, new THREE.SphereGeometry(0.16, 10, 6), M.ember, 0, 0.02, 0, false)
    embers.scale.y = 0.3
    for (let i = 0; i < 3; i++) {
      const fl = new THREE.Sprite(M.flame)
      fl.position.set((i - 1) * 0.08, 0.2, (i % 2) * 0.05)
      f.add(fl)
      flames.push({ sprite: fl, phase: i * 2.1 })
    }
    // tripod of sticks, a chain, the sooty pot and its lid
    const apex = new THREE.Vector3(0, 1.45, 0)
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2
      const foot = new THREE.Vector3(Math.cos(a) * 0.62, 0, Math.sin(a) * 0.62)
      const stick = add(f, cyl(0.025, 0.03, foot.distanceTo(apex) + 0.15, 6), M.log, 0, 0, 0)
      stick.position.copy(foot).lerp(apex, 0.5)
      stick.lookAt(apex.clone().applyMatrix4(new THREE.Matrix4()))
      stick.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), apex.clone().sub(foot).normalize())
    }
    add(f, cyl(0.008, 0.008, 0.75, 4), m.steel, 0, 1.07, 0, false)
    add(f, cyl(0.24, 0.2, 0.26, 16), M.soot, 0, 0.56, 0)
    add(f, cyl(0.25, 0.25, 0.02, 16), M.soot, 0, 0.7, 0)
    add(f, new THREE.TorusGeometry(0.2, 0.008, 4, 16, Math.PI), m.steel, 0, 0.72, 0)
    fireAt = new THREE.Vector3(0, 0.35, 0)
    f.userData.fire = true
    flames.holder = f
  }

  // ---- the table by the road with the cooler ----
  {
    const t = at(...TABLE, Math.PI / 2 + 0.1)
    box(t, 1.25, 0.05, 0.62, m.wood, 0, 0.78, 0)
    for (const sx of [-0.56, 0.56]) for (const sz of [-0.26, 0.26]) box(t, 0.06, 0.78, 0.06, m.wood, sx, 0.39, sz)
    box(t, 1.15, 0.04, 0.04, m.wood, 0, 0.25, 0.26)
    box(t, 1.15, 0.04, 0.04, m.wood, 0, 0.25, -0.26)
    box(t, 0.62, 0.42, 0.42, m.coolerLid, -0.18, 1.02, 0)
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.06, 0.44), m.cooler)
    lid.geometry.translate(0, 0, 0.22)
    lid.position.set(-0.18, 1.24, -0.21)
    lid.rotation.x = -1.15
    lid.castShadow = true
    t.add(lid)
    // bottles on ice, a plastic basin, a few snack packs
    for (let i = 0; i < 4; i++) add(t, cyl(0.03, 0.03, 0.2, 8), m.bottleGlass, -0.36 + i * 0.1, 1.27, 0.05, false)
    add(t, cyl(0.2, 0.15, 0.1, 16), M.basin, 0.38, 0.86, 0.05)
    for (let i = 0; i < 3; i++) box(t, 0.12, 0.03, 0.16, [m.crateRed, m.crateYellow, m.coolerLid][i], 0.3 + i * 0.05, 0.92 + i * 0.03, -0.1)
  }

  // ---- the painted sign nailed to a post by the road ----
  {
    const s = at(...SIGN, Math.PI / 2)
    box(s, 0.1, 2.3, 0.1, m.wood, 0, 1.15, 0)
    const board = add(s, new THREE.PlaneGeometry(0.85, 0.7), M.sign, 0, 1.55, 0.06, false)
    board.rotation.z = -0.04
  }

  // ---- a rusty trash drum, a basin and a bucket ----
  {
    const d = at(...DRUM)
    add(d, cyl(0.28, 0.28, 0.85, 16), M.rustDrum, 0, 0.42, 0)
    for (const y of [0.25, 0.6]) add(d, new THREE.TorusGeometry(0.285, 0.015, 4, 20), M.rustDrum, 0, y, 0).rotation.x = Math.PI / 2
    add(d, cyl(0.26, 0.26, 0.02, 16), M.char, 0, 0.8, 0)
    const b = at(DRUM[0] + 2.2, DRUM[1] + 0.4)
    add(b, cyl(0.28, 0.2, 0.12, 16), M.basin, 0, 0.06, 0)
    add(b, cyl(0.14, 0.11, 0.3, 14), M.bucket, 0.5, 0.15, 0.2)
  }

  // the fire flickers and the laundry sways
  let fireLight = null
  function update(t) {
    for (const l of laundry) l.cloth.rotation.x = Math.sin(t * 1.4 + l.phase) * 0.1 + Math.sin(t * 3.1 + l.phase * 2) * 0.03
    for (const f of flames) {
      const j = 0.75 + 0.25 * Math.sin(t * 11 + f.phase) * Math.sin(t * 7.3 + f.phase * 2)
      f.sprite.scale.set(0.32 * (0.9 + 0.1 * Math.sin(t * 9 + f.phase)), 0.55 * j, 1)
      f.sprite.position.y = 0.2 + 0.08 * j
    }
    if (fireLight) fireLight.intensity = fireLight.userData.full * (0.75 + 0.25 * Math.sin(t * 13) * Math.sin(t * 5.7 + 1))
  }
  // a real light for the middle copy's fire
  function addLights(level = 1) {
    fireLight = new THREE.PointLight('#ff9a4a', 0, 14, 1.6)
    fireLight.userData.full = 12 * level
    fireLight.position.copy(fireAt)
    flames.holder.add(fireLight)
  }
  function setLevel(level) {
    if (fireLight) fireLight.userData.full = 12 * level
  }
  return { group, update, addLights, setLevel }
}
