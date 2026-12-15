// Realistic night ground for the "Filipino night" scene, all procedural:
// - grass and soil texture (patches of lush and dry grass, bare earth, pebbles,
//   fallen leaves) with a matching normal map so light catches the relief;
// - a worn dirt path along the walking line (tracks, pebbles, grassy edges);
// - thousands of real 3D grass tufts that sway, wrap around the character as it
//   walks, and keep off the path.
// Also exports bark and leafy textures used by the trees.
import * as THREE from 'three'

// ---------- tileable noise ----------
function rng(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

// Value noise on a periodic lattice (so the texture tiles), several octaves.
export function fbm(size, cells, octaves, seed, gain = 0.5) {
  const out = new Float32Array(size * size)
  let amp = 1
  let total = 0
  for (let o = 0; o < octaves; o++) {
    const c = cells << o
    const r = rng(seed + o * 101)
    const lat = new Float32Array(c * c).map(() => r())
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * c
      const y0 = Math.floor(fy)
      const ty = fy - y0
      const sy = ty * ty * (3 - 2 * ty)
      const r0 = (y0 % c) * c
      const r1 = ((y0 + 1) % c) * c
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * c
        const x0 = Math.floor(fx)
        const tx = fx - x0
        const sx = tx * tx * (3 - 2 * tx)
        const a = lat[r0 + (x0 % c)]
        const b = lat[r0 + ((x0 + 1) % c)]
        const d = lat[r1 + (x0 % c)]
        const e = lat[r1 + ((x0 + 1) % c)]
        out[y * size + x] += amp * (a + (b - a) * sx + (d - a + (e - d - b + a) * sx) * sy)
      }
    }
    total += amp
    amp *= gain
  }
  for (let i = 0; i < out.length; i++) out[i] /= total
  return out
}

const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}
const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]

export function toTexture(canvas, { srgb = true, repeat = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(canvas)
  if (srgb) t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.repeat.set(...repeat)
  t.anisotropy = 8
  return t
}

// Normal map from a height field (wraps at the edges so it tiles).
export function normalMap(height, w, h, strength) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const g = c.getContext('2d')
  const img = g.createImageData(w, h)
  const H = (x, y) => height[((y + h) % h) * w + ((x + w) % w)]
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y) - H(x - 1, y)) * strength
      const dy = (H(x, y + 1) - H(x, y - 1)) * strength
      const l = Math.hypot(dx, dy, 1)
      const i = (y * w + x) * 4
      img.data[i] = (-dx / l * 0.5 + 0.5) * 255
      img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255
      img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255
      img.data[i + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return c
}

// Height from a canvas's brightness, mixed with a base height.
function heightFrom(canvas, base, k = 1) {
  const { width: w, height: h } = canvas
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data
  const out = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) out[i] = base[i] + k * ((d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 765)
  return out
}

// Draw something wrapped across the edges of a tile.
function wrapDraw(w, h, x, y, pad, fn) {
  for (const ox of [-w, 0, w]) {
    for (const oy of [-h, 0, h]) {
      const px = x + ox
      const py = y + oy
      if (px > -pad && px < w + pad && py > -pad && py < h + pad) fn(px, py)
    }
  }
}

// ---------- grass and soil ----------
export function grassTextures(tileWorld = 6) {
  const S = 1024
  const big = fbm(S, 4, 3, 7) // patches: lush / dry / bare
  const mid = fbm(S, 16, 3, 19)
  const fine = fbm(S, 64, 2, 31)
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  const img = g.createImageData(S, S)
  const lush = hex('#3f6a30')
  const deep = hex('#2b4a24')
  const dry = hex('#7a7442')
  const soil = hex('#5b4632')
  for (let i = 0; i < S * S; i++) {
    const b = big[i]
    const m = mid[i]
    let col = mix3(deep, lush, smooth(0.3, 0.7, m))
    col = mix3(col, dry, smooth(0.55, 0.75, b) * 0.7)
    col = mix3(col, soil, smooth(0.36, 0.26, b + (m - 0.5) * 0.25))
    const f = 0.72 + fine[i] * 0.5
    img.data[i * 4] = col[0] * f
    img.data[i * 4 + 1] = col[1] * f
    img.data[i * 4 + 2] = col[2] * f
    img.data[i * 4 + 3] = 255
  }
  g.putImageData(img, 0, 0)

  const r = rng(77)
  const at = (x, y) => big[(Math.floor(y + S) % S) * S + (Math.floor(x + S) % S)]
  // pebbles in the bare soil
  for (let i = 0; i < 900; i++) {
    const x = r() * S
    const y = r() * S
    if (at(x, y) > 0.4 && r() > 0.12) continue
    const rad = 1.5 + r() * 4
    const v = 90 + r() * 70
    wrapDraw(S, S, x, y, 8, (px, py) => {
      g.fillStyle = 'rgba(0,0,0,0.35)'
      g.beginPath()
      g.ellipse(px + 1, py + 1.5, rad, rad * 0.75, 0, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = `rgb(${v},${v * 0.96},${v * 0.9})`
      g.beginPath()
      g.ellipse(px, py, rad, rad * 0.75, r() * 3, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = 'rgba(255,255,255,0.25)'
      g.beginPath()
      g.ellipse(px - rad * 0.3, py - rad * 0.3, rad * 0.4, rad * 0.3, 0, 0, Math.PI * 2)
      g.fill()
    })
  }
  // fallen dry leaves
  for (let i = 0; i < 260; i++) {
    const x = r() * S
    const y = r() * S
    const len = 5 + r() * 9
    const a = r() * Math.PI
    const col = [`rgb(${110 + r() * 50},${80 + r() * 30},${40 + r() * 20})`, `rgb(${70 + r() * 30},${60 + r() * 25},${30})`][r() > 0.4 ? 0 : 1]
    wrapDraw(S, S, x, y, 16, (px, py) => {
      g.fillStyle = col
      g.beginPath()
      g.ellipse(px, py, len, len * 0.35, a, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.3)'
      g.lineWidth = 0.8
      g.beginPath()
      g.moveTo(px - Math.cos(a) * len, py - Math.sin(a) * len)
      g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len)
      g.stroke()
    })
  }
  // grass blades seen from above: thousands of short strokes, dense where lush
  g.lineCap = 'round'
  for (let i = 0; i < 46000; i++) {
    const x = r() * S
    const y = r() * S
    const b = at(x, y)
    if (b < 0.3 && r() > 0.15) continue // little grass on bare soil
    const dryness = smooth(0.55, 0.75, b)
    const len = 4 + r() * 9
    const a = r() * Math.PI * 2
    const light = 0.6 + r() * 0.7
    const base = r() < dryness * 0.7 ? [138, 128, 72] : r() > 0.5 ? [72, 118, 52] : [52, 92, 40]
    const col = `rgba(${base[0] * light | 0},${base[1] * light | 0},${base[2] * light | 0},0.85)`
    const ex = Math.cos(a) * len
    const ey = Math.sin(a) * len
    wrapDraw(S, S, x, y, 14, (px, py) => {
      g.strokeStyle = col
      g.lineWidth = 0.8 + r() * 1.3
      g.beginPath()
      g.moveTo(px, py)
      g.quadraticCurveTo(px + ex * 0.5 + ey * 0.2, py + ey * 0.5 - ex * 0.2, px + ex, py + ey)
      g.stroke()
    })
  }

  const height = heightFrom(c, mid.map((v) => v * 0.6), 1)
  const map = toTexture(c, { repeat: [1, 1] })
  const normal = toTexture(normalMap(height, S, S, 5), { srgb: false })
  return { map, normal, tileWorld }
}

// ---------- dirt path ----------
// RGBA: alpha fades raggedly into the grass at both edges.
export function pathTextures() {
  const W = 1024
  const H = 256
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const n = fbm(W, 8, 4, 3)
  const n2 = fbm(W, 32, 3, 11)
  const img = g.createImageData(W, H)
  const dirtA = hex('#6e5a42')
  const dirtB = hex('#8a7456')
  const dark = hex('#4a3a2a')
  for (let y = 0; y < H; y++) {
    const v = y / H
    for (let x = 0; x < W; x++) {
      // sample the square noise field across the strip (wraps in x)
      const k = (Math.floor(v * W) % W) * W + x
      const a = n[k]
      const b = n2[k]
      let col = mix3(dirtA, dirtB, smooth(0.35, 0.7, a))
      // two worn tracks (lighter and smoother) where feet and carts go
      const track = Math.exp(-((v - 0.36) ** 2) / 0.004) + Math.exp(-((v - 0.64) ** 2) / 0.004)
      col = mix3(col, dirtB, Math.min(1, track) * 0.5)
      col = mix3(col, dark, smooth(0.6, 0.85, b) * 0.4)
      const f = 0.8 + b * 0.4
      // ragged edge
      const edge = 0.5 - Math.abs(v - 0.5)
      const alpha = smooth(0.04, 0.16, edge + (a - 0.5) * 0.12 + (b - 0.5) * 0.06)
      const i = (y * W + x) * 4
      img.data[i] = col[0] * f
      img.data[i + 1] = col[1] * f
      img.data[i + 2] = col[2] * f
      img.data[i + 3] = alpha * 255
    }
  }
  g.putImageData(img, 0, 0)
  const r = rng(5)
  // pebbles and small stones
  for (let i = 0; i < 700; i++) {
    const x = r() * W
    const y = H * (0.12 + r() * 0.76)
    const rad = 1 + r() * (r() > 0.92 ? 7 : 3)
    const v = 100 + r() * 80
    for (const ox of [-W, 0, W]) {
      g.fillStyle = 'rgba(0,0,0,0.35)'
      g.beginPath()
      g.ellipse(x + ox + 1, y + 1.5, rad, rad * 0.7, 0, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = `rgb(${v},${v * 0.95},${v * 0.88})`
      g.beginPath()
      g.ellipse(x + ox, y, rad, rad * 0.7, r() * 3, 0, Math.PI * 2)
      g.fill()
    }
  }
  // cracks in dry mud
  g.strokeStyle = 'rgba(40,28,18,0.45)'
  for (let i = 0; i < 70; i++) {
    let x = r() * W
    let y = H * (0.2 + r() * 0.6)
    g.lineWidth = 0.6 + r() * 0.8
    g.beginPath()
    g.moveTo(x, y)
    for (let k = 0; k < 6; k++) {
      x += (r() - 0.5) * 22
      y += (r() - 0.5) * 12
      g.lineTo(x, y)
    }
    g.stroke()
  }
  // footprints-ish scuffs along the tracks
  for (let i = 0; i < 120; i++) {
    const x = r() * W
    const y = H * (r() > 0.5 ? 0.36 : 0.64) + (r() - 0.5) * 14
    g.fillStyle = 'rgba(60,45,30,0.18)'
    g.beginPath()
    g.ellipse(x, y, 9, 4, (r() - 0.5) * 0.6, 0, Math.PI * 2)
    g.fill()
  }
  // grass blades creeping in from the edges
  g.lineCap = 'round'
  for (let i = 0; i < 3500; i++) {
    const x = r() * W
    const top = r() > 0.5
    const y = top ? H * (0.03 + r() * r() * 0.2) : H * (0.97 - r() * r() * 0.2)
    const len = 4 + r() * 10
    const a = r() * Math.PI * 2
    const l = 0.6 + r() * 0.7
    g.strokeStyle = `rgba(${60 * l | 0},${105 * l | 0},${45 * l | 0},0.9)`
    g.lineWidth = 1 + r()
    g.beginPath()
    g.moveTo(x, y)
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len)
    g.stroke()
  }
  const lum = heightFrom(c, new Float32Array(W * H), 1)
  return {
    map: toTexture(c),
    normal: toTexture(normalMap(lum, W, H, 4), { srgb: false }),
  }
}

// ---------- bark and leaves ----------
export function barkTextures() {
  const W = 256
  const H = 512
  const n = fbm(512, 8, 4, 41)
  const c = document.createElement('canvas')
  c.width = W
  c.height = H
  const g = c.getContext('2d')
  const img = g.createImageData(W, H)
  const hgt = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // stretch noise along the trunk: long fibres and cracks
      const a = n[((y >> 2) % 512) * 512 + ((x * 2) % 512)]
      const b = n[((y * 1) % 512) * 512 + ((x * 6) % 512)]
      const crack = smooth(0.42, 0.36, b)
      const v = (0.55 + a * 0.5) * (1 - crack * 0.6)
      const i = y * W + x
      hgt[i] = v
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = Math.min(255, v * 230)
      img.data[i * 4 + 3] = 255
    }
  }
  g.putImageData(img, 0, 0)
  return { map: toTexture(c), normal: toTexture(normalMap(hgt, W, H, 6), { srgb: false }) }
}

// Dense leafy clumps for tree canopies (greyscale; vertex colors tint it).
export function leafTextures() {
  const S = 512
  const c = document.createElement('canvas')
  c.width = c.height = S
  const g = c.getContext('2d')
  g.fillStyle = '#3a3a3a'
  g.fillRect(0, 0, S, S)
  const r = rng(13)
  for (let i = 0; i < 2600; i++) {
    const x = r() * S
    const y = r() * S
    const len = 8 + r() * 10
    const a = r() * Math.PI * 2
    const v = 90 + r() * 165
    wrapDraw(S, S, x, y, 24, (px, py) => {
      g.fillStyle = `rgb(${v},${v},${v})`
      g.beginPath()
      g.ellipse(px, py, len, len * 0.42, a, 0, Math.PI * 2)
      g.fill()
      g.strokeStyle = 'rgba(0,0,0,0.25)'
      g.lineWidth = 0.8
      g.beginPath()
      g.moveTo(px - Math.cos(a) * len, py - Math.sin(a) * len)
      g.lineTo(px + Math.cos(a) * len, py + Math.sin(a) * len)
      g.stroke()
    })
  }
  const h = heightFrom(c, new Float32Array(S * S), 1)
  return { map: toTexture(c), normal: toTexture(normalMap(h, S, S, 7), { srgb: false }) }
}

// ---------- 3D grass tufts ----------
function tuftGeometry() {
  const r = rng(99)
  const pos = []
  const col = []
  const blades = 6
  for (let b = 0; b < blades; b++) {
    const a = r() * Math.PI * 2
    const h = 0.08 + r() * 0.16
    const w = 0.009 + r() * 0.008
    const lean = 0.25 + r() * 0.5
    const ox = (r() - 0.5) * 0.08
    const oz = (r() - 0.5) * 0.08
    const dx = Math.cos(a)
    const dz = Math.sin(a)
    const px = -dz * w
    const pz = dx * w
    const seg = 2
    const pt = (t) => [ox + dx * lean * h * t * t, h * t, oz + dz * lean * h * t * t]
    const shade = 0.5 + r() * 0.6
    const hue = r() // some blades yellower, some bluer
    for (let s = 0; s < seg; s++) {
      const t0 = s / seg
      const t1 = (s + 1) / seg
      const k0 = 1 - t0
      const k1 = 1 - t1
      const p0 = pt(t0)
      const p1 = pt(t1)
      const quad = [
        [p0[0] - px * k0, p0[1], p0[2] - pz * k0, t0],
        [p0[0] + px * k0, p0[1], p0[2] + pz * k0, t0],
        [p1[0] + px * k1, p1[1], p1[2] + pz * k1, t1],
        [p1[0] - px * k1, p1[1], p1[2] - pz * k1, t1],
      ]
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [x, y, z, t] = quad[k]
        pos.push(x, y, z)
        const l = shade * (0.3 + 0.7 * t) // dark at the root, lighter at the tip
        col.push((0.13 + hue * 0.1) * l, (0.25 + hue * 0.04) * l, (0.09 + (1 - hue) * 0.04) * l)
      }
    }
  }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3))
  g.computeVertexNormals()
  // grass lit mostly from above: point normals up so it doesn't go black side-on
  const nrm = g.attributes.normal
  for (let i = 0; i < nrm.count; i++) {
    const v = new THREE.Vector3().fromBufferAttribute(nrm, i).multiplyScalar(0.4).add(new THREE.Vector3(0, 1, 0)).normalize()
    nrm.setXYZ(i, v.x, v.y, v.z)
  }
  return g
}

// opts.keepGLSL: GLSL defining float keepExtra(vec2 worldXZ, vec2 travel),
// 0 where tufts must not grow (water), 1 elsewhere.
export function createNightGround(opts = {}) {
  const disposables = []
  const D = (x) => (disposables.push(x), x)
  const SIZE = 120
  const grass = grassTextures(6)
  D(grass.map)
  D(grass.normal)
  for (const t of [grass.map, grass.normal]) t.repeat.set(SIZE / grass.tileWorld, SIZE / grass.tileWorld)

  const group = new THREE.Group()
  group.name = 'night-ground'

  // A second, much larger noise breaks up the tiling far away.
  const macro = D(toTexture((() => {
    const S = 256
    const n = fbm(S, 4, 4, 55)
    const c = document.createElement('canvas')
    c.width = c.height = S
    const g = c.getContext('2d')
    const img = g.createImageData(S, S)
    for (let i = 0; i < S * S; i++) {
      const v = 150 + (n[i] - 0.5) * 200
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v
      img.data[i * 4 + 3] = 255
    }
    g.putImageData(img, 0, 0)
    return c
  })(), { srgb: false }))
  macro.repeat.set(SIZE / 40, SIZE / 40)

  const groundMat = D(new THREE.MeshStandardMaterial({
    map: grass.map,
    normalMap: grass.normal,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughness: 0.95,
    color: '#ffffff',
  }))
  const macroOffset = { value: new THREE.Vector2() }
  groundMat.onBeforeCompile = (sh) => {
    sh.uniforms.uMacro = { value: macro }
    sh.uniforms.uMacroOff = macroOffset
    sh.vertexShader = 'varying vec2 vMacroUv;\nuniform vec2 uMacroOff;\n' + sh.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>\nvMacroUv = uv * ${(SIZE / 40).toFixed(1)} + uMacroOff;`,
    )
    sh.fragmentShader = 'varying vec2 vMacroUv;\nuniform sampler2D uMacro;\n' + sh.fragmentShader.replace(
      '#include <map_fragment>',
      '#include <map_fragment>\ndiffuseColor.rgb *= 0.55 + 0.9 * texture2D(uMacro, vMacroUv).r;',
    )
  }
  const ground = new THREE.Mesh(D(new THREE.PlaneGeometry(SIZE, SIZE)), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  group.add(ground)

  // Dirt path along x, where the character walks.
  const PATH_W = 2.8
  const PATH_TILE = 8
  const path = pathTextures()
  D(path.map)
  D(path.normal)
  for (const t of [path.map, path.normal]) t.repeat.set(SIZE / PATH_TILE, 1)
  const pathMesh = new THREE.Mesh(
    D(new THREE.PlaneGeometry(SIZE, PATH_W)),
    D(new THREE.MeshStandardMaterial({
      map: path.map, normalMap: path.normal, normalScale: new THREE.Vector2(1.4, 1.4),
      transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2,
    })),
  )
  pathMesh.rotation.x = -Math.PI / 2
  pathMesh.position.y = 0.004
  pathMesh.receiveShadow = true
  group.add(pathMesh)

  // Grass tufts: instanced, wrapped around the character in the shader.
  const AREA_X = 44
  const AREA_Z = 26
  const Z0 = -16 // from behind the character…
  const N = 18000
  const tuft = D(tuftGeometry())
  const tuftMat = D(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 1, envMapIntensity: 0.3 }))
  const uni = {
    uTravel: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uPathZ: { value: 0 },
  }
  tuftMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uni)
    const extra = opts.keepGLSL || 'float keepExtra(vec2 w, vec2 tr) { return 1.0; }'
    sh.vertexShader = 'uniform vec2 uTravel;\nuniform float uTime;\nuniform float uPathZ;\n' + extra + '\n' + sh.vertexShader.replace(
      '#include <project_vertex>',
      `vec4 mvPosition = vec4(transformed, 1.0);
      #ifdef USE_INSTANCING
        vec3 root = instanceMatrix[3].xyz;
        mvPosition = instanceMatrix * mvPosition;
      #else
        vec3 root = vec3(0.0);
      #endif
      // wrap the tuft into the area around the character as it travels
      vec2 w = vec2(${AREA_X.toFixed(1)}, ${AREA_Z.toFixed(1)});
      vec2 o = vec2(${(-AREA_X / 2).toFixed(1)}, ${Z0.toFixed(1)});
      vec2 p = mod(root.xz - uTravel - o, w) + o;
      mvPosition.xz += p - root.xz;
      // keep the path clear (tufts thin out toward its edges)
      float dz = abs(p.y - uPathZ);
      float keep = smoothstep(${(PATH_W * 0.38).toFixed(2)}, ${(PATH_W * 0.56).toFixed(2)}, dz) * keepExtra(p, uTravel);
      mvPosition.y *= keep;
      // sway in the night breeze, more at the tips
      float tip = transformed.y * transformed.y * 12.0;
      mvPosition.x += sin(uTime * 1.7 + p.x * 0.6 + p.y * 0.4) * 0.04 * tip;
      mvPosition.z += cos(uTime * 1.3 + p.x * 0.5) * 0.02 * tip;
      mvPosition = modelViewMatrix * mvPosition;
      gl_Position = projectionMatrix * mvPosition;`,
    )
  }
  const tufts = new THREE.InstancedMesh(tuft, tuftMat, N)
  const r = rng(321)
  const m = new THREE.Matrix4()
  const q = new THREE.Quaternion()
  const s = new THREE.Vector3()
  const v = new THREE.Vector3()
  for (let i = 0; i < N; i++) {
    // clumpy: half the tufts gather in patches
    let x = (r() - 0.5) * AREA_X
    let z = Z0 + r() * AREA_Z
    if (r() < 0.75) {
      const cx = Math.floor(r() * 60)
      const cr = rng(cx + 1)
      const spread = 0.6 + cr() * 1.6
      x = (cr() - 0.5) * AREA_X + (r() + r() - 1) * spread
      z = Z0 + cr() * AREA_Z + (r() + r() - 1) * spread
    }
    q.setFromAxisAngle(v.set(0, 1, 0), r() * Math.PI * 2)
    const k = 0.6 + r() * 0.8
    s.set(k, k * (0.8 + r() * 0.6), k)
    m.compose(v.set(x, 0, z), q, s)
    tufts.setMatrixAt(i, m)
  }
  tufts.frustumCulled = false
  tufts.receiveShadow = true
  group.add(tufts)

  const tile = grass.tileWorld
  return {
    group,
    update(travel, t) {
      // scroll the textures under the character (the meshes stay put)
      for (const tex of [grass.map, grass.normal]) tex.offset.set(travel.x / tile, -travel.z / tile)
      macroOffset.value.set(travel.x / 40, -travel.z / 40)
      for (const tex of [path.map, path.normal]) tex.offset.x = travel.x / PATH_TILE
      pathMesh.position.z = -travel.z
      uni.uTravel.value.set(travel.x, travel.z)
      uni.uPathZ.value = -travel.z
      uni.uTime.value = t
    },
    dispose() {
      for (const d of disposables) d.dispose?.()
    },
  }
}
