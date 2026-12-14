// Head accessories for the sculpted head (head units: the head is ~2 tall, +z front).
// First item: a black lacquered woven bamboo conical hat with painted red
// characters on the front, a braided rim, a woven top knot and a cord chin strap.
import * as THREE from 'three'
import { HAT, CAP, skin } from './model.js'

export const HATS = ['none', 'ninja', 'cap']

const W = 4096 // texture: x = around the hat (front in the middle), y = apex → rim
const Hc = 1024

function rng(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

// Twill-woven strips (color + bump), lacquered black with worn highlights.
function weaveTextures(label) {
  const color = document.createElement('canvas')
  color.width = W
  color.height = Hc
  const bump = document.createElement('canvas')
  bump.width = W
  bump.height = Hc
  const g = color.getContext('2d')
  const b = bump.getContext('2d')
  const r = rng(11)
  g.fillStyle = '#3a2c1e' // dark bamboo showing through the gaps
  g.fillRect(0, 0, W, Hc)
  b.fillStyle = '#000'
  b.fillRect(0, 0, W, Hc)

  const cw = 256 // cell size: broad strips, wider around the hat than down the slope
  const ch = 128
  const cols = W / cw
  const rows = Math.ceil(Hc / ch)
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      // twill: orientation shifts by one cell each row, in pairs
      const across = Math.floor((i + j) / 2) % 2 === 0
      const x = i * cw
      const y = j * ch
      const gap = 2
      const strips = 2
      for (let k = 0; k < strips; k++) {
        let sx, sy, sw, sh
        if (across) {
          sh = (ch - gap * (strips + 1)) / strips
          sx = x + 1
          sy = y + gap + k * (sh + gap)
          sw = cw - 2
        } else {
          sw = (cw - gap * (strips + 1)) / strips
          sx = x + gap + k * (sw + gap)
          sy = y + 1
          sh = ch - 2
        }
        const shade = 10 + r() * 12
        const grad = across ? g.createLinearGradient(0, sy, 0, sy + sh) : g.createLinearGradient(sx, 0, sx + sw, 0)
        grad.addColorStop(0, `rgb(${shade + 12},${shade + 11},${shade + 10})`)
        grad.addColorStop(0.45, `rgb(${shade},${shade - 1},${shade - 2})`)
        grad.addColorStop(1, `rgb(${shade - 4},${shade - 5},${shade - 6})`)
        g.fillStyle = grad
        g.fillRect(sx, sy, sw, sh)
        // bump: each strip is a raised, slightly rounded band
        const bg = across ? b.createLinearGradient(0, sy, 0, sy + sh) : b.createLinearGradient(sx, 0, sx + sw, 0)
        bg.addColorStop(0, '#9a9a9a')
        bg.addColorStop(0.5, '#ffffff')
        bg.addColorStop(1, '#8a8a8a')
        b.fillStyle = bg
        b.fillRect(sx, sy, sw, sh)
      }
    }
  }
  // worn lacquer: a few light scuffs along the strips
  for (let n = 0; n < 900; n++) {
    g.fillStyle = `rgba(190,170,140,${0.05 + r() * 0.12})`
    g.fillRect(r() * W, r() * Hc, 6 + r() * 30, 1 + r() * 2)
  }

  // Painted red characters, top to bottom, centered on the front (x = W / 2).
  // Squeezed vertically to undo the cone's stretch around its circumference.
  // Each character is stretched sideways by how much the texture is squeezed at
  // its distance down the cone (narrow near the apex, wide near the rim).
  const slant = Math.hypot(HAT.R, HAT.H)
  const chars = [...label]
  chars.forEach((c, i) => {
    const v = 0.47 + i * 0.27 // position down the slope (0 apex … 1 rim)
    const stretch = W / (2 * Math.PI * HAT.R * v) / (Hc / slant)
    g.save()
    g.translate(W / 2, Hc * v)
    g.scale(stretch, 1)
    g.fillStyle = 'rgba(178, 22, 26, 0.97)'
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.font = '900 300px "Yu Mincho", "MS Mincho", "SimSun", "Noto Serif CJK JP", serif'
    g.fillText(c, 0, 0)
    g.restore()
  })
  // dry-brush streaks: knock some paint back out so it reads as painted on the weave
  g.globalCompositeOperation = 'source-atop'
  for (let n = 0; n < 120; n++) {
    g.fillStyle = `rgba(20,18,16,${0.1 + r() * 0.25})`
    g.fillRect(W / 2 - 420 + r() * 840, Hc * 0.3 + r() * Hc * 0.65, 20 + r() * 70, 2 + r() * 3)
  }
  g.globalCompositeOperation = 'source-over'

  const map = new THREE.CanvasTexture(color)
  map.colorSpace = THREE.SRGBColorSpace
  map.anisotropy = 8
  const bumpMap = new THREE.CanvasTexture(bump)
  bumpMap.anisotropy = 8
  return { map, bumpMap }
}

function braidTexture() {
  const c = document.createElement('canvas')
  c.width = 1024
  c.height = 64
  const g = c.getContext('2d')
  g.fillStyle = '#000'
  g.fillRect(0, 0, 1024, 64)
  for (let x = 0; x < 1024; x += 16) {
    for (const [y0, dir] of [[0, 1], [32, -1]]) {
      const grad = g.createLinearGradient(x, y0, x + 16, y0 + 32)
      grad.addColorStop(0, '#777')
      grad.addColorStop(0.5, '#fff')
      grad.addColorStop(1, '#777')
      g.fillStyle = grad
      g.beginPath()
      g.moveTo(x, y0 + (dir > 0 ? 0 : 32))
      g.lineTo(x + 14, y0 + (dir > 0 ? 32 : 0))
      g.lineTo(x + 18, y0 + (dir > 0 ? 32 : 0))
      g.lineTo(x + 4, y0 + (dir > 0 ? 0 : 32))
      g.fill()
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.wrapS = THREE.RepeatWrapping
  t.repeat.set(6, 1)
  return t
}

// A thin cord that stays just outside the face (pushed out of the skin surface).
function cordAlongFace(points) {
  const e = 0.004
  return points.map(([x, y, z]) => {
    for (let k = 0; k < 20; k++) {
      const d = skin(x, y, z, 0)
      if (d > 0.03) break
      const gx = skin(x + e, y, z, 0) - skin(x - e, y, z, 0)
      const gy = skin(x, y + e, z, 0) - skin(x, y - e, z, 0)
      const gz = skin(x, y, z + e, 0) - skin(x, y, z - e, 0)
      const l = Math.hypot(gx, gy, gz) || 1
      const push = 0.03 - d
      x += (gx / l) * push
      y += (gy / l) * push
      z += (gz / l) * push
    }
    return new THREE.Vector3(x, y, z)
  })
}

// Baseball cap: six-panel dome crown with seams and a top button, curved brim
// in front. Head units (same frame as CAP in model.js).
function buildCap({ own, geo, color = '#c0392b' }) {
  const group = new THREE.Group()
  group.name = 'hat'
  const { cy, rx, ry, rz, edge } = CAP
  const cloth = own(new THREE.MeshPhysicalMaterial({
    color, roughness: 0.78, sheen: 0.6, sheenRoughness: 0.6, sheenColor: new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.35),
  }))
  // crown: the part of the dome above the band
  const theta = Math.acos((edge - cy) / ry)
  const crownGeo = new THREE.SphereGeometry(1, 96, 48, 0, Math.PI * 2, 0, theta)
  crownGeo.scale(rx, ry, rz)
  const crown = new THREE.Mesh(geo(crownGeo), cloth)
  crown.position.y = cy
  crown.castShadow = true
  crown.receiveShadow = true
  group.add(crown)
  const bandR = Math.sin(theta) // crown radius at the band, as a fraction of rx / rz

  // panel seams from the button down to the band
  const seamMat = own(new THREE.MeshStandardMaterial({ color: new THREE.Color(color).multiplyScalar(0.7), roughness: 0.8 }))
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + Math.PI / 6
    const pts = []
    for (let i = 0; i <= 16; i++) {
      const t = (i / 16) * theta
      pts.push(new THREE.Vector3(rx * 1.004 * Math.sin(t) * Math.sin(a), cy + ry * 1.004 * Math.cos(t), rz * 1.004 * Math.sin(t) * Math.cos(a)))
    }
    group.add(new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 32, 0.012, 6)), seamMat))
  }
  // button on top
  const button = new THREE.Mesh(geo(new THREE.SphereGeometry(0.075, 24, 12)), cloth)
  button.scale.y = 0.5
  button.position.y = cy + ry
  group.add(button)
  // band: a slightly thicker hem all the way round
  const band = new THREE.Mesh(geo(new THREE.TorusGeometry(1, 0.025, 10, 160)), seamMat)
  band.rotation.x = Math.PI / 2
  band.scale.set(rx * bandR, rz * bandR, 1)
  band.position.y = edge + 0.01
  group.add(band)

  // brim: from the front half of the band out to a rounded front edge
  const shape = new THREE.Shape()
  const N = 48
  const out = 0.85 // how far the brim reaches past the crown at the front
  for (let i = 0; i <= N; i++) {
    const a = -Math.PI / 2 + (i / N) * Math.PI
    const x = rx * bandR * Math.sin(a) * 1.02
    const z = (rz * bandR + out * Math.pow(Math.cos(a), 0.8)) * Math.cos(a)
    if (i === 0) shape.moveTo(x, -z)
    else shape.lineTo(x, -z)
  }
  for (let i = N; i >= 0; i--) {
    const a = -Math.PI / 2 + (i / N) * Math.PI
    shape.lineTo(rx * bandR * Math.sin(a) * 0.98, -rz * bandR * Math.cos(a) * 0.98)
  }
  const brimGeo = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.025, bevelSize: 0.02, bevelSegments: 3, curveSegments: 4 })
  brimGeo.rotateX(-Math.PI / 2)
  // curve the brim down at the sides, like a worn-in cap
  const pos = brimGeo.attributes.position
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i)
    pos.setY(i, pos.getY(i) - 0.12 * (x * x) / (rx * rx))
  }
  brimGeo.computeVertexNormals()
  const brim = new THREE.Mesh(geo(brimGeo), cloth)
  brim.position.y = edge - 0.02
  brim.rotation.x = 0.24 // tips down at the front
  brim.castShadow = true
  group.add(brim)
  return group
}

export function buildHat(kind, { own, geo, color }) {
  if (kind === 'cap') return buildCap({ own, geo, color })
  if (kind !== 'ninja') return null
  const group = new THREE.Group()
  group.name = 'hat'
  const { y0, H, R } = HAT
  const thick = 0.035

  // Cone: lathe from the apex to the rim (outer surface), then back under (inner).
  const outer = []
  const N = 40
  for (let i = 0; i <= N; i++) {
    const t = i / N
    // very slight convex bow, like woven bamboo pulled over a frame
    const rr = R * t
    outer.push(new THREE.Vector2(Math.max(0.001, rr), y0 + thick + H * (1 - t) + 0.05 * Math.sin(Math.PI * t)))
  }
  const tex = weaveTextures('忍者')
  own(tex.map)
  own(tex.bumpMap)
  const lacquer = own(new THREE.MeshPhysicalMaterial({
    color: '#ffffff', map: tex.map, bumpMap: tex.bumpMap, bumpScale: 1.2,
    roughness: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.4, envMapIntensity: 0.6, side: THREE.DoubleSide,
  }))
  // phiStart = PI puts the middle of the texture (the painted characters) at the front
  const cone = new THREE.Mesh(geo(new THREE.LatheGeometry(outer, 160, Math.PI)), lacquer)
  cone.castShadow = true
  cone.userData.noInk = true
  cone.receiveShadow = true
  group.add(cone)

  // Inner shell (plain dark weave), so the brim has thickness from below.
  const inner = outer.map((p) => new THREE.Vector2(p.x, p.y - thick)).reverse()
  const innerMat = own(new THREE.MeshPhysicalMaterial({
    color: '#16120f', bumpMap: tex.bumpMap, bumpScale: 1.5, roughness: 0.6, side: THREE.DoubleSide,
  }))
  const under = new THREE.Mesh(geo(new THREE.LatheGeometry(inner, 160, Math.PI)), innerMat)
  under.receiveShadow = true
  under.userData.noInk = true
  group.add(under)

  // Braided rim.
  const braid = own(braidTexture())
  const rimMat = own(new THREE.MeshPhysicalMaterial({
    color: '#111010', bumpMap: braid, bumpScale: 3, roughness: 0.35, clearcoat: 0.6,
  }))
  const rim = new THREE.Mesh(geo(new THREE.TorusGeometry(R, 0.045, 14, 220)), rimMat)
  rim.rotation.x = Math.PI / 2
  rim.position.y = y0 + thick * 0.5
  rim.scale.z = 0.7
  rim.castShadow = true
  group.add(rim)

  // Woven knot at the top.
  const knotMat = own(new THREE.MeshPhysicalMaterial({
    color: '#ffffff', map: tex.map, bumpMap: tex.bumpMap, bumpScale: 3, roughness: 0.45, clearcoat: 0.4,
  }))
  const knot = new THREE.Mesh(geo(new THREE.SphereGeometry(0.11, 32, 16)), knotMat)
  knot.scale.set(1, 0.55, 1)
  knot.position.y = y0 + thick + H + 0.015
  knot.castShadow = true
  group.add(knot)

  // Chin strap: from inside the hat, down past the ears, under the chin, to a toggle.
  const cordMat = own(new THREE.MeshPhysicalMaterial({ color: '#141212', roughness: 0.55, sheen: 0.5, sheenColor: '#555' }))
  const meet = [0, -1.08, 0.38]
  for (const s of [-1, 1]) {
    const pts = cordAlongFace([
      [s * 0.84, 0.92, 0.0],
      [s * 1.02, 0.55, 0.08],
      [s * 1.03, 0.05, 0.16],
      [s * 0.88, -0.45, 0.28],
      [s * 0.5, -0.88, 0.38],
      [s * 0.12, -1.03, 0.39],
      meet,
    ])
    const cord = new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 80, 0.011, 8)), cordMat)
    cord.castShadow = true
    group.add(cord)
  }
  const toggleMat = own(new THREE.MeshPhysicalMaterial({ color: '#0d0d0d', roughness: 0.3, clearcoat: 0.5 }))
  const toggle = new THREE.Mesh(geo(new THREE.CylinderGeometry(0.035, 0.035, 0.05, 20)), toggleMat)
  toggle.rotation.z = Math.PI / 2
  toggle.position.set(meet[0], meet[1] - 0.02, meet[2])
  group.add(toggle)
  // the cord's loose end, a small loop hanging under the toggle
  const loop = []
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2
    loop.push(new THREE.Vector3(0.03 * Math.sin(a), meet[1] - 0.05 - 0.09 * (1 - Math.cos(a)) * 0.5 - 0.02, meet[2] - 0.01 + 0.015 * Math.sin(a)))
  }
  const tail = new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(loop, true), 40, 0.009, 6, true)), cordMat)
  group.add(tail)

  return group
}

// High cloak collar that stands up around the jaw and hides the mouth, with a
// red-lined front opening. Head units, so it turns with the head.
export function buildCollar({ own, geo, color = '#1d1a1c', lining = '#a8202a' }) {
  const group = new THREE.Group()
  group.name = 'collar'
  const prof = []
  const N = 24
  for (let i = 0; i <= N; i++) {
    const t = i / N // 0 bottom … 1 top edge
    const y = -1.3 + t * 0.9
    const r = 0.5 + 0.42 * Math.pow(t, 0.75) + 0.03 * Math.sin(Math.PI * t)
    prof.push(new THREE.Vector2(r, y))
  }
  // thickness: over the top edge and back down inside
  for (let i = N; i >= 0; i -= 2) prof.push(new THREE.Vector2(prof[i].x - 0.04, prof[i].y - 0.015))
  const lathe = new THREE.LatheGeometry(prof, 96, 0.06, Math.PI * 2 - 0.12) // small gap at the front
  lathe.computeVertexNormals()
  const cloth = own(new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide }))
  const collar = new THREE.Mesh(geo(lathe), cloth)
  collar.scale.set(1, 1, 1.1)
  collar.position.z = 0.06
  collar.castShadow = true
  collar.receiveShadow = true
  collar.userData.noInk = true // double-sided: the hull would show inside
  group.add(collar)
  // ink line along the top edge and the front opening
  const ink = own(new THREE.MeshBasicMaterial({ color: '#141012' }))
  const edge = []
  for (let i = 0; i <= 96; i++) {
    const a = 0.06 + (i / 96) * (Math.PI * 2 - 0.12)
    edge.push(new THREE.Vector3(0.92 * Math.sin(a), -0.4, 1.1 * 0.92 * Math.cos(a) + 0.06))
  }
  group.add(new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(edge), 200, 0.012, 6)), ink))
  // red lining showing down the front opening
  const red = own(new THREE.MeshStandardMaterial({ color: lining, roughness: 0.7 }))
  const strip = []
  for (let i = 0; i <= 12; i++) {
    const t = i / 12
    const y = -0.42 - t * 0.86
    const r = 0.5 + 0.42 * Math.pow(1 - t, 0.75)
    strip.push(new THREE.Vector3(0, y, r * 1.1 + 0.06 - 0.02))
  }
  const stripe = new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(strip), 40, 0.028, 8)), red)
  stripe.scale.z = 0.5
  group.add(stripe)
  return group
}
