// Weathered textures and the everyday clutter of a barrio sari-sari store:
// painted hollow-block walls with water streaks and peeling paint, grey
// weathered planks, rusty corrugated GI, cracked concrete, shelves crammed with
// goods, and the props round it (a cooler, crates of bottles, LPG tanks, rice
// sacks, bottled gasoline, monobloc chairs, potted plants, a broom, a water
// drum, hand-painted signs, the electric meter and the wires to the posts).
// Everything is in the store's own units (a person about 1.5 tall).
import * as THREE from 'three'
import { fbm, normalMap, toTexture } from './ground.js'

const rand = (seed) => {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}
const canvas = (w, h) => {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  return c
}
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const clamp01 = (x) => Math.min(1, Math.max(0, x))

// A colour + normal texture pair from a per-pixel function, tiling `size` units.
function surface(S, size, pixel, strength) {
  const c = canvas(S, S)
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const hgt = new Float32Array(S * S)
  for (let py = 0; py < S; py++) {
    for (let px = 0; px < S; px++) {
      const i = py * S + px
      const [col, h] = pixel(px, py, i)
      img.data[i * 4] = col[0]
      img.data[i * 4 + 1] = col[1]
      img.data[i * 4 + 2] = col[2]
      img.data[i * 4 + 3] = 255
      hgt[i] = h
    }
  }
  g.putImageData(img, 0, 0)
  const rep = [1 / size, 1 / size]
  return { map: toTexture(c, { repeat: rep }), normalMap: toTexture(normalMap(hgt, S, S, strength), { srgb: false, repeat: rep }), canvas: c }
}

// Painted hollow blocks (CHB): a darker band below, cream above; the blocks show
// through the paint, rain has streaked it from the eaves, it peels in patches to
// grey cement, and mud splashes the foot.
function plasterWall(lower, upper, seed) {
  const S = 512
  const SIZE = 2.6
  const n = fbm(S, 6, 4, seed)
  const peel = fbm(S, 16, 3, seed + 5)
  const fine = fbm(S, 64, 2, seed + 9)
  const r = rand(seed)
  const streak = new Float32Array(S).map(() => 0)
  for (let k = 0; k < 40; k++) {
    const x = Math.floor(r() * S)
    const w = 2 + Math.floor(r() * 10)
    const a = 0.1 + r() * 0.25
    for (let j = 0; j < w; j++) streak[(x + j) % S] += a * (1 - j / w)
  }
  const L = hex(lower)
  const U = hex(upper)
  const CEMENT = hex('#8f8b82')
  const MUD = hex('#4a3a28')
  return surface(S, SIZE, (px, py, i) => {
    const y = ((S - py) / S) * SIZE // 0 at the ground
    const x = (px / S) * SIZE
    const band = y < 0.95
    let c = band ? L : U
    // the hollow blocks under the paint (0.4 x 0.2, running bond)
    const row = Math.floor(y / 0.2)
    const bx = (x + (row % 2) * 0.2) % 0.4
    const by = y % 0.2
    const groove = bx < 0.012 || by < 0.012
    let h = 0.5 + fine[i] * 0.06
    if (groove) h -= 0.12
    let shade = 0.86 + n[i] * 0.22 - (groove ? 0.06 : 0)
    // rain streaks from the top
    shade -= streak[px] * Math.pow(y / SIZE, 1.5) * 0.9
    // peeled paint: cement shows, with a pale chipped edge
    const p = peel[i] + (band ? 0.03 : 0)
    if (p > 0.745) {
      c = CEMENT
      h -= 0.08
    } else if (p > 0.73) {
      c = mix(c, [235, 230, 215], 0.6)
      h += 0.02
    }
    if (Math.abs(y - 0.95) < 0.015) c = mix(c, [40, 60, 50], 0.6) // the line where the two paints meet
    c = c.map((v) => v * shade)
    if (y < 0.3) c = mix(c, MUD, clamp01((0.3 - y) / 0.3) * (0.35 + n[i] * 0.4))
    return [c, h]
  }, 3)
}

// Weathered boards standing side by side: grain, knots, nail heads, gaps,
// greyed and darker toward the ground.
function planks(tint, seed, boardW = 0.24) {
  const S = 512
  const SIZE = 2
  const n = fbm(S, 8, 4, seed)
  const warp = fbm(S, 4, 3, seed + 3)
  const r = rand(seed)
  const T = hex(tint)
  const GREY = [128, 122, 112]
  const boards = []
  for (let x = 0; x < SIZE; ) {
    const w = boardW * (0.85 + r() * 0.3)
    boards.push({ x0: x, x1: Math.min(SIZE, x + w), shade: 0.8 + r() * 0.35, phase: r() * 50, grey: r() * 0.5, knot: [x + w * (0.3 + r() * 0.4), r() * SIZE] })
    x += w
  }
  boards[boards.length - 1].x1 = SIZE
  return surface(S, SIZE, (px, py, i) => {
    const x = (px / S) * SIZE
    const y = ((S - py) / S) * SIZE
    const b = boards.find((q) => x < q.x1) || boards[boards.length - 1]
    const edge = Math.min(x - b.x0, b.x1 - x)
    if (edge < 0.008) return [[30, 22, 16], 0]
    // grain: lines along the board, wavy, bending round the knot
    const kd = Math.hypot((x - b.knot[0]) * 3, y - b.knot[1])
    const grain = Math.sin((x - b.x0) * 260 + warp[i] * 18 + b.phase + 2 / (kd + 0.15))
    let c = T.map((v) => v * b.shade * (0.82 + grain * 0.07 + n[i] * 0.2))
    c = mix(c, GREY, clamp01(b.grey + n[i] * 0.4 - 0.2))
    if (kd < 0.05) c = c.map((v) => v * 0.45) // knot
    if (y < 0.25) c = c.map((v) => v * (0.75 + (y / 0.25) * 0.25)) // damp foot
    // nail heads near the top and bottom of each board
    for (const ny of [0.15, 1.85]) {
      const d = Math.hypot(x - (b.x0 + b.x1) / 2, y - ny)
      if (d < 0.012) return [[70, 60, 55], 0.9]
      if (d < 0.03) c = mix(c, [90, 50, 25], 0.5) // rust round the nail
    }
    return [c, 0.6 + grain * 0.04 + n[i] * 0.05 - (edge < 0.02 ? 0.15 : 0)]
  }, 4)
}

// Corrugated GI sheet: ridges along v (down the slope), zinc grey with rust
// patches and rust running down from the laps and nail lines.
function corrugated(seed) {
  const S = 512
  const SIZE = 1
  const n = fbm(S, 5, 4, seed)
  const fine = fbm(S, 40, 2, seed + 2)
  const r = rand(seed)
  const runs = new Float32Array(S)
  for (let k = 0; k < 30; k++) {
    const x = Math.floor(r() * S)
    const w = 3 + Math.floor(r() * 8)
    for (let j = 0; j < w; j++) runs[(x + j) % S] = Math.max(runs[(x + j) % S], (0.3 + r() * 0.5) * (1 - j / w))
  }
  const ZINC = hex('#a8adb0')
  const RUST = hex('#8a4520')
  const RUST2 = hex('#c07032')
  return surface(S, SIZE, (px, py, i) => {
    const x = (px / S) * SIZE
    const ridge = Math.sin(x * Math.PI * 2 * 13)
    let c = ZINC.map((v) => v * (0.8 + ridge * 0.12 + fine[i] * 0.12))
    const rust = clamp01((n[i] - 0.5) * 5) + runs[px] * (1 - py / S) * 0.6
    c = mix(c, mix(RUST, RUST2, fine[i]), clamp01(rust))
    return [c, ridge * 0.5 + 0.5 + fine[i] * 0.05]
  }, 6)
}

// Cast concrete: grey, blotchy, stained and cracked.
function concrete(seed) {
  const S = 512
  const SIZE = 3
  const n = fbm(S, 6, 5, seed)
  const fine = fbm(S, 80, 2, seed + 4)
  const c = canvas(S, S)
  const g = c.getContext('2d')
  const r = rand(seed)
  // cracks drawn first, then sampled as a mask
  g.fillStyle = '#000'
  g.fillRect(0, 0, S, S)
  g.strokeStyle = '#fff'
  for (let k = 0; k < 7; k++) {
    let x = r() * S
    let y = r() * S
    let a = r() * Math.PI * 2
    g.lineWidth = 1 + r() * 1.5
    g.beginPath()
    g.moveTo(x, y)
    for (let s = 0; s < 18; s++) {
      a += (r() - 0.5) * 0.9
      x += Math.cos(a) * 9
      y += Math.sin(a) * 9
      g.lineTo(x, y)
    }
    g.stroke()
  }
  const crack = g.getImageData(0, 0, S, S).data
  const BASE = hex('#8c8880')
  return surface(S, SIZE, (px, py, i) => {
    const k = crack[i * 4] / 255
    let col = BASE.map((v) => v * (0.82 + n[i] * 0.3 + (fine[i] - 0.5) * 0.12))
    if (n[i] < 0.38) col = col.map((v) => v * 0.85) // damp stains
    col = col.map((v) => v * (1 - k * 0.6))
    return [col, 0.5 + fine[i] * 0.1 - k * 0.3]
  }, 3)
}

// The shelves seen through the window: tins, bottles, noodle packs, soap,
// boxes, jars of biscuits, price tags on every board; brightest under the tube.
function shelvesTexture() {
  const W = 1024
  const H = 512
  const c = canvas(W, H)
  const g = c.getContext('2d')
  const r = rand(11)
  g.fillStyle = '#d9cfb4'
  g.fillRect(0, 0, W, H)
  const pick = (a) => a[Math.floor(r() * a.length)]
  const LABELS = ['#d8342c', '#f2c230', '#2f7fd0', '#3aa04a', '#f07a22', '#ffffff', '#8a3bb0', '#e85a9a', '#1f3f8a', '#b01c1c', '#ffe066']
  const rows = 6
  const rowH = H / rows
  for (let s = 0; s < rows; s++) {
    const base = (s + 1) * rowH - 8
    // the board and its lip
    g.fillStyle = '#6e4e32'
    g.fillRect(0, base, W, 8)
    g.fillStyle = 'rgba(0,0,0,0.25)'
    g.fillRect(0, base - 4, W, 4)
    let x = 3
    const kind = s % 3
    while (x < W - 20) {
      const type = r()
      const col = pick(LABELS)
      if (type < 0.3) {
        // a stack of tins: label band, shiny top
        const w = 16 + r() * 8
        const h = 22 + r() * 14
        const stack = 1 + Math.floor(r() * 3)
        for (let k = 0; k < stack && h * (k + 1) < rowH - 14; k++) {
          const y = base - h * (k + 1)
          g.fillStyle = '#b8bcc0'
          g.fillRect(x, y, w, h)
          g.fillStyle = col
          g.fillRect(x, y + h * 0.2, w, h * 0.6)
          g.fillStyle = 'rgba(255,255,255,0.7)'
          g.fillRect(x + 2, y + h * 0.4, w - 4, 2)
          g.fillStyle = 'rgba(255,255,255,0.35)'
          g.fillRect(x + 2, y + 1, 3, h - 2)
        }
        x += w + 2
      } else if (type < 0.5) {
        // bottles: body, neck, cap
        const n = 2 + Math.floor(r() * 4)
        const glass = pick(['#3a6a2a', '#5a3214', '#c8e0e8', '#d84020', '#e8e0a0'])
        for (let k = 0; k < n; k++) {
          const w = 11
          const h = 30 + (kind === 0 ? 10 : 0)
          g.fillStyle = glass
          g.beginPath()
          g.roundRect(x, base - h, w, h, 3)
          g.fill()
          g.fillRect(x + 3, base - h - 10, w - 6, 10)
          g.fillStyle = col
          g.fillRect(x, base - h * 0.6, w, h * 0.3)
          g.fillStyle = '#d8d020'
          g.fillRect(x + 2, base - h - 13, w - 4, 3)
          g.fillStyle = 'rgba(255,255,255,0.45)'
          g.fillRect(x + 2, base - h + 3, 2, h - 6)
          x += w + 2
        }
      } else if (type < 0.72) {
        // instant noodle / biscuit packs, leaning
        const w = 26 + r() * 16
        const h = 30 + r() * 20
        g.fillStyle = col
        g.beginPath()
        g.roundRect(x, base - h, w, h, 5)
        g.fill()
        g.fillStyle = pick(['#ffffff', '#ffe066', '#1a1a1a'])
        g.fillRect(x + 4, base - h + 8, w - 8, 5)
        g.fillRect(x + 4, base - h + 17, (w - 8) * 0.6, 3)
        g.fillStyle = 'rgba(255,255,255,0.3)'
        g.fillRect(x + 3, base - h + 2, w - 6, 2)
        x += w + 1
      } else if (type < 0.88) {
        // boxes: soap, matches, cigarettes
        const w = 18 + r() * 22
        const h = 16 + r() * 30
        g.fillStyle = col
        g.fillRect(x, base - h, w, h)
        g.fillStyle = 'rgba(255,255,255,0.6)'
        g.fillRect(x + 3, base - h + 4, w - 6, 3)
        g.fillStyle = 'rgba(0,0,0,0.2)'
        g.fillRect(x + w - 3, base - h, 3, h)
        x += w + 2
      } else {
        // a glass jar of biscuits with a coloured lid
        const w = 34
        const h = Math.min(rowH - 16, 48)
        g.fillStyle = 'rgba(230,240,245,0.75)'
        g.beginPath()
        g.roundRect(x, base - h, w, h, 6)
        g.fill()
        g.fillStyle = '#c88a40'
        for (let k = 0; k < 7; k++) g.fillRect(x + 4 + (k % 3) * 9, base - 10 - Math.floor(k / 3) * 10, 8, 8)
        g.fillStyle = col
        g.fillRect(x - 1, base - h - 5, w + 2, 6)
        x += w + 3
      }
    }
    // price tags along the board
    for (let t = 20; t < W; t += 70 + r() * 60) {
      g.fillStyle = '#fffbe8'
      g.fillRect(t, base + 1, 22, 7)
      g.fillStyle = '#c01818'
      g.fillRect(t + 3, base + 3, 14, 3)
    }
  }
  // the tube light from the top middle, falling off to the corners
  const grad = g.createRadialGradient(W / 2, 0, 40, W / 2, H * 0.4, W * 0.65)
  grad.addColorStop(0, 'rgba(255,255,255,0)')
  grad.addColorStop(1, 'rgba(0,0,0,0.55)')
  g.fillStyle = grad
  g.fillRect(0, 0, W, H)
  return toTexture(c)
}

// A hand-painted sign board: text lines on a painted background, aged.
export function paintedSign(lines, bg, fg, w = 512, h = 160, seed = 3) {
  const c = canvas(w, h)
  const g = c.getContext('2d')
  g.fillStyle = bg
  g.fillRect(0, 0, w, h)
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const step = h / (lines.length + 0.4)
  lines.forEach(([text, size, col], i) => {
    g.fillStyle = col || fg
    g.font = `bold ${size}px "Arial Black", Impact, sans-serif`
    g.fillText(text, w / 2, step * (i + 0.7))
  })
  // age: grime and flaked spots
  const r = rand(seed)
  for (let i = 0; i < 90; i++) {
    g.fillStyle = `rgba(${60 + r() * 40},${50 + r() * 30},${30},${0.05 + r() * 0.15})`
    g.beginPath()
    g.arc(r() * w, r() * h, 2 + r() * 14, 0, Math.PI * 2)
    g.fill()
  }
  const grad = g.createLinearGradient(0, 0, 0, h)
  grad.addColorStop(0, 'rgba(40,30,20,0.25)')
  grad.addColorStop(0.3, 'rgba(40,30,20,0)')
  grad.addColorStop(1, 'rgba(40,30,20,0.3)')
  g.fillStyle = grad
  g.fillRect(0, 0, w, h)
  g.strokeStyle = 'rgba(30,20,10,0.6)'
  g.lineWidth = 8
  g.strokeRect(4, 4, w - 8, h - 8)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}

// Snack bags clipped on a string: four designs side by side.
function bagsTexture() {
  const c = canvas(256, 96)
  const g = c.getContext('2d')
  const designs = [['#e8302a', '#ffd23a'], ['#2a6fd0', '#ffffff'], ['#f0a020', '#7a2a10'], ['#2a9a4a', '#ffe680']]
  designs.forEach(([bg, fg], k) => {
    const x = k * 64
    g.fillStyle = bg
    g.beginPath()
    g.roundRect(x + 4, 4, 56, 88, 6)
    g.fill()
    g.fillStyle = fg
    g.beginPath()
    g.ellipse(x + 32, 44, 18, 12, -0.3, 0, Math.PI * 2)
    g.fill()
    g.fillRect(x + 12, 70, 40, 6)
    g.fillStyle = 'rgba(255,255,255,0.35)'
    g.fillRect(x + 8, 8, 4, 80) // the shine of the foil
    g.fillStyle = 'rgba(0,0,0,0.25)'
    for (let z = 0; z < 7; z++) g.fillRect(x + 6 + z * 8, 4, 4, 3) // crimped top
  })
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

// The materials, keyed like barrio's (and replacing its plainer ones). userData.planar
// tells box() to map the texture by position, so it keeps its real size on any face.
export function detailMats(D) {
  const keep = (o) => {
    for (const v of Object.values(o)) if (v?.isTexture) D(v)
    return o
  }
  const std = (tex, opts = {}) => {
    keep(tex)
    const m = D(new THREE.MeshStandardMaterial({ map: tex.map, normalMap: tex.normalMap, ...opts }))
    m.userData.planar = true
    return m
  }
  const wall = plasterWall('#6fae93', '#e2d6ba', 7)
  const houseWall = plasterWall('#5e86a8', '#a8c8e0', 13)
  const wood = planks('#7a5a3c', 19)
  const darkWood = planks('#5a4028', 29, 0.3)
  const gi = corrugated(41)
  const slab = concrete(53)
  const roofCol = ['#d07860', '#c8ccd0', '#b86850', '#a8b0b8']
  return {
    storeWall: std(wall, { roughness: 0.92 }),
    houseWall: std(houseWall, { roughness: 0.92 }),
    plankWall: std(wood, { roughness: 0.95 }),
    wood: std(darkWood, { roughness: 0.9 }),
    concrete: std(slab, { roughness: 0.97 }),
    roofs: roofCol.map((c) => std(gi, { color: c, roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide })),
    roof: std(gi, { roughness: 0.55, metalness: 0.35, side: THREE.DoubleSide }),
    shelvesMap: D(shelvesTexture()),
    plastic: D(new THREE.MeshStandardMaterial({ color: '#f2f0ea', roughness: 0.45 })),
    cooler: D(new THREE.MeshStandardMaterial({ color: '#e8eef2', roughness: 0.35 })),
    coolerLid: D(new THREE.MeshStandardMaterial({ color: '#2a68b0', roughness: 0.4 })),
    crateRed: D(new THREE.MeshStandardMaterial({ color: '#c42420', roughness: 0.55 })),
    crateYellow: D(new THREE.MeshStandardMaterial({ color: '#e8b820', roughness: 0.55 })),
    bottleGlass: D(new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.15, metalness: 0.1 })),
    bottleClear: D(new THREE.MeshStandardMaterial({ color: '#cfe8e0', roughness: 0.1, transparent: true, opacity: 0.6 })),
    gas: D(new THREE.MeshStandardMaterial({ color: '#e8b818', roughness: 0.1, transparent: true, opacity: 0.85, emissive: '#3a2a00' })),
    lpgBlue: D(new THREE.MeshStandardMaterial({ color: '#2a58a8', roughness: 0.4, metalness: 0.4 })),
    lpgRed: D(new THREE.MeshStandardMaterial({ color: '#b82a22', roughness: 0.4, metalness: 0.4 })),
    steel: D(new THREE.MeshStandardMaterial({ color: '#8a8e92', roughness: 0.35, metalness: 0.85 })),
    sack: D(new THREE.MeshStandardMaterial({ map: D(paintedSign([['BIGAS', 70, '#1a5a2a'], ['25 KG', 40, '#c01818']], '#ece4cc', '#222', 256, 256, 8)), roughness: 0.95 })),
    drum: D(new THREE.MeshStandardMaterial({ color: '#2a7ab8', roughness: 0.5 })),
    potPlastic: D(new THREE.MeshStandardMaterial({ color: '#d8d2c0', roughness: 0.6 })),
    potRed: D(new THREE.MeshStandardMaterial({ color: '#a8402a', roughness: 0.8 })),
    leaf: D(new THREE.MeshStandardMaterial({ color: '#2f7a32', roughness: 0.7, side: THREE.DoubleSide })),
    leaf2: D(new THREE.MeshStandardMaterial({ color: '#5aa83a', roughness: 0.7, side: THREE.DoubleSide })),
    soil: D(new THREE.MeshStandardMaterial({ color: '#3a2a1c', roughness: 1 })),
    straw: D(new THREE.MeshStandardMaterial({ color: '#b89a5a', roughness: 0.9 })),
    cable: D(new THREE.MeshStandardMaterial({ color: '#141414', roughness: 0.6 })),
    pole: D(new THREE.MeshStandardMaterial({ color: '#9a968c', roughness: 0.9 })),
    meter: D(new THREE.MeshStandardMaterial({ color: '#c8ccc8', roughness: 0.4, metalness: 0.3 })),
    meterGlass: D(new THREE.MeshStandardMaterial({ color: '#dde8ee', roughness: 0.05, metalness: 0.2 })),
    bags: D(new THREE.MeshStandardMaterial({ map: D(bagsTexture()), roughness: 0.35, metalness: 0.2, side: THREE.DoubleSide, emissive: '#ffffff', emissiveIntensity: 0.12 })),
    noCredit: D(new THREE.MeshStandardMaterial({ map: D(paintedSign([['BAWAL ANG', 54], ['UTANG', 78, '#c01818']], '#f4efe0', '#1a1a1a', 512, 220, 5)), roughness: 0.8 })),
    eload: D(new THREE.MeshStandardMaterial({ map: D(paintedSign([['E-LOAD', 92, '#ffffff'], ['DITO', 54, '#ffe066']], '#c8201a', '#fff', 512, 256, 6)), roughness: 0.6 })),
    yelo: D(new THREE.MeshStandardMaterial({ map: D(paintedSign([['YELO', 92, '#1a4a9a'], ['ICE', 54, '#1a4a9a']], '#e8f4fa', '#1a4a9a', 384, 256, 7)), roughness: 0.6 })),
    gasSign: D(new THREE.MeshStandardMaterial({ map: D(paintedSign([['GASOLINA', 56, '#1a1a1a']], '#f2c230', '#111', 512, 110, 9)), roughness: 0.7 })),
  }
}

// Planar UVs for a box at (ox, oy, oz): each face takes the texture by its
// position, in units, so a texture keeps its size on big and small boxes alike
// and the band, planks and blocks line up across neighbouring boxes.
export function planarUV(geo, ox, oy, oz) {
  const pos = geo.attributes.position
  const nor = geo.attributes.normal
  const uv = geo.attributes.uv
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + ox
    const y = pos.getY(i) + oy
    const z = pos.getZ(i) + oz
    const ax = Math.abs(nor.getX(i))
    const ay = Math.abs(nor.getY(i))
    const az = Math.abs(nor.getZ(i))
    if (ay >= ax && ay >= az) uv.setXY(i, x, z)
    else if (ax >= az) uv.setXY(i, z, y)
    else uv.setXY(i, x, y)
  }
  uv.needsUpdate = true
}

// ---------- the props ----------
function mesh(parent, geo, mat, x, y, z, shadow = true) {
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = shadow
  m.receiveShadow = true
  parent.add(m)
  return m
}
const cyl = (r0, r1, h, seg = 14) => new THREE.CylinderGeometry(r0, r1, h, seg)

function cooler(p, m, x, z) {
  const g = new THREE.Group()
  g.position.set(x, 0, z)
  p.add(g)
  mesh(g, new THREE.BoxGeometry(0.95, 0.72, 0.6), m.cooler, 0, 0.4, 0)
  mesh(g, new THREE.BoxGeometry(0.97, 0.06, 0.62), m.coolerLid, 0, 0.79, 0)
  for (const [sx, sz] of [[-0.42, -0.24], [0.42, -0.24], [-0.42, 0.24], [0.42, 0.24]]) mesh(g, cyl(0.03, 0.03, 0.05, 8), m.cable, sx, 0.025, sz)
  const sign = mesh(g, new THREE.PlaneGeometry(0.5, 0.33), m.yelo, 0, 0.45, 0.305, false)
  sign.rotation.y = 0
  // a stack of plastic cups and a bottle on the lid
  mesh(g, cyl(0.035, 0.03, 0.18, 10), m.bottleClear, 0.3, 0.91, 0.1)
  mesh(g, cyl(0.04, 0.04, 0.26, 10), m.bottleGlass, -0.25, 0.95, -0.05)
}

function crateStack(p, m, x, z, rows, cols, seed) {
  const r = rand(seed)
  for (let c = 0; c < cols; c++) {
    for (let k = 0; k < rows; k++) {
      const mat = (c + k) % 3 === 0 ? m.crateYellow : m.crateRed
      const cx = x
      const cz = z + c * 0.4
      const y = k * 0.27
      const g = new THREE.Group()
      g.position.set(cx, y, cz)
      g.rotation.y = (r() - 0.5) * 0.12
      p.add(g)
      // an open crate: four sides and a bottom, the bottle tops showing
      mesh(g, new THREE.BoxGeometry(0.46, 0.03, 0.36), mat, 0, 0.015, 0)
      mesh(g, new THREE.BoxGeometry(0.46, 0.25, 0.025), mat, 0, 0.125, 0.17)
      mesh(g, new THREE.BoxGeometry(0.46, 0.25, 0.025), mat, 0, 0.125, -0.17)
      mesh(g, new THREE.BoxGeometry(0.025, 0.25, 0.36), mat, 0.22, 0.125, 0)
      mesh(g, new THREE.BoxGeometry(0.025, 0.25, 0.36), mat, -0.22, 0.125, 0)
      if (k === rows - 1) {
        for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) mesh(g, cyl(0.03, 0.035, 0.3, 8), m.bottleGlass, -0.15 + i * 0.1, 0.15, -0.1 + j * 0.1, false)
      }
    }
  }
}

function lpg(p, m, x, z, mat) {
  mesh(p, cyl(0.15, 0.15, 0.5), mat, x, 0.27, z)
  const top = mesh(p, new THREE.SphereGeometry(0.15, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat, x, 0.52, z)
  top.scale.y = 0.45
  mesh(p, cyl(0.09, 0.09, 0.08, 12), m.steel, x, 0.6, z) // collar
  mesh(p, cyl(0.025, 0.025, 0.06, 8), m.steel, x, 0.63, z)
  mesh(p, cyl(0.16, 0.16, 0.04, 14), m.steel, x, 0.02, z) // foot ring
}

function sack(p, m, x, y, z, rot) {
  const geo = new THREE.SphereGeometry(0.5, 16, 10)
  geo.scale(0.36, 0.15, 0.24)
  const s = mesh(p, geo, m.sack, x, y + 0.13, z)
  s.rotation.y = rot
}

function gasRack(p, m, x, z) {
  mesh(p, new THREE.BoxGeometry(0.5, 0.04, 0.22), m.wood, x, 0.55, z)
  mesh(p, new THREE.BoxGeometry(0.5, 0.04, 0.22), m.wood, x, 0.98, z)
  for (const sx of [-0.23, 0.23]) mesh(p, new THREE.BoxGeometry(0.04, 1.0, 0.2), m.wood, x + sx, 0.5, z)
  for (let row = 0; row < 2; row++) {
    for (let i = 0; i < 4; i++) {
      const y = row ? 1.0 : 0.57
      mesh(p, cyl(0.04, 0.04, 0.2, 10), m.gas, x - 0.15 + i * 0.1, y + 0.1, z, false)
      mesh(p, cyl(0.015, 0.02, 0.05, 8), m.gas, x - 0.15 + i * 0.1, y + 0.225, z, false)
      mesh(p, cyl(0.017, 0.017, 0.02, 8), m.crateRed, x - 0.15 + i * 0.1, y + 0.26, z, false)
    }
  }
  const sign = mesh(p, new THREE.PlaneGeometry(0.5, 0.11), m.gasSign, x, 1.1, z + 0.105, false)
  sign.rotation.x = -0.1
}

function chair(p, m, x, z, rot) {
  const g = new THREE.Group()
  g.position.set(x, 0, z)
  g.rotation.y = rot
  p.add(g)
  mesh(g, new THREE.BoxGeometry(0.44, 0.04, 0.42), m.plastic, 0, 0.43, 0)
  const back = mesh(g, new THREE.BoxGeometry(0.44, 0.42, 0.035), m.plastic, 0, 0.67, -0.21)
  back.rotation.x = -0.12
  for (const sx of [-0.19, 0.19]) {
    mesh(g, new THREE.BoxGeometry(0.035, 0.035, 0.34), m.plastic, sx, 0.56, 0) // arm rests
    for (const sz of [-0.17, 0.17]) {
      const leg = mesh(g, cyl(0.022, 0.028, 0.44, 8), m.plastic, sx * 1.08, 0.22, sz * 1.05)
      leg.rotation.z = sx > 0 ? -0.08 : 0.08
    }
  }
}

function plant(p, m, x, z, s, seed, potMat) {
  const r = rand(seed)
  mesh(p, cyl(0.14 * s, 0.11 * s, 0.24 * s), potMat, x, 0.12 * s, z)
  mesh(p, cyl(0.13 * s, 0.13 * s, 0.02, 12), m.soil, x, 0.23 * s, z, false)
  const n = 9 + Math.floor(r() * 5)
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + r() * 0.4
    const len = (0.35 + r() * 0.3) * s
    const geo = new THREE.SphereGeometry(0.5, 8, 6)
    geo.scale(0.09 * s, len, 0.03 * s)
    geo.translate(0, len / 2, 0)
    const leaf = mesh(p, geo, r() < 0.5 ? m.leaf : m.leaf2, x, 0.22 * s, z, false)
    leaf.rotation.set(0, a, 0)
    leaf.rotateX(0.35 + r() * 0.6)
  }
}

function broom(p, m, x, z) {
  const g = new THREE.Group()
  g.position.set(x, 0, z)
  g.rotation.x = -0.22
  p.add(g)
  // walis tingting: a fan of thin midribs tied at the top
  mesh(g, new THREE.ConeGeometry(0.16, 1.0, 12, 1, true), m.straw, 0, 0.5, 0).rotation.x = Math.PI
  mesh(g, cyl(0.035, 0.035, 0.12, 8), m.crateRed, 0, 1.0, 0)
}

function drum(p, m, x, z) {
  mesh(p, cyl(0.3, 0.3, 0.9, 18), m.drum, x, 0.45, z)
  for (const y of [0.25, 0.65]) mesh(p, new THREE.TorusGeometry(0.3, 0.015, 6, 24), m.drum, x, y, z).rotation.x = Math.PI / 2
  mesh(p, cyl(0.31, 0.31, 0.03, 18), m.coolerLid, x, 0.91, z)
  mesh(p, cyl(0.07, 0.06, 0.1, 10), m.plastic, x + 0.15, 0.97, z) // a dipper (tabo) on the lid
}

// A wire hanging between two points, sagging.
export function wire(p, m, a, b, sag, r = 0.012) {
  const pts = []
  for (let i = 0; i <= 16; i++) {
    const t = i / 16
    const v = new THREE.Vector3().lerpVectors(a, b, t)
    v.y -= sag * 4 * t * (1 - t)
    pts.push(v)
  }
  mesh(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, r, 5), m.cable, 0, 0, 0, false)
}

// A concrete electric post: crossarm with insulators (along z), a transformer
// can, and, given a lamp, a street light on an arm out over the road (+z):
// shade, bulb, glow and the pool of light on the ground. Returns the bulb's place.
export function utilityPole(p, m, x, z, lamp = null) {
  mesh(p, cyl(0.07, 0.11, 5.4, 10), m.pole, x, 2.7, z)
  mesh(p, new THREE.BoxGeometry(0.08, 0.08, 1.2), m.wood, x, 5.0, z)
  for (const dz of [-0.5, 0, 0.5]) mesh(p, cyl(0.03, 0.04, 0.1, 8), m.plastic, x, 5.09, z + dz)
  mesh(p, cyl(0.16, 0.16, 0.45, 12), m.pole, x + 0.18, 4.4, z) // a transformer can
  for (const y of [1.2, 2.0, 2.8]) mesh(p, new THREE.BoxGeometry(0.16, 0.02, 0.02), m.steel, x, y, z + 0.1) // climbing steps
  if (!lamp) return null
  // the arm: up from the post at 3.9, curving out 1.5 over the road
  const pts = [new THREE.Vector3(x, 3.9, z), new THREE.Vector3(x, 4.25, z + 0.5), new THREE.Vector3(x, 4.35, z + 1.2), new THREE.Vector3(x, 4.3, z + 1.55)]
  mesh(p, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, 0.035, 6), m.steel, 0, 0, 0)
  const head = mesh(p, new THREE.BoxGeometry(0.22, 0.09, 0.5), m.shade, x, 4.28, z + 1.6)
  head.rotation.x = 0.08
  const at = new THREE.Vector3(x, 4.2, z + 1.62)
  const bulb = mesh(p, new THREE.BoxGeometry(0.15, 0.03, 0.36), lamp.bulb, at.x, at.y, at.z, false)
  bulb.castShadow = false
  const glow = new THREE.Sprite(lamp.glow)
  glow.scale.setScalar(2.6)
  glow.position.copy(at)
  p.add(glow)
  const pool = mesh(p, new THREE.CircleGeometry(2.6, 32), lamp.pool, x, 0.02, z + 1.4, false)
  pool.rotation.x = -Math.PI / 2
  lamp.holder = p
  return at
}

// Everything round the store. inner: the store's floor group (y = top of the
// slab). L: the store's layout (wall width W, depth Dd, window and door spans,
// the counter, the post positions).
export function storeDetails(inner, m, L) {
  const { W, Dd, H, sw, cw, doorX } = L
  const front = Dd / 2
  // the cooler under the right of the store window
  cooler(inner, m, sw[1] - 0.6, front + 0.45)
  // crates of empty bottles stacked against the right side wall
  crateStack(inner, m, W / 2 + 0.28, -0.9, 3, 3, 3)
  // bottled gasoline for the tricycles, on a rack by the corner
  gasRack(inner, m, W / 2 + 0.3, front + 0.5)
  // LPG tanks and the water drum by the carinderia's side
  lpg(inner, m, -W / 2 - 0.25, front - 0.1, m.lpgBlue)
  lpg(inner, m, -W / 2 - 0.25, front - 0.45, m.lpgRed)
  drum(inner, m, -W / 2 - 0.35, -0.7)
  // sacks of rice by the door
  sack(inner, m, doorX[0] + 0.15, 0, front + 0.35, 0.3)
  sack(inner, m, doorX[0] + 0.2, 0.17, front + 0.33, -0.2)
  // monobloc chairs at the carinderia
  chair(inner, m, cw[0] + 0.35, front + 1.25, Math.PI + 0.25)
  chair(inner, m, cw[0] + 1.25, front + 1.3, Math.PI - 0.2)
  // potted plants in cut containers along the front
  plant(inner, m, W / 2 + 0.1, front + 2.0, 1.2, 5, m.potPlastic)
  plant(inner, m, W / 2 - 0.35, front + 2.1, 0.9, 9, m.potRed)
  plant(inner, m, -W / 2 + 0.15, front + 2.05, 1.0, 13, m.potRed)
  plant(inner, m, doorX[1] + 0.12, front + 0.25, 0.8, 17, m.potPlastic)
  // the broom leaning by the door
  broom(inner, m, doorX[1] + 0.08, front + 0.08)
  // signs: no credit over the door, e-load on the corner post
  const nc = mesh(inner, new THREE.PlaneGeometry(0.62, 0.27), m.noCredit, (doorX[0] + doorX[1]) / 2, 2.3, front + 0.012, false)
  nc.rotation.z = 0.03
  mesh(inner, new THREE.PlaneGeometry(0.4, 0.2), m.eload, W / 2 + 0.25, 1.55, front + 1.05, false)
  // snack bags clipped along a string under the flap
  const bw = (sw[1] - sw[0]) / 9
  for (let i = 0; i < 8; i++) {
    const geo = new THREE.PlaneGeometry(0.13, 0.2)
    const k = i % 4
    const uv = geo.attributes.uv
    for (let j = 0; j < uv.count; j++) uv.setX(j, (k + uv.getX(j)) / 4)
    const bag = mesh(inner, geo, m.bags, sw[0] + bw * (i + 1), L.sw[3] - 0.13, front + 0.2, false)
    bag.rotation.y = (i % 2 ? 0.15 : -0.15)
  }
  wire(inner, m, new THREE.Vector3(sw[0] + 0.05, sw[3] - 0.02, front + 0.2), new THREE.Vector3(sw[1] - 0.05, sw[3] - 0.02, front + 0.2), 0.04, 0.006)
  // the electric meter on the wall and its wire up to the post by the road
  const mx = doorX[0] - 0.35
  mesh(inner, new THREE.BoxGeometry(0.22, 0.3, 0.1), m.meter, mx, 2.05, front + 0.06)
  mesh(inner, cyl(0.07, 0.07, 0.04, 16), m.meterGlass, mx, 2.08, front + 0.12).rotation.x = Math.PI / 2
  mesh(inner, cyl(0.012, 0.012, 0.45, 6), m.cable, mx, 2.42, front + 0.07)
  // the service wire from the meter up to the electric post by the road
  wire(inner, m, new THREE.Vector3(mx, H + 0.2, front + 0.07), new THREE.Vector3(L.pole.x, 4.7, L.pole.z - 0.1), 0.35)
}
