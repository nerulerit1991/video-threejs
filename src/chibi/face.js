import * as THREE from 'three'

// Expressions drive the 3D face parts (brows, lids, eyes) and the mouth decal.
//   brow:  <0 inner ends down (angry), >0 inner ends up (worried/surprised)
//   browY: raise/lower the brows
//   lid:   0 open … 1 closed (upper lid)
//   tilt:  lid tilt, inner corner down
//   squint: lower lid raise (happy cheeks)
//   mouth: open 0..1, smile -1..1, width, round (O shape)
//   tears: 0..1 welling eyes and streams down the cheeks
//   pupil: 1 normal … smaller = shrunken iris and pupil (fear)
//   teeth: 0..1 clenched-teeth grimace when the mouth is open
//   gloom: 0..1 pale blue forehead lines and a sweat drop
//   shake: 0..1 trembling (eyes and mouth jitter)
//   hands: 0..1 both palms pressed to the cheeks (body pose, see animate.js)
// Any value an expression leaves out takes FACE_DEFAULTS, so blends stay smooth.
export const FACE_DEFAULTS = { tears: 0, pupil: 1, teeth: 0, gloom: 0, shake: 0, hands: 0 }
export const EXPRESSIONS = {
  grumpy: { brow: -0.4, browY: -0.02, lid: 0.36, tilt: 0.18, squint: 0.1, open: 0, smile: -0.45, width: 0.7, round: 0, blush: 0.6 },
  neutral: { brow: 0, browY: 0, lid: 0.1, tilt: 0, squint: 0, open: 0, smile: 0.35, width: 0.85, round: 0, blush: 0.5 },
  happy: { brow: 0.18, browY: 0.035, lid: 0.08, tilt: 0, squint: 0.4, open: 0.7, smile: 1, width: 1.15, round: 0, blush: 0.9 },
  surprised: { brow: 0.3, browY: 0.08, lid: -0.12, tilt: 0, squint: 0, open: 0.75, smile: 0, width: 0.55, round: 1, blush: 0.75, pupil: 0.45, hands: 1 },
  sad: { brow: 0.42, browY: 0.01, lid: 0.3, tilt: -0.12, squint: 0, open: 0, smile: -0.75, width: 0.75, round: 0, blush: 0.3 },
  crying: { brow: 0.6, browY: 0.02, lid: 0.6, tilt: -0.2, squint: 0.35, open: 0.75, smile: -0.9, width: 1, round: 0, blush: 1, tears: 1, shake: 0.25 },
  fear: { brow: 0.62, browY: 0.07, lid: -0.15, tilt: 0, squint: 0, open: 0.4, smile: -0.5, width: 1.1, round: 0, blush: 0.05, pupil: 0.5, teeth: 1, gloom: 1, shake: 1 },
}

// The mouth decal covers this patch of the head (radians).
export const MOUTH_PATCH = { azimuth: 1.6, thetaStart: 1.62, thetaLength: 0.8 }

const W = 1024
const H = 512

export function createMouthDecal(skinHex) {
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8
  const lip = shade(skinHex, 0.62)
  let last = ''

  function update(m) {
    const key = [m.open, m.smile, m.width, m.round, m.blush].map((v) => v.toFixed(2)).join('|')
    if (key === last) return
    last = key
    draw(ctx, m, lip)
    texture.needsUpdate = true
  }
  return { texture, update }
}

function shade(hex, k) {
  const c = new THREE.Color(hex)
  c.r *= k
  c.g *= k * 0.82
  c.b *= k * 0.8
  return '#' + c.getHexString()
}

function draw(ctx, m, lip) {
  ctx.clearRect(0, 0, W, H)

  // Blush: very soft, wide
  for (const side of [-1, 1]) {
    const x = W / 2 + side * 318
    const y = 150
    const g = ctx.createRadialGradient(x, y, 0, x, y, 120)
    g.addColorStop(0, `rgba(255,120,120,${0.34 * m.blush})`)
    g.addColorStop(1, 'rgba(255,120,120,0)')
    ctx.fillStyle = g
    ctx.fillRect(x - 130, y - 130, 260, 260)
  }

  const cx = W / 2
  const cy = 262
  const w = 92 * m.width
  const open = Math.max(0, m.open)
  const smile = m.smile

  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (open < 0.05) {
    // Closed mouth: a soft curved line.
    const bend = smile * 34
    ctx.strokeStyle = lip
    ctx.lineWidth = 11
    ctx.beginPath()
    ctx.moveTo(cx - w, cy - bend)
    ctx.quadraticCurveTo(cx, cy + bend * 1.3, cx + w, cy - bend)
    ctx.stroke()
    // soft shadow under the lower lip
    ctx.strokeStyle = 'rgba(120,50,40,0.12)'
    ctx.lineWidth = 18
    ctx.beginPath()
    ctx.moveTo(cx - w * 0.5, cy + 22 + bend * 0.4)
    ctx.quadraticCurveTo(cx, cy + 30 + bend * 0.8, cx + w * 0.5, cy + 22 + bend * 0.4)
    ctx.stroke()
    return
  }

  // Open mouth. A big smile is a "D" shape, round is an "O".
  const h = 26 + open * 120
  const topBend = smile * 26 * (1 - m.round)
  const ww = w * (1 - 0.35 * m.round)
  const path = new Path2D()
  if (m.round > 0.5) {
    path.ellipse(cx, cy + h * 0.35, ww * 0.6, h * 0.55, 0, 0, Math.PI * 2)
  } else {
    path.moveTo(cx - ww, cy - topBend)
    path.quadraticCurveTo(cx, cy + topBend * 0.5, cx + ww, cy - topBend)
    path.bezierCurveTo(cx + ww * 0.9, cy + h, cx - ww * 0.9, cy + h, cx - ww, cy - topBend)
    path.closePath()
  }
  const g = ctx.createLinearGradient(0, cy - 20, 0, cy + h)
  g.addColorStop(0, '#3a1216')
  g.addColorStop(1, '#6a2128')
  ctx.fillStyle = g
  ctx.fill(path)
  ctx.save()
  ctx.clip(path)
  // Teeth (top) and tongue (bottom)
  ctx.fillStyle = '#fbf7f2'
  ctx.beginPath()
  ctx.ellipse(cx, cy - topBend * 0.2 - 6, ww * 0.95, 26 + open * 6, 0, 0, Math.PI)
  ctx.fill()
  ctx.fillStyle = '#e8737a'
  ctx.beginPath()
  ctx.ellipse(cx, cy + h * 0.95, ww * 0.62, h * 0.42, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.restore()
  ctx.strokeStyle = lip
  ctx.lineWidth = 7
  ctx.stroke(path)
}
