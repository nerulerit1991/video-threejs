// The barrio corner of the "Filipino night" backdrop: a side road leaving the
// main path toward the camera (a T-junction), and on its left a house strung
// with Christmas lights and a sari-sari store with its light on. The trees on
// the road's right are planted by scenery.js. All procedural.
//
// Tile coordinates (see scenery.js): the main path runs along x at z = 0; +z is
// toward the camera. The bahay kubo (x 15) and the falls (x 33) are across the
// main path, as in the sketch.
import * as THREE from 'three'
import { pathTextures } from './ground.js'
import { glowTexture } from './scenery.js'
import { createYard, HOUSE2, YARD } from './yard.js'
import { detailMats, storeDetails, planarUV, utilityPole, wire } from './storeDetail.js'

export const SIDE_ROAD = { x: 22, width: 3.2, from: 0.4, to: 112 }
// Buildings, both facing the side road (+x). w (the front, along z) and d (deep,
// along x) are in the building's own units; k scales it to the character (about
// 3 units tall, 3.9 with a salakot: doors come out about 3.8 high). apron = how
// far the slab or steps reach out in front. The store is about 50 steps (0.37
// units a step... a long walk) well down the side road from the junction, the
// house before it; trees line the road between.
export const STORE = { x: 12.2, z: 96, w: 6.4, d: 2.8, k: 2, apron: 2.4 }
export const HOUSE = { x: 15.4, z: 78, w: 3.2, d: 2.6, k: 2, apron: 0.9 }
const half = (b) => ({ hw: (b.w * b.k) / 2, hd: (b.d * b.k) / 2 })

// Electric posts down the left of the side road, each with a street light
// leaning over the road. At night they come on; some are broken: one blinks
// on and off, one flickers and buzzes, one is dead. Tile coords; the one at
// the store's z feeds the store's meter.
export const POLE_X = SIDE_ROAD.x - SIDE_ROAD.width / 2 - 0.2
export const POLES = [
  { z: 30, state: 'ok' },
  { z: 52, state: 'blink' },
  { z: 74, state: 'flicker' },
  { z: 96, state: 'ok' },
  { z: 118, state: 'dead' },
]
const STORE_POLE_Z = 96
const POLE_K = 2 // the posts are built in metres-ish units like the store, scaled to the character
// a tile point in the store's own (unscaled, unrotated) coordinates
function storeLocal(x, z) {
  return { x: (STORE.z - z) / STORE.k, z: (x - STORE.x) / STORE.k }
}
// and back: a point of the store's to tile coordinates
function fromStore(lx, lz) {
  return [STORE.x + lz * STORE.k, STORE.z - lx * STORE.k]
}

// round things he can't walk through: the posts, the store's lamp post and
// the bigger props on its apron
export function barrioSolids() {
  return [
    ...POLES.map((p) => [POLE_X, p.z, 0.35]),
    [...fromStore(-3.45, 3.45), 0.35], // the store's lamp post
    [...fromStore(2.4, 1.85), 1.0], // cooler
    [...fromStore(3.5, 1.9), 0.6], // gasoline rack
    [...fromStore(3.48, -0.5), 0.9], // crates
    [...fromStore(-3.55, -0.7), 0.7], // water drum
    [...fromStore(-3.45, 1.3), 0.6], // LPG tanks
  ]
}

// [minX, minZ, maxX, maxZ] boxes the character cannot walk into (the walls; the
// store's apron in front is open, he can walk up to the counter)
export function barrioBoxes() {
  return [STORE, HOUSE, HOUSE2].map((b) => {
    const { hw, hd } = half(b)
    return [b.x - hd - 0.1, b.z - hw - 0.1, b.x + hd + 0.1, b.z + hw + 0.1]
  })
}

// GLSL: float keepBarrio(vec2 worldXZ, vec2 travel): 0 where the grass tufts
// must not grow (the side road, under the buildings).
export function barrioKeepGLSL(period) {
  const f = (v) => v.toFixed(2)
  // the footprint plus the apron in front (+x), where the slab or steps are
  const rect = (b, m) => {
    const { hw, hd } = half(b)
    const ap = b.apron * b.k
    return `step(${f(b.x - hd - m)}, x) * step(x, ${f(b.x + hd + ap + m)}) * step(abs(z - ${f(b.z)}), ${f(hw + m)})`
  }
  return `
float keepBarrio(vec2 w, vec2 tr) {
  float x = mod(w.x + ${f(period / 2)} + tr.x, ${f(period)});
  float z = w.y + tr.y;
  float road = smoothstep(${f(SIDE_ROAD.width * 0.38)}, ${f(SIDE_ROAD.width * 0.56)}, abs(x - ${f(SIDE_ROAD.x)}));
  road = max(road, 1.0 - step(${f(SIDE_ROAD.from + 0.6)}, z));
  float built = max(max(${rect(STORE, 0.15)}, ${rect(HOUSE, 0.15)}), ${rect(HOUSE2, 0.15)});
  // the bare dirt yard: no grass in the middle, a few tufts toward the edge
  float yard = 1.0 - smoothstep(0.65, 0.95, length(vec2((x - ${f(YARD.x)}) / ${f(YARD.rx)}, (z - ${f(YARD.z)}) / ${f(YARD.rz)})));
  built = max(built, yard);
  return road * (1.0 - built);
}`
}

// ---------- textures ----------
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
function rand(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

// Corrugated GI sheet: ridges, a dull zinc sheen and rust where water runs.
function roofTexture() {
  const t = canvasTex(256, 256, (g, w, h) => {
    for (let x = 0; x < w; x++) {
      const v = 120 + 60 * Math.sin((x / w) * Math.PI * 2 * 12)
      g.fillStyle = `rgb(${v},${v + 4},${v + 8})`
      g.fillRect(x, 0, 1, h)
    }
    const r = rand(3)
    for (let i = 0; i < 40; i++) {
      const x = r() * w
      const grad = g.createLinearGradient(0, 0, 0, h)
      grad.addColorStop(0, 'rgba(140,70,30,0)')
      grad.addColorStop(1, `rgba(140,70,30,${0.25 + r() * 0.4})`)
      g.fillStyle = grad
      g.fillRect(x, h * r() * 0.5, 3 + r() * 10, h)
    }
  })
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

// Painted plank wall over a hollow-block base (the usual barrio store or house).
function wallTexture(paint, seed) {
  const t = canvasTex(256, 256, (g, w, h) => {
    const r = rand(seed)
    const base = h * 0.62 // blocks below, planks above
    g.fillStyle = paint
    g.fillRect(0, 0, w, base)
    for (let y = 0; y < base; y += 18) {
      g.fillStyle = 'rgba(0,0,0,0.18)'
      g.fillRect(0, y, w, 2)
      g.fillStyle = `rgba(255,255,255,${0.04 + r() * 0.06})`
      g.fillRect(0, y + 2, w, 7)
    }
    // peeling paint
    for (let i = 0; i < 30; i++) {
      g.fillStyle = 'rgba(120,95,70,0.5)'
      g.fillRect(r() * w, r() * base, 3 + r() * 12, 2 + r() * 4)
    }
    g.fillStyle = '#8d8a82'
    g.fillRect(0, base, w, h - base)
    for (let row = 0; row * 22 < h - base; row++) {
      const y = base + row * 22
      for (let x = (row % 2) * -22; x < w; x += 44) {
        g.strokeStyle = 'rgba(40,40,40,0.5)'
        g.lineWidth = 2
        g.strokeRect(x, y, 44, 22)
      }
    }
    g.fillStyle = 'rgba(40,30,20,0.35)' // splashed mud at the foot
    g.fillRect(0, h - 18, w, 18)
  })
  return t
}

// The inside of the store, seen through the grille: shelves full of colourful
// goods, lit by the tube light. Drawn bright; used as an emissive map.
function shelvesTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#e8e0c8'
    g.fillRect(0, 0, w, h)
    const r = rand(11)
    const colors = ['#d8342c', '#f2c230', '#2f7fd0', '#3aa04a', '#f07a22', '#ffffff', '#8a3bb0', '#e85a9a', '#1f3f8a']
    for (let s = 0; s < 4; s++) {
      const y = 18 + s * 60
      g.fillStyle = '#7a5a3a'
      g.fillRect(0, y + 48, w, 6) // the shelf board
      let x = 4
      while (x < w - 10) {
        const bw = 10 + r() * 22
        const bh = 18 + r() * 28
        g.fillStyle = colors[Math.floor(r() * colors.length)]
        if (r() < 0.35) {
          // bottles and cans
          g.beginPath()
          g.roundRect(x, y + 48 - bh, bw * 0.6, bh, 3)
          g.fill()
          x += bw * 0.6 + 3
        } else {
          g.fillRect(x, y + 48 - bh, bw, bh)
          g.fillStyle = 'rgba(255,255,255,0.55)'
          g.fillRect(x + 2, y + 48 - bh + 4, bw - 4, 3)
          x += bw + 2
        }
      }
    }
  })
}

// Strips of sachets (coffee, shampoo, snacks) hanging in the store window.
function sachetTexture() {
  const t = canvasTex(64, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h)
    const r = rand(23)
    const colors = ['#c8282a', '#f4c430', '#2c6fc0', '#ffffff', '#3a9a44', '#f07a22', '#6a3a1a']
    let y = 0
    while (y < h) {
      const c = colors[Math.floor(r() * colors.length)]
      g.fillStyle = c
      g.fillRect(4, y, w - 8, 28)
      g.fillStyle = 'rgba(255,255,255,0.6)'
      g.fillRect(10, y + 8, w - 20, 5)
      g.fillStyle = 'rgba(0,0,0,0.25)'
      g.fillRect(4, y + 27, w - 8, 2) // the perforation
      y += 30
    }
  })
  return t
}

// The lightbox sign on the roof edge: white letters on blue, lit from inside at night.
function signTexture() {
  return canvasTex(1024, 192, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#2a62c8')
    grad.addColorStop(1, '#173f8e')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    // light bubbles, like a printed soft-drink panel (no brand)
    const r = rand(41)
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(255,255,255,${0.08 + r() * 0.15})`
      g.beginPath()
      g.arc(w * (0.72 + r() * 0.28), r() * h, 3 + r() * 12, 0, Math.PI * 2)
      g.fill()
    }
    g.fillStyle = '#ffffff'
    g.font = 'bold 84px "Arial Black", Impact, sans-serif'
    g.textBaseline = 'middle'
    g.fillText('SARI-SARI STORE', 34, h * 0.42)
    g.fillStyle = '#ffd23a'
    g.font = 'bold 40px "Arial Black", Impact, sans-serif'
    g.fillText('& CARINDERIA', 38, h * 0.8)
    g.strokeStyle = 'rgba(255,255,255,0.8)'
    g.lineWidth = 6
    g.strokeRect(3, 3, w - 6, h - 6)
  })
}

// Green and white awning stripes.
function awningTexture() {
  const t = canvasTex(256, 64, (g, w, h) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#f2efe4' : '#2f8a4a'
      g.fillRect((i * w) / 8, 0, w / 8, h)
    }
    g.fillStyle = 'rgba(60,40,20,0.25)'
    g.fillRect(0, h - 8, w, 8)
  })
  t.wrapS = THREE.RepeatWrapping
  return t
}

// The pool of light a lamp throws on the ground (additive, soft edge).
function poolTexture() {
  return canvasTex(256, 256, (g, w) => {
    const grad = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2)
    grad.addColorStop(0, 'rgba(255,236,200,1)')
    grad.addColorStop(0.45, 'rgba(255,220,170,0.45)')
    grad.addColorStop(1, 'rgba(255,210,160,0)')
    g.fillStyle = grad
    g.fillRect(0, 0, w, w)
  })
}

// A hand-lettered paper sign taped up by the carinderia.
// The carinderia's kitchen seen through its serving window: a warm-lit wall,
// a tube light, shelves of plates and pots, a calendar, a doorway to the back.
function kitchenTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    const r = rand(31)
    g.fillStyle = '#e8c88a'
    g.fillRect(0, 0, w, h)
    const grad = g.createRadialGradient(w * 0.5, 10, 10, w * 0.5, h * 0.4, w * 0.7)
    grad.addColorStop(0, 'rgba(255,250,230,0.6)')
    grad.addColorStop(1, 'rgba(60,30,10,0.55)')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#fffdf2'
    g.fillRect(w * 0.3, 8, w * 0.4, 7) // the tube
    g.fillStyle = '#3a2614'
    g.fillRect(w * 0.72, h * 0.25, w * 0.16, h * 0.75) // doorway to the back
    for (const y of [h * 0.34, h * 0.56]) {
      g.fillStyle = '#6a4a2a'
      g.fillRect(16, y, w * 0.62, 6)
      for (let x = 22; x < w * 0.62; x += 18 + r() * 14) {
        const k = r()
        g.fillStyle = k < 0.4 ? '#f2f2ee' : k < 0.7 ? '#9a9ea4' : '#c84a2a'
        if (k < 0.4) g.fillRect(x, y - 22, 4, 22) // plates on edge
        else {
          g.beginPath()
          g.roundRect(x, y - 16, 16, 16, 3)
          g.fill()
        }
      }
    }
    g.fillStyle = '#f4f0e4'
    g.fillRect(w * 0.06, h * 0.62, 40, 54) // calendar
    g.fillStyle = '#c01818'
    g.fillRect(w * 0.06, h * 0.62, 40, 12)
    g.fillStyle = '#5a3a20'
    g.fillRect(0, h * 0.86, w, h * 0.14) // the cooking counter inside
  })
}

// The light falling out of a window onto the ground: brightest at the wall,
// widening and fading out.
function spillTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const img = g.createImageData(w, h)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const d = y / h // 0 at the wall
        const spread = 0.32 + d * 0.18
        const side = Math.max(0, Math.abs(x / w - 0.5) - spread + 0.12) / 0.12
        const a = Math.pow(1 - d, 1.6) * Math.max(0, 1 - side) * 255
        const i = (y * w + x) * 4
        img.data[i] = img.data[i + 1] = img.data[i + 2] = 255
        img.data[i + 3] = a
      }
    }
    g.putImageData(img, 0, 0)
  })
}

function posterTexture() {
  return canvasTex(128, 192, (g, w, h) => {
    g.fillStyle = '#f4efe0'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#c8241e'
    g.font = 'bold 30px Arial, sans-serif'
    g.textAlign = 'center'
    g.fillText('ULAM', w / 2, 40)
    g.fillStyle = '#222'
    g.font = '15px Arial, sans-serif'
    ;['adobo', 'sinigang', 'menudo', 'pinakbet', 'kanin'].forEach((t, i) => g.fillText(t, w / 2, 72 + i * 22))
  })
}

// ---------- the side road ----------
export function createSideRoad(D) {
  const path = pathTextures()
  D(path.map)
  D(path.normal)
  const len = SIDE_ROAD.to - SIDE_ROAD.from
  const geo = D(new THREE.PlaneGeometry(SIDE_ROAD.width, len, 1, 40))
  geo.rotateX(-Math.PI / 2)
  // path textures run along u: u along the road (8 m a repeat), v across it
  const pos = geo.attributes.position
  const uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getZ(i) + len / 2) / 8, pos.getX(i) / SIDE_ROAD.width + 0.5)
  geo.translate(SIDE_ROAD.x, 0.006, SIDE_ROAD.from + len / 2)
  const mesh = new THREE.Mesh(geo, D(new THREE.MeshStandardMaterial({
    map: path.map, normalMap: path.normal, normalScale: new THREE.Vector2(1.4, 1.4),
    transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2,
  })))
  mesh.receiveShadow = true
  mesh.name = 'side-road'
  return mesh
}

// ---------- string lights (Christmas lights) ----------
// Bulbs along polylines; each twinkles on its own. time: { value } shared clock.
export function stringLights(lines, time, D, spacing = 0.18) {
  const pos = []
  const col = []
  const phase = []
  const palette = ['#ff3b30', '#ffd23a', '#34c759', '#3a8bff', '#ff7ad9', '#ffffff'].map((c) => new THREE.Color(c))
  let k = 0
  for (const pts of lines) {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i]
      const b = pts[i + 1]
      const n = Math.max(1, Math.round(a.distanceTo(b) / spacing))
      for (let j = 0; j < n; j++) {
        const t = j / n
        const p = a.clone().lerp(b, t)
        p.y -= Math.sin(t * Math.PI) * 0.06 // the wire sags between hooks
        pos.push(p.x, p.y, p.z)
        const c = palette[k % palette.length]
        col.push(c.r, c.g, c.b)
        phase.push(k * 1.7)
        k++
      }
    }
  }
  const geo = D(new THREE.BufferGeometry())
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  geo.setAttribute('phase', new THREE.Float32BufferAttribute(phase, 1))
  const mat = D(new THREE.PointsMaterial({
    size: 0.34, map: D(glowTexture('rgba(255,255,255,1)')), vertexColors: true,
    blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
  }))
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = time
    sh.vertexShader = 'attribute float phase;\nuniform float uTime;\nvarying float vBlink;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      // three groups chase each other, like a cheap light controller
      '#include <begin_vertex>\nvBlink = 0.45 + 0.55 * step(0.0, sin(uTime * 2.4 + mod(phase, 3.0) * 2.094));',
    )
    sh.fragmentShader = 'varying float vBlink;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= vBlink * 2.4;')
  }
  return new THREE.Points(geo, mat)
}

// ---------- buildings ----------
// Both are built facing +z in their own space, then turned to face the road (+x).
function mats(D) {
  const roof = D(roofTexture())
  roof.repeat.set(2, 1)
  const det = detailMats(D)
  const out = {
    roof: D(new THREE.MeshStandardMaterial({ map: roof, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide })),
    storeWall: D(new THREE.MeshStandardMaterial({ map: D(wallTexture('#e8dcc0', 7)), roughness: 0.9 })),
    plankWall: D(new THREE.MeshStandardMaterial({ map: D(wallTexture('#8a6644', 19)), roughness: 0.95 })),
    dark: D(new THREE.MeshStandardMaterial({ color: '#15110e', roughness: 1 })),
    poster: D(new THREE.MeshStandardMaterial({ map: D(posterTexture()), roughness: 0.9 })),
    roofs: ['#b86a50', '#8c9096', '#a85a48', '#7f8a94'].map((c) => D(new THREE.MeshStandardMaterial({ map: roof, color: c, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }))),
    houseWall: D(new THREE.MeshStandardMaterial({ map: D(wallTexture('#9cc0dc', 13)), roughness: 0.9 })),
    trim: D(new THREE.MeshStandardMaterial({ color: '#f1ece0', roughness: 0.8 })),
    wood: D(new THREE.MeshStandardMaterial({ color: '#6a4a30', roughness: 0.85 })),
    concrete: D(new THREE.MeshStandardMaterial({ color: '#8a8780', roughness: 0.95 })),
    grille: D(new THREE.MeshStandardMaterial({ color: '#2f5a3a', roughness: 0.5, metalness: 0.4 })),
    shelves: D(new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: D(shelvesTexture()), emissiveIntensity: 0.85 })),
    sachets: D(new THREE.MeshStandardMaterial({ map: D(sachetTexture()), emissive: '#ffffff', emissiveIntensity: 0.25, transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.4 })),
    kitchen: D(new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: D(kitchenTexture()), emissiveIntensity: 1 })),
    spillCool: D(new THREE.MeshBasicMaterial({ map: D(spillTexture()), color: '#dfeeff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -6 })),
    spillWarm: D(new THREE.MeshBasicMaterial({ map: D(spillTexture()), color: '#ffc880', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.5, polygonOffset: true, polygonOffsetFactor: -6 })),
    sign: (() => {
      const t = D(signTexture())
      return D(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: '#ffffff', emissiveIntensity: 1.2, roughness: 0.4 }))
    })(),
    signBox: D(new THREE.MeshStandardMaterial({ color: '#d8d8d4', roughness: 0.5, metalness: 0.3 })),
    awning: (() => {
      const t = D(awningTexture())
      t.repeat.set(2, 1)
      return D(new THREE.MeshStandardMaterial({ map: t, roughness: 0.8, side: THREE.DoubleSide }))
    })(),
    pot: D(new THREE.MeshStandardMaterial({ color: '#b8bcc0', roughness: 0.3, metalness: 0.8 })),
    jug: D(new THREE.MeshStandardMaterial({ color: '#3aa0e0', roughness: 0.2, transparent: true, opacity: 0.85 })),
    shade: D(new THREE.MeshStandardMaterial({ color: '#2f5a3a', roughness: 0.5, metalness: 0.5, side: THREE.DoubleSide })),
    pool: D(new THREE.MeshBasicMaterial({ map: D(poolTexture()), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.55, polygonOffset: true, polygonOffsetFactor: -6 })),
    tube: D(new THREE.MeshBasicMaterial({ color: '#eef6ff' })),
    bulb: D(new THREE.MeshBasicMaterial({ color: '#ffd9a0' })),
    window: D(new THREE.MeshBasicMaterial({ color: '#ffb766' })),
    curtain: D(new THREE.MeshBasicMaterial({ color: '#e0803a', transparent: true, opacity: 0.85 })),
    jar: D(new THREE.MeshStandardMaterial({ color: '#d8f0ff', roughness: 0.1, transparent: true, opacity: 0.55 })),
    lid: D(new THREE.MeshStandardMaterial({ color: '#d03030', roughness: 0.5 })),
    candy: D(new THREE.MeshStandardMaterial({ color: '#ffb030', emissive: '#663300', roughness: 0.4 })),
    warmGlow: D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(255,200,130,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.7 })),
    coolGlow: D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(220,240,255,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.45 })),
    parol: D(new THREE.MeshBasicMaterial({ color: '#ff5a3c', side: THREE.DoubleSide })),
    parolGlow: D(new THREE.SpriteMaterial({ map: D(glowTexture('rgba(255,140,90,1)')), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true })),
  }
  // the weathered surfaces and the props' materials (storeDetail.js) replace the plain ones
  out.shelves.emissiveMap = det.shelvesMap
  return Object.assign(out, det)
}

function box(g, w, h, d, mat, x, y, z) {
  const geo = new THREE.BoxGeometry(w, h, d)
  if (mat.userData?.planar) planarUV(geo, x, y, z) // texture at its real size, lined up across boxes
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true
  m.receiveShadow = true
  g.add(m)
  return m
}

// A wall in the x-y plane at depth z, thickness t, with a rectangular hole.
function wallWithHole(g, W, H, t, z, hole, mat) {
  const [hx0, hx1, hy0, hy1] = hole
  box(g, hx0 + W / 2, H, t, mat, (-W / 2 + hx0) / 2, H / 2, z) // left of the hole
  box(g, W / 2 - hx1, H, t, mat, (W / 2 + hx1) / 2, H / 2, z) // right
  box(g, hx1 - hx0, hy0, t, mat, (hx0 + hx1) / 2, hy0 / 2, z) // below
  box(g, hx1 - hx0, H - hy1, t, mat, (hx0 + hx1) / 2, (H + hy1) / 2, z) // above
}

// After the reference photo of a barrio sari-sari store and carinderia, left to
// right as you face it: the lamp post on the slab's corner; the carinderia (a
// plank wall with a wide open serving window, a counter in front with pots,
// the ulam list taped up, a water jug); the door; the store window crammed with
// lit shelves and sachet strips under a propped-up GI flap, the lightbox sign
// above it; benches along the front. A rusty patchwork GI roof over it all.
// Built in its own units (a person about 1.5 tall); scaled by STORE.k.
function sariSariStore(m, time, D) {
  const g = new THREE.Group()
  const W = STORE.w // 6.4 along the front
  const Dd = STORE.d
  const H = 2.6
  const SLAB = 0.06
  const T = 0.1
  const front = Dd / 2
  const inner = new THREE.Group()
  inner.position.y = SLAB
  g.add(inner)
  // concrete slab with a wide apron
  box(g, W + 0.8, SLAB, Dd + STORE.apron + 0.2, m.concrete, 0, SLAB / 2, (STORE.apron - 0.2) / 2)
  // ---- walls: back, sides, and the front in three parts ----
  box(inner, W, H, T, m.storeWall, 0, H / 2, -front + T / 2)
  box(inner, T, H, Dd, m.plankWall, -W / 2 + T / 2, H / 2, 0)
  box(inner, T, H, Dd, m.storeWall, W / 2 - T / 2, H / 2, 0)
  const zf = front - T / 2
  // carinderia part (x -3.2 .. -0.95): plank wall with a wide serving window
  const cw = [-2.95, -1.25, 0.95, 2.0] // serving window x0, x1, y0, y1
  const doorX = [-0.95, -0.15]
  const sw = [0.15, 3.0, 0.9, 2.05] // store window
  const part = (x0, x1, hole, mat) => {
    // a front wall piece from x0 to x1 with an optional hole [hx0, hx1, hy0, hy1]
    if (!hole) return box(inner, x1 - x0, H, T, mat, (x0 + x1) / 2, H / 2, zf)
    const [hx0, hx1, hy0, hy1] = hole
    if (hx0 > x0) box(inner, hx0 - x0, H, T, mat, (x0 + hx0) / 2, H / 2, zf)
    if (x1 > hx1) box(inner, x1 - hx1, H, T, mat, (hx1 + x1) / 2, H / 2, zf)
    box(inner, hx1 - hx0, hy0, T, mat, (hx0 + hx1) / 2, hy0 / 2, zf)
    box(inner, hx1 - hx0, H - hy1, T, mat, (hx0 + hx1) / 2, (H + hy1) / 2, zf)
  }
  part(-W / 2, doorX[0], cw, m.plankWall)
  part(doorX[0], doorX[1], [doorX[0], doorX[1], 0, 2.05], m.storeWall)
  part(doorX[1], W / 2, sw, m.storeWall)
  // the carinderia's dark dining room behind its window, and the window frame
  const dining = new THREE.Mesh(new THREE.PlaneGeometry(cw[1] - cw[0] + 0.4, H - 0.2), m.kitchen)
  dining.position.set((cw[0] + cw[1]) / 2, H / 2, -front + T + 0.03)
  inner.add(dining)
  for (const [w, h, x, y] of [[cw[1] - cw[0] + 0.12, 0.06, (cw[0] + cw[1]) / 2, cw[3]], [cw[1] - cw[0] + 0.12, 0.06, (cw[0] + cw[1]) / 2, cw[2]], [0.06, cw[3] - cw[2], cw[0], (cw[2] + cw[3]) / 2], [0.06, cw[3] - cw[2], cw[1], (cw[2] + cw[3]) / 2]]) box(inner, w, h, 0.06, m.trim, x, y, front + 0.02)
  // the door, closed
  const door = new THREE.Mesh(new THREE.PlaneGeometry(doorX[1] - doorX[0] - 0.04, 2.0), m.wood)
  door.position.set((doorX[0] + doorX[1]) / 2, 1.0, front - 0.02)
  inner.add(door)
  // the ulam list and a water dispenser jug between the window and the door
  const poster = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.62), m.poster)
  poster.position.set(-1.1 + 0.05, 1.55, front + 0.01)
  poster.position.x = cw[1] + 0.14 + 0.01
  poster.scale.x = 0.55
  inner.add(poster)
  const jug = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.42, 14), m.jug)
  jug.position.set(cw[1] + 0.2, 1.05 + 0.21, front + 0.35)
  inner.add(jug)
  // the carinderia counter out front with the pots of the day's ulam
  const ccx = (cw[0] + cw[1]) / 2 + 0.15
  box(inner, cw[1] - cw[0] + 0.5, 0.95, 0.55, m.plankWall, ccx, 0.475, front + 0.4)
  box(inner, cw[1] - cw[0] + 0.6, 0.05, 0.65, m.wood, ccx, 0.97, front + 0.4)
  for (let i = 0; i < 5; i++) {
    const big = i === 0
    const pot = new THREE.Mesh(new THREE.CylinderGeometry(big ? 0.17 : 0.13, big ? 0.15 : 0.12, big ? 0.28 : 0.16, 14), m.pot)
    pot.position.set(cw[0] + 0.1 + i * 0.42, 1.0 + (big ? 0.14 : 0.08), front + 0.4)
    inner.add(pot)
    const lid = new THREE.Mesh(new THREE.SphereGeometry(big ? 0.175 : 0.135, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.pot)
    lid.scale.y = 0.35
    lid.position.set(pot.position.x, pot.position.y + (big ? 0.14 : 0.08), pot.position.z)
    inner.add(lid)
  }
  // ---- the store: shelves wall to wall, lit by a tube light ----
  const ww = sw[1] - sw[0]
  const wx = (sw[0] + sw[1]) / 2
  const back = new THREE.Mesh(new THREE.PlaneGeometry(ww + 0.3, H - 0.25), m.shelves)
  back.position.set(wx, H / 2, -front + T + 0.02)
  inner.add(back)
  for (const sx of [sw[0] - 0.1, sw[1] + 0.1]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(Dd - 0.3, H - 0.4), m.shelves)
    side.position.set(sx, H / 2, 0)
    side.rotation.y = sx < wx ? Math.PI / 2 : -Math.PI / 2
    inner.add(side)
  }
  box(inner, T, H, Dd, m.storeWall, sw[0] - 0.15, H / 2, 0) // between the store and the door
  box(inner, 1.4, 0.04, 0.04, m.tube, wx, H - 0.15, front - 0.5)
  // a dark shelf unit in the middle, like the photo's
  box(inner, 0.35, 1.2, 0.3, m.dark, wx + 0.2, sw[2] + 0.6, front - 0.6)
  // the ledge, candy jars
  box(inner, ww + 0.1, 0.05, 0.42, m.wood, wx, sw[2] - 0.02, front + 0.12)
  for (let i = 0; i < 5; i++) {
    const x = sw[0] + 0.3 + i * 0.55
    const jar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.2, 12), m.jar)
    jar.position.set(x, sw[2] + 0.11, front + 0.14)
    inner.add(jar)
    const candy = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.11, 10), m.candy)
    candy.position.set(x, sw[2] + 0.06, front + 0.14)
    inner.add(candy)
    const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.03, 12), m.lid)
    lid.position.set(x, sw[2] + 0.225, front + 0.14)
    inner.add(lid)
  }
  // sachet strips hanging all across the top of the window
  for (let i = 0; i < 16; i++) {
    const len = 0.45 + (i % 3) * 0.12
    const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.11, len), m.sachets)
    strip.position.set(sw[0] + 0.12 + i * ((ww - 0.24) / 15), sw[3] - len / 2 - 0.02, front - 0.1)
    inner.add(strip)
  }
  // the GI flap over the window, hinged at the top and propped out on two sticks
  const flap = new THREE.Mesh(new THREE.BoxGeometry(ww + 0.3, 0.03, 1.0), m.roof)
  flap.geometry.translate(0, 0, 0.5)
  flap.position.set(wx, sw[3] + 0.08, front + 0.02)
  flap.rotation.x = 0.38
  flap.castShadow = true
  inner.add(flap)
  for (const sx of [sw[0] + 0.05, sw[1] - 0.05]) {
    const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.45, 6), m.wood)
    stick.position.set(sx, sw[2] + 0.45, front + 0.55)
    stick.rotation.x = 0.66
    inner.add(stick)
  }
  // striped awning over the carinderia and the door
  const awnW = doorX[1] + W / 2 + 0.2
  const awn = new THREE.Mesh(new THREE.PlaneGeometry(awnW, 0.55), m.awning)
  awn.position.set(-W / 2 - 0.2 + awnW / 2, H + 0.02, front + 0.3)
  awn.rotation.x = -1.0
  inner.add(awn)
  // ---- roof: patchwork GI sheets, one slope, a deep overhang ----
  const sheets = 4
  for (let i = 0; i < sheets; i++) {
    const sw2 = (W + 0.8) / sheets
    const sheet = box(inner, sw2 + 0.04, 0.04, Dd + 1.4, m.roofs[i % m.roofs.length], -W / 2 - 0.4 + sw2 * (i + 0.5), H + 0.14 + (i % 2) * 0.012, 0.35)
    sheet.rotation.x = 0.13
  }
  for (const x of [-W / 2 - 0.25, doorX[0], W / 2 + 0.25]) box(inner, 0.09, H, 0.09, m.wood, x, H / 2, front + 1.0)
  // ---- the lightbox sign over the store window, standing on the roof ----
  const signW = ww + 0.5
  box(inner, signW + 0.14, 0.8, 0.18, m.signBox, wx, H + 0.72, front + 0.6)
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(signW, 0.7), m.sign)
  sign.position.set(wx, H + 0.72, front + 0.695)
  inner.add(sign)
  for (const x of [wx - signW / 2 + 0.2, wx + signW / 2 - 0.2]) box(inner, 0.05, 0.4, 0.05, m.signBox, x, H + 0.25, front + 0.6)
  // ---- benches (bangko) along the front ----
  for (const [bx, bw] of [[wx - 0.6, 1.4], [W / 2 - 0.2, 1.1]]) {
    const bz = front + (bx < 0 ? 1.2 : 1.35)
    box(inner, bw, 0.05, 0.3, m.wood, bx, 0.45, bz)
    for (const lx of [-bw / 2 + 0.1, bw / 2 - 0.1]) box(inner, 0.06, 0.42, 0.26, m.wood, bx + lx, 0.21, bz)
  }
  // ---- the lamp post at the left front corner of the slab ----
  const px = -W / 2 - 0.25
  const pz = front + STORE.apron - 0.35
  box(inner, 0.16, 3.2, 0.16, m.wood, px, 1.6, pz)
  box(inner, 0.6, 0.07, 0.07, m.wood, px + 0.28, 3.12, pz)
  const shade = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.18, 16, 1, true), m.shade)
  shade.position.set(px + 0.55, 3.0, pz)
  inner.add(shade)
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), m.bulb)
  bulb.position.set(px + 0.55, 2.92, pz)
  inner.add(bulb)
  const glow = new THREE.Sprite(m.warmGlow)
  glow.scale.setScalar(1.4)
  glow.position.copy(bulb.position)
  inner.add(glow)
  const pool = new THREE.Mesh(new THREE.CircleGeometry(1.6, 32), m.pool)
  pool.rotation.x = -Math.PI / 2
  pool.position.set(px + 0.7, 0.012, pz - 0.2)
  inner.add(pool)
  const tubeGlow = new THREE.Sprite(m.coolGlow)
  tubeGlow.scale.set(ww * 0.9, 1.2, 1)
  tubeGlow.position.set(wx, (sw[2] + sw[3]) / 2, front + 0.05)
  inner.add(tubeGlow)
  // the real lamp (middle tile only) goes under the shade; and one inside the store
  g.userData.lampAt = new THREE.Vector3(px + 0.55, SLAB + 2.85, pz)
  g.userData.shopAt = new THREE.Vector3(wx, SLAB + 1.6, front + 0.6)
  // the light falling out of the two windows onto the apron and the ground
  const spill = (mat, x0, x1, depth) => {
    const s = new THREE.Mesh(new THREE.PlaneGeometry(x1 - x0 + 0.6, depth), mat)
    s.rotation.x = -Math.PI / 2
    s.position.set((x0 + x1) / 2, 0.015, front + depth / 2)
    inner.add(s)
  }
  spill(m.spillCool, sw[0], sw[1], 2.6)
  spill(m.spillWarm, cw[0], cw[1], 2.2)
  // the carinderia's own light (middle copy): warm, inside its window
  g.userData.kitchenAt = new THREE.Vector3((cw[0] + cw[1]) / 2, SLAB + 1.7, front - 0.3)
  // the clutter: cooler, crates, LPG, sacks, chairs, plants, signs, meter and wires
  storeDetails(inner, m, { W, Dd, H, sw, cw, doorX, apron: STORE.apron, pole: storeLocal(POLE_X, STORE_POLE_Z) })
  return g
}

function litHouse(m, time, D) {
  const g = new THREE.Group()
  const W = HOUSE.w
  const Dd = HOUSE.d
  const RAISE = 0.55 // on low posts, a step up
  const H = 2.2
  for (const [x, z] of [[-W / 2, -Dd / 2], [W / 2, -Dd / 2], [-W / 2, Dd / 2], [W / 2, Dd / 2]]) box(g, 0.14, RAISE, 0.14, m.concrete, x * 0.95, RAISE / 2, z * 0.95)
  box(g, W, 0.1, Dd, m.wood, 0, RAISE, 0)
  const inner = new THREE.Group()
  inner.position.y = RAISE + 0.05
  g.add(inner)
  const T = 0.1
  // front: a door on the left, a window on the right (warm light inside)
  const door = [-1.2, -0.45, 0, 1.75]
  const win = [0.2, 1.15, 0.85, 1.6]
  // front wall built around two holes: split at x = -0.2
  const front = new THREE.Group()
  inner.add(front)
  const z = Dd / 2 - T / 2
  box(front, W / 2 + door[0], H, T, m.houseWall, (-W / 2 + door[0]) / 2, H / 2, z)
  box(front, door[1] - door[0], H - door[3], T, m.houseWall, (door[0] + door[1]) / 2, (H + door[3]) / 2, z)
  box(front, win[0] - door[1], H, T, m.houseWall, (door[1] + win[0]) / 2, H / 2, z)
  box(front, win[1] - win[0], win[2], T, m.houseWall, (win[0] + win[1]) / 2, win[2] / 2, z)
  box(front, win[1] - win[0], H - win[3], T, m.houseWall, (win[0] + win[1]) / 2, (H + win[3]) / 2, z)
  box(front, W / 2 - win[1], H, T, m.houseWall, (win[1] + W / 2) / 2, H / 2, z)
  box(inner, W, H, T, m.houseWall, 0, H / 2, -Dd / 2 + T / 2)
  box(inner, T, H, Dd, m.houseWall, -W / 2 + T / 2, H / 2, 0)
  box(inner, T, H, Dd, m.houseWall, W / 2 - T / 2, H / 2, 0)
  // warm light inside: a glowing back plane and a curtain half across the window
  const inside = new THREE.Mesh(new THREE.PlaneGeometry(W - 0.2, H), m.window)
  inside.position.set(0, H / 2, -Dd / 2 + T + 0.02)
  inner.add(inside)
  const curtain = new THREE.Mesh(new THREE.PlaneGeometry(0.45, win[3] - win[2]), m.curtain)
  curtain.position.set(win[0] + 0.24, (win[2] + win[3]) / 2, Dd / 2 - T - 0.03)
  inner.add(curtain)
  // window and door frames
  for (const [x0, x1, y0, y1] of [door, win]) {
    box(inner, x1 - x0 + 0.1, 0.06, 0.06, m.trim, (x0 + x1) / 2, y1 + 0.03, Dd / 2 + 0.01)
    box(inner, 0.06, y1 - y0, 0.06, m.trim, x0 - 0.02, (y0 + y1) / 2, Dd / 2 + 0.01)
    box(inner, 0.06, y1 - y0, 0.06, m.trim, x1 + 0.02, (y0 + y1) / 2, Dd / 2 + 0.01)
  }
  const glow = new THREE.Sprite(m.warmGlow)
  glow.scale.setScalar(2.2)
  glow.position.set((win[0] + win[1]) / 2, (win[2] + win[3]) / 2, Dd / 2 + 0.1)
  inner.add(glow)
  // concrete steps up to the door
  for (let i = 0; i < 2; i++) box(g, 0.9, 0.2 + i * 0.2, 0.35 - i * 0.0, m.concrete, (door[0] + door[1]) / 2, (0.2 + i * 0.2) / 2, Dd / 2 + 0.45 - i * 0.3)
  // gable roof of GI sheet: two slopes meeting over the middle (ridge along x)
  const RISE = 0.85
  const half = Dd / 2 + 0.45
  const slope = Math.hypot(half, RISE)
  for (const s of [-1, 1]) {
    const r = new THREE.Mesh(new THREE.BoxGeometry(W + 0.5, 0.04, slope), m.roof)
    r.position.set(0, H + RISE / 2, s * half / 2)
    r.rotation.x = s * Math.atan2(RISE, half)
    r.castShadow = true
    inner.add(r)
  }
  // gable triangles
  const tri = new THREE.Shape([new THREE.Vector2(-Dd / 2, 0), new THREE.Vector2(Dd / 2, 0), new THREE.Vector2(0, RISE * (Dd / 2) / half)])
  for (const s of [-1, 1]) {
    const gm = new THREE.Mesh(new THREE.ShapeGeometry(tri), m.houseWall)
    gm.rotation.y = Math.PI / 2
    gm.position.set(s * (W / 2 - T / 2), H, 0)
    gm.material = m.houseWall
    gm.geometry.computeVertexNormals()
    inner.add(gm)
    // both sides visible
    const back = gm.clone()
    back.rotation.y = -Math.PI / 2
    inner.add(back)
  }
  // parol in the window
  const star = new THREE.Shape()
  for (let i = 0; i < 10; i++) {
    const a = Math.PI / 2 + (i / 10) * Math.PI * 2
    const rr = i % 2 ? 0.1 : 0.25
    star[i ? 'lineTo' : 'moveTo'](Math.cos(a) * rr, Math.sin(a) * rr)
  }
  const parol = new THREE.Mesh(new THREE.ExtrudeGeometry(star, { depth: 0.05, bevelEnabled: false }), m.parol)
  parol.position.set((win[0] + win[1]) / 2 + 0.12, win[3] - 0.25, Dd / 2 + 0.06)
  inner.add(parol)
  const pg = new THREE.Sprite(m.parolGlow)
  pg.scale.setScalar(1.2)
  pg.position.copy(parol.position).add(new THREE.Vector3(0, 0, 0.08))
  inner.add(pg)
  // Christmas lights: along the front eave, down the corners, round the window and door
  const y0 = RAISE + 0.05
  const eave = y0 + H + 0.02
  const fz = Dd / 2 + 0.42
  const V = (x, y, zz = fz) => new THREE.Vector3(x, y, zz)
  const lines = [
    [V(-W / 2 - 0.2, eave), V(W / 2 + 0.2, eave)],
    [V(-W / 2 - 0.05, eave, Dd / 2 + 0.06), V(-W / 2 - 0.05, y0 + 0.1, Dd / 2 + 0.06)],
    [V(W / 2 + 0.05, eave, Dd / 2 + 0.06), V(W / 2 + 0.05, y0 + 0.1, Dd / 2 + 0.06)],
    [V(win[0] - 0.06, y0 + win[3] + 0.08, Dd / 2 + 0.08), V(win[1] + 0.06, y0 + win[3] + 0.08, Dd / 2 + 0.08), V(win[1] + 0.06, y0 + win[2] - 0.06, Dd / 2 + 0.08), V(win[0] - 0.06, y0 + win[2] - 0.06, Dd / 2 + 0.08), V(win[0] - 0.06, y0 + win[3] + 0.08, Dd / 2 + 0.08)],
    [V(door[0] - 0.06, y0, Dd / 2 + 0.08), V(door[0] - 0.06, y0 + door[3] + 0.08, Dd / 2 + 0.08), V(door[1] + 0.06, y0 + door[3] + 0.08, Dd / 2 + 0.08), V(door[1] + 0.06, y0, Dd / 2 + 0.08)],
  ]
  g.add(stringLights(lines, time, D))
  return g
}

// The corner: road + both buildings, in tile coordinates. Returns the group and
// where the store's lamp should go (for the one real light in the middle tile).
export function createBarrio(time, D) {
  const m = mats(D)
  const group = new THREE.Group()
  group.name = 'barrio'
  group.add(createSideRoad(D))
  const place = (b, obj) => {
    obj.position.set(b.x, 0, b.z)
    obj.scale.setScalar(b.k)
    obj.rotation.y = Math.PI / 2 // its front (+z) to the road (+x)
    group.add(obj)
    return obj
  }
  const store = place(STORE, sariSariStore(m, time, D))
  place(HOUSE, litHouse(m, time, D))
  const yard = createYard(m, D)
  group.add(yard.group)
  // the posts and their lights (each lamp its own materials, so each can fail its own way)
  const lamps = []
  const poles = new THREE.Group()
  group.add(poles)
  for (const p of POLES) {
    const pg = new THREE.Group()
    pg.position.set(POLE_X, 0, p.z)
    pg.scale.setScalar(POLE_K)
    pg.rotation.y = Math.PI / 2 // crossarm across the road, the lamp arm over it (+x)
    poles.add(pg)
    const lamp = {
      state: p.state,
      bulb: D(new THREE.MeshBasicMaterial({ color: '#fff1d0' })),
      glow: D(new THREE.SpriteMaterial({ map: m.warmGlow.map, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8, color: '#ffe8c0' })),
      pool: D(m.pool.clone()),
      seed: p.z * 0.37,
      at: null,
    }
    lamp.at = utilityPole(pg, m, 0, 0, lamp) // the bulb's place, pole-local
    lamps.push(lamp)
  }
  // the wires along the road, post to post: three lines across the crossarm
  for (let i = 0; i + 1 < POLES.length; i++) {
    for (const dx of [-0.5, 0, 0.5]) {
      const y = 5.09 * POLE_K
      wire(poles, m, new THREE.Vector3(POLE_X + dx * POLE_K, y, POLES[i].z), new THREE.Vector3(POLE_X + dx * POLE_K, y, POLES[i + 1].z), 1.1, 0.025)
    }
  }
  const strings = []
  group.traverse((o) => o.isPoints && strings.push(o.material))
  // Day: lights off (the store's shelves still read, lit by daylight through the
  // window). Golden hour: the lights are coming on. Night: everything glowing.
  const LOOK = {
    day: { lights: false, warm: 0, cool: 0, window: '#4a3a2a', parol: 0, shelves: 0.4, sign: 0.12, pool: 0 },
    golden: { lights: true, warm: 0.45, cool: 0.25, window: '#d89a58', parol: 0.5, shelves: 0.8, sign: 0.6, pool: 0.2 },
    night: { lights: true, warm: 0.8, cool: 0.5, window: '#ffb766', parol: 1, shelves: 1.1, sign: 1.25, pool: 0.6 },
  }
  function setTimeOfDay(tod) {
    const L = LOOK[tod] || LOOK.night
    for (const mt of strings) mt.visible = L.lights
    m.warmGlow.opacity = L.warm
    m.coolGlow.opacity = L.cool
    m.window.color.set(L.window)
    m.curtain.color.set(L.window).lerp(new THREE.Color('#e0803a'), 0.5)
    m.parolGlow.opacity = L.parol
    m.shelves.emissiveIntensity = L.shelves
    m.kitchen.emissiveIntensity = L.shelves * 0.9
    m.spillCool.opacity = L.pool * 0.75
    m.spillWarm.opacity = L.pool * 0.75
    m.sign.emissiveIntensity = L.sign
    m.pool.opacity = L.pool
    m.bulb.color.set(L.lights ? '#ffd9a0' : '#c8c0b0')
    lampsOn = { day: 0, golden: 0.35, night: 1 }[tod] ?? 1
    yard.setLevel({ day: 0.25, golden: 0.6, night: 1 }[tod] ?? 1)
    update(lastT)
  }
  // street lights: how bright each is now (0..1) by its state
  let lampsOn = 1
  let lastT = 0
  const hash = (x) => {
    const s = Math.sin(x * 127.1) * 43758.5453
    return s - Math.floor(s)
  }
  function level(l, t) {
    if (l.state === 'dead') return 0
    if (l.state === 'blink') {
      // on for a few seconds, off for a moment, a stutter coming back on
      const c = (t + l.seed) % 5.3
      if (c < 3.6) return 1
      if (c < 4.4) return 0.03
      return hash(Math.floor(t * 18)) > 0.5 ? 1 : 0.05
    }
    if (l.state === 'flicker') {
      // a dying tube: mostly on with fast jitter, now and then dropping out
      const fast = hash(Math.floor(t * 24) + l.seed)
      const slow = hash(Math.floor(t * 2.5) + l.seed * 3)
      if (slow < 0.25) return fast > 0.6 ? 0.8 : 0.04
      return 0.65 + fast * 0.35
    }
    return 1
  }
  function update(t) {
    lastT = t
    yard.update(t)
    for (const l of lamps) {
      const k = level(l, t) * lampsOn
      l.k = k
      l.bulb.color.set(k > 0.1 ? '#fff6e0' : '#6a665e').multiplyScalar(0.3 + 0.7 * Math.max(k, 0.05))
      l.glow.opacity = k
      l.pool.opacity = 0.7 * k
      if (l.light) l.light.intensity = l.light.userData.full * k
    }
  }
  // real lights for the middle copy's lamps (the working and flickering ones)
  function addLights() {
    yard.addLights()
    for (const l of lamps) {
      if (l.state === 'dead') continue
      const light = new THREE.PointLight('#ffe2b8', 0, 22, 1.4)
      light.userData.full = 26
      light.position.copy(l.at)
      l.holder.add(light)
      l.light = light
    }
  }
  return { group, store, setTimeOfDay, update, addLights, lamps }
}
