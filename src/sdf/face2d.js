// A 2D anime-style face drawn on a canvas and painted onto the 3D head (see head.js).
// It is redrawn from the face state (lids, look, brows, mouth), so it blinks,
// looks around and talks like the 3D face did.
//
// Canvas space = the head seen straight from the front: x and y in head units,
// -1 … 1 across the canvas, y up. Eyes sit around y -0.06, mouth at y -0.45.
import * as THREE from 'three'

const SIZE = 1024
const px = (x) => SIZE / 2 + x * (SIZE / 2)
const py = (y) => SIZE / 2 - y * (SIZE / 2)
const U = SIZE / 2 // pixels per head unit
const lerp = (a, b, t) => a + (b - a) * t

const INK = '#1c1315'
const EYE_SCALE = 1 // the eye shapes below are already drawn at chibi size

function quad(g, a, c, b) {
  g.quadraticCurveTo(px(c[0]), py(c[1]), px(b[0]), py(b[1]))
}

// gender 'female': rounder, brighter eyes with lashes flicking off the outer
// corner and under the eye, softer brows, and a little red on the lips.
export function createDrawnFace({ skin = '#f4c9ae', hair = '#26221f', eyes = '#6b4220', gender = 'male' } = {}) {
  const fem = gender === 'female'
  const LIP = '#c8323f' // the lip colour: a soft red
  const LIP_DARK = '#8e1f2b'
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const g = canvas.getContext('2d')
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 8

  const iris = new THREE.Color(eyes)
  const irisDark = '#' + iris.clone().multiplyScalar(0.35).getHexString()
  const irisMid = '#' + iris.clone().multiplyScalar(0.62).getHexString()
  const irisLight = '#' + iris.clone().lerp(new THREE.Color('#c9c3c7'), 0.35).getHexString()
  const browColor = '#' + new THREE.Color(hair).lerp(new THREE.Color(INK), 0.6).getHexString()
  const skinShade = '#' + new THREE.Color(skin).multiplyScalar(0.72).getHexString()

  function eye(s, f) {
    // Half-lidded anime eye: a thick, nearly straight upper lid slanting down toward
    // the nose cuts a round-bottomed eye; big gray iris, big pupil, two highlights.
    // Resting lid (about 0.25) = the reference look; more = sleepier/closed, less = wider.
    const t = Math.max(0, (f.lid - 0.25) / 0.75) // 0 resting … 1 shut
    const wide = Math.max(0, 0.25 - f.lid) // surprise opens the lid into an arc
    const drop = t * 0.2
    // a sad tilt (negative) lifts the inner corner so the lid slants the other way
    const sadTilt = Math.max(0, -(f.tilt || 0))
    // wide open (surprise, fear): corners lift and the lid arcs high into a round eye
    const inner = [s * 0.11, -0.1 - drop * 0.9 + sadTilt * 0.4 + wide * 0.35]
    const outer = [s * 0.61, -0.065 - drop - sadTilt * 0.12 + wide * 0.3]
    const lidC = [s * 0.36, -0.065 - drop + wide * 1.45 + (fem ? 0.035 * (1 - t) : 0)]
    // round, deep bottom (a U, not a V); a wide-open eye also drops lower
    const bot = -0.39 - wide * 0.12
    const lo1 = [s * 0.63, bot]
    const lo2 = [s * 0.1, bot]
    const loC = [s * 0.37, bot - 0.05]
    const cubic = (a, b, c) => g.bezierCurveTo(px(a[0]), py(a[1]), px(b[0]), py(b[1]), px(c[0]), py(c[1]))
    const closed = t > 0.9

    if (!closed) {
      g.save()
      g.beginPath()
      g.moveTo(px(inner[0]), py(inner[1]))
      quad(g, inner, lidC, outer)
      cubic(lo1, lo2, inner)
      g.closePath()
      g.fillStyle = '#f3f0f3'
      g.fill()
      g.clip()
      // iris: big, dark at the top fading lighter toward the bottom
      const cx = s * 0.365 + f.lookX * 0.07
      // a wide-open eye floats the iris in the middle of the white
      const open = Math.min(1, wide / 0.3)
      const cy = lerp(-0.2, (lidC[1] + bot) / 2 - 0.03, open) + f.lookY * 0.04
      const shrink = 0.5 + 0.5 * (f.pupil ?? 1) // surprise and fear shrink the iris…
      const rx = 0.13 * shrink
      const ry = 0.15 * shrink
      const grad = g.createLinearGradient(0, py(cy + ry), 0, py(cy - ry))
      grad.addColorStop(0, irisDark)
      grad.addColorStop(0.5, irisMid)
      grad.addColorStop(1, irisLight)
      g.beginPath()
      g.ellipse(px(cx), py(cy), rx * U, ry * U, 0, 0, Math.PI * 2)
      g.fillStyle = grad
      g.fill()
      g.lineWidth = 3.5
      g.strokeStyle = irisDark
      g.stroke()
      // pupil
      g.beginPath()
      const pp = (f.pupil ?? 1) * shrink // …and the pupil even more
      g.ellipse(px(cx), py(cy + 0.012), 0.07 * pp * U, 0.086 * pp * U, 0, 0, Math.PI * 2)
      g.fillStyle = '#19141a'
      g.fill()
      // shadow cast by the upper lid
      const sh = g.createLinearGradient(0, py(lidC[1] - 0.02), 0, py(lidC[1] - 0.11))
      sh.addColorStop(0, 'rgba(30,24,34,0.6)')
      sh.addColorStop(1, 'rgba(30,24,34,0)')
      g.fillStyle = sh
      g.fillRect(0, 0, SIZE, SIZE)
      // highlights: a big one just under the lid, a small one low on the other side
      g.fillStyle = '#ffffff'
      g.beginPath()
      g.ellipse(px(cx - 0.05), py(cy + 0.045 - drop * 0.5), 0.034 * U, 0.03 * U, 0, 0, Math.PI * 2)
      g.fill()
      g.beginPath()
      g.arc(px(cx + 0.05), py(cy - 0.075), 0.013 * U, 0, Math.PI * 2)
      g.fill()
      if (fem) {
        // a third, tiny sparkle: brighter, livelier eyes
        g.beginPath()
        g.arc(px(cx + 0.065), py(cy + 0.06), 0.009 * U, 0, Math.PI * 2)
        g.fill()
      }
      if (f.tears > 0.02) {
        // a pool of tears along the bottom of the eye, with glints
        const pool = g.createLinearGradient(0, py(-0.24), 0, py(bot))
        pool.addColorStop(0, 'rgba(160,210,255,0)')
        pool.addColorStop(1, `rgba(160,210,255,${0.75 * f.tears})`)
        g.fillStyle = pool
        g.fillRect(0, py(-0.24), SIZE, SIZE)
        g.fillStyle = `rgba(255,255,255,${0.9 * f.tears})`
        for (const [gx, gy, gr] of [[-0.07, -0.33, 0.016], [0.02, -0.355, 0.01], [0.08, -0.32, 0.012]]) {
          g.beginPath()
          g.arc(px(s * 0.365 + gx), py(gy), gr * U, 0, Math.PI * 2)
          g.fill()
        }
      }
      g.restore()

      // thin outline around the round bottom of the eye
      g.lineWidth = 4
      g.strokeStyle = 'rgba(58,34,34,0.85)'
      g.beginPath()
      g.moveTo(px(outer[0]), py(outer[1] - 0.01))
      cubic(lo1, lo2, inner)
      g.stroke()
    }

    // the heavy upper lid: thick and straight, tapering at the inner end,
    // running a little past the outer corner
    const lidEnd = [outer[0] + s * 0.035, outer[1] - 0.01]
    g.fillStyle = INK
    g.beginPath()
    if (closed) {
      g.lineWidth = 12
      g.strokeStyle = INK
      g.lineCap = 'round'
      g.moveTo(px(inner[0]), py(inner[1]))
      quad(g, inner, [s * 0.36, inner[1] - 0.06], outer)
      g.stroke()
      return
    }
    const th = 0.038 // lid line thickness at its thickest
    g.moveTo(px(inner[0]), py(inner[1] - 0.005))
    quad(g, inner, [lidC[0], lidC[1] + th * 0.6], [lidEnd[0], lidEnd[1] + th * 0.9])
    g.lineTo(px(lidEnd[0] + s * 0.012), py(lidEnd[1] - 0.02))
    quad(g, lidEnd, [lidC[0], lidC[1] - th * 0.4], [inner[0] + s * 0.02, inner[1] - 0.012])
    g.closePath()
    g.fill()
    if (fem) lashes(s, inner, lidC, outer, lidEnd, bot)
  }

  // Lashes: three tapered flicks off the outer half of the upper lid, curling
  // up and out, and two short ones under the outer corner.
  function lashes(s, inner, lidC, outer, lidEnd, bot) {
    g.fillStyle = INK
    const onLid = (u) => {
      // a point on the lid curve (quadratic inner -> lidC -> lidEnd), u 0..1
      const a = (1 - u) * (1 - u)
      const b = 2 * u * (1 - u)
      const c = u * u
      return [a * inner[0] + b * lidC[0] + c * lidEnd[0], a * inner[1] + b * (lidC[1] + 0.02) + c * lidEnd[1]]
    }
    const flick = (base, dx, dy, w) => {
      const tip = [base[0] + s * dx, base[1] + dy]
      g.beginPath()
      g.moveTo(px(base[0] - s * w), py(base[1] - 0.004))
      quad(g, base, [base[0] + s * dx * 0.3, base[1] + dy * 0.85], tip)
      quad(g, tip, [base[0] + s * dx * 0.55, base[1] + dy * 0.45], [base[0] + s * w, base[1] - 0.006])
      g.closePath()
      g.fill()
    }
    // a heavier lash line along the outer half of the lid
    g.strokeStyle = INK
    g.lineCap = 'round'
    g.lineWidth = 9
    g.beginPath()
    const l0 = onLid(0.45)
    g.moveTo(px(l0[0]), py(l0[1] - 0.004))
    for (let u = 0.5; u <= 1.001; u += 0.05) {
      const p = onLid(u)
      g.lineTo(px(p[0]), py(p[1] - 0.004))
    }
    g.stroke()
    // long, thick upper lashes fanning out toward the corner
    flick(onLid(0.52), 0.045, 0.075, 0.02)
    flick(onLid(0.64), 0.065, 0.085, 0.022)
    flick(onLid(0.76), 0.09, 0.08, 0.024)
    flick(onLid(0.88), 0.115, 0.06, 0.024)
    flick([lidEnd[0] + s * 0.01, lidEnd[1] - 0.006], 0.13, 0.025, 0.022) // the wing
    // lower lashes under the outer corner
    g.lineWidth = 5
    for (const [u, len] of [[0.62, 0.045], [0.76, 0.055], [0.9, 0.05]]) {
      const x = s * (0.12 + 0.51 * u)
      const y = bot + 0.012 + (u - 0.5) * 0.07
      g.beginPath()
      g.moveTo(px(x), py(y))
      g.lineTo(px(x + s * len * 0.6), py(y - len))
      g.stroke()
    }
  }

  function brow(s, f) {
    // f.brow > 0 lifts the inner ends (worried, sad), < 0 drops them toward the
    // nose (angry). The natural brow slopes up toward the outside: 0.12 there.
    const lift = f.browY * 2.2
    const inner = [s * 0.1, 0.0 + lift + f.brow * 0.32]
    const outer = [s * 0.52, 0.12 + lift - f.brow * 0.12]
    const mid = [s * 0.32, (inner[1] + outer[1]) / 2 + 0.04]
    g.fillStyle = browColor
    const bt = fem ? 0.55 : 1 // a thinner, finer brow on her
    g.beginPath()
    g.moveTo(px(inner[0]), py(inner[1] + 0.04 * bt))
    quad(g, inner, [mid[0], mid[1] + 0.04 * bt], [outer[0], outer[1] + 0.01])
    g.lineTo(px(outer[0] + s * 0.01), py(outer[1] - 0.006))
    quad(g, outer, [mid[0], mid[1] - 0.012], [inner[0], inner[1] - 0.022])
    g.closePath()
    g.fill()
  }

  function blush(s, f) {
    const a = 0.22 + 0.25 * f.blush
    const cx = px(s * 0.43)
    const cy = py(-0.46)
    const grad = g.createRadialGradient(cx, cy, 0, cx, cy, 0.14 * U)
    grad.addColorStop(0, `rgba(240,120,120,${a})`)
    grad.addColorStop(1, 'rgba(240,120,120,0)')
    g.save()
    g.translate(cx, cy)
    g.scale(1, 0.55)
    g.translate(-cx, -cy)
    g.fillStyle = grad
    g.fillRect(cx - 80, cy - 80, 160, 160)
    g.restore()
    // hatching strokes
    g.strokeStyle = `rgba(205,80,85,${0.35 + 0.3 * f.blush})`
    g.lineWidth = 3
    for (let i = 0; i < 3; i++) {
      const x = s * (0.37 + i * 0.045)
      g.beginPath()
      g.moveTo(px(x), py(-0.435))
      g.lineTo(px(x - s * 0.025), py(-0.48))
      g.stroke()
    }
  }

  function nose() {
    g.strokeStyle = skinShade
    g.lineWidth = 5
    g.lineCap = 'round'
    g.beginPath()
    g.moveTo(px(0.015), py(-0.24))
    g.lineTo(px(-0.012), py(-0.29))
    g.stroke()
  }

  function mouth(f) {
    const o = f.open
    const cy = -0.53 + (f.tremble || 0) * 0.006
    if (o < 0.06) {
      // closed: a short line, corners following the expression
      const c = -0.02 * f.smile
      if (fem) {
        // small closed red lips: a fuller lower lip under the line
        g.fillStyle = LIP
        g.globalAlpha = 0.8
        g.beginPath()
        g.moveTo(px(-0.06), py(cy - c))
        quad(g, [-0.06, cy - c], [0, cy + c * 1.5 + 0.018], [0.06, cy - c])
        quad(g, [0.06, cy - c], [0, cy - c - 0.05], [-0.06, cy - c])
        g.closePath()
        g.fill()
        g.globalAlpha = 1
      }
      g.strokeStyle = fem ? LIP_DARK : INK
      g.lineWidth = fem ? 4.5 : 5
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(px(-0.075), py(cy - c))
      quad(g, [-0.075, cy - c], [0, cy + c * 1.5], [0.075, cy - c])
      g.stroke()
      return
    }
    if (f.teeth > 0.5) return grimace(f, cy)
    const w = 0.065 + 0.045 * o
    const h = 0.015 + 0.075 * o
    const sad = Math.max(0, -f.smile) // a wail: corners pulled down, top lip arched up
    const top = cy + 0.01
    const corner = top - sad * 0.03
    // the mouth's shape, kept so its outline is drawn round the mouth itself
    // (not round the last thing drawn inside it, the tongue: that read as a second mouth)
    g.beginPath()
    g.moveTo(px(-w), py(corner))
    quad(g, [-w, corner], [0, top + 0.012 + sad * 0.05], [w, corner])
    quad(g, [w, corner], [w * 0.9, top - h * 1.6], [0, top - h * 1.7])
    quad(g, [0, top - h * 1.7], [-w * 0.9, top - h * 1.6], [-w, corner])
    g.closePath()
    g.fillStyle = '#5a1f26'
    g.fill()
    g.save()
    g.clip()
    if (o > 0.3) {
      g.fillStyle = '#c8616a' // tongue
      g.beginPath()
      g.ellipse(px(0), py(top - h * 1.55), w * 0.7 * U, h * 0.7 * U, 0, 0, Math.PI * 2)
      g.fill()
      g.fillStyle = '#fbf6f2' // a sliver of upper teeth
      g.fillRect(px(-w * 0.7), py(top + 0.005), w * 1.4 * U, 0.018 * U)
    }
    g.restore()
    g.beginPath()
    g.moveTo(px(-w), py(corner))
    quad(g, [-w, corner], [0, top + 0.012 + sad * 0.05], [w, corner])
    quad(g, [w, corner], [w * 0.9, top - h * 1.6], [0, top - h * 1.7])
    quad(g, [0, top - h * 1.7], [-w * 0.9, top - h * 1.6], [-w, corner])
    g.closePath()
    g.strokeStyle = fem ? LIP : INK
    g.lineWidth = fem ? 6 : 4.5
    g.lineJoin = 'round'
    g.stroke()
  }

  // Fear grimace: a wide, flat mouth of clenched teeth, corners pulled down.
  function grimace(f, cy) {
    const w = 0.1 + 0.04 * f.open
    const h = 0.035 + 0.04 * f.open
    const sag = Math.max(0, -f.smile) * 0.025
    const top = cy + 0.025
    const shape = new Path2D()
    shape.moveTo(px(-w), py(top - sag))
    shape.quadraticCurveTo(px(0), py(top + 0.012), px(w), py(top - sag))
    shape.quadraticCurveTo(px(w * 1.05), py(top - h - sag), px(w * 0.85), py(top - h * 1.25 - sag))
    shape.quadraticCurveTo(px(0), py(top - h * 1.45), px(-w * 0.85), py(top - h * 1.25 - sag))
    shape.quadraticCurveTo(px(-w * 1.05), py(top - h - sag), px(-w), py(top - sag))
    shape.closePath()
    g.fillStyle = '#fbf6f2'
    g.fill(shape)
    g.save()
    g.clip(shape)
    // where the upper and lower teeth meet, and the gaps between teeth
    g.strokeStyle = 'rgba(90,40,45,0.75)'
    g.lineWidth = 3
    const mid = top - h * 0.65
    g.beginPath()
    g.moveTo(px(-w), py(mid - sag * 0.5))
    g.quadraticCurveTo(px(0), py(mid + 0.004), px(w), py(mid - sag * 0.5))
    for (let i = -3; i <= 3; i++) {
      const x = (i / 3.5) * w
      g.moveTo(px(x), py(top + 0.02))
      g.lineTo(px(x * 1.02), py(top - h * 1.5))
    }
    g.stroke()
    g.restore()
    g.strokeStyle = INK
    g.lineWidth = 4.5
    g.stroke(shape)
  }

  // Tears running from the bottom of each eye down the cheek, with drops
  // sliding down them over time.
  function tears(s, f) {
    const a = f.tears
    const x0 = s * 0.27
    const y0 = -0.36
    const len = 0.22 + 0.22 * a
    const wav = (y) => s * 0.012 * Math.sin((y0 - y) * 22 + s)
    g.save()
    const stream = new Path2D()
    const n = 10
    for (let i = 0; i <= n; i++) {
      const y = y0 - (len * i) / n
      const w = 0.048 * (1 - (i / n) * 0.3)
      const p = [px(x0 + wav(y) - w), py(y)]
      if (i === 0) stream.moveTo(...p)
      else stream.lineTo(...p)
    }
    for (let i = n; i >= 0; i--) {
      const y = y0 - (len * i) / n
      const w = 0.048 * (1 - (i / n) * 0.3)
      stream.lineTo(px(x0 + wav(y) + w), py(y))
    }
    stream.closePath()
    g.fillStyle = `rgba(165,212,255,${0.8 * a})`
    g.fill(stream)
    g.strokeStyle = `rgba(80,130,190,${0.6 * a})`
    g.lineWidth = 2.5
    g.stroke(stream)
    // shine down the middle
    g.strokeStyle = `rgba(255,255,255,${0.85 * a})`
    g.lineWidth = 6
    g.lineCap = 'round'
    g.beginPath()
    for (let i = 1; i < n; i++) {
      const y = y0 - (len * i) / n
      if (i === 1) g.moveTo(px(x0 + wav(y) - s * 0.016), py(y))
      else g.lineTo(px(x0 + wav(y) - s * 0.016), py(y))
    }
    g.stroke()
    // drops: one slides down the stream, one falls off its end
    for (const k of [0, 0.5]) {
      const p = ((f.t || 0) * 0.9 + k + (s > 0 ? 0.25 : 0)) % 1
      const y = y0 - 0.04 - p * (len + 0.08)
      const x = x0 + wav(Math.max(y, y0 - len))
      const r = 0.045
      g.fillStyle = `rgba(165,212,255,${0.9 * a * (1 - Math.max(0, p - 0.85) * 6)})`
      g.beginPath()
      g.moveTo(px(x), py(y + r * 1.9))
      g.quadraticCurveTo(px(x + r * 1.1), py(y - r * 0.2), px(x), py(y - r))
      g.quadraticCurveTo(px(x - r * 1.1), py(y - r * 0.2), px(x), py(y + r * 1.9))
      g.fill()
      g.fillStyle = `rgba(255,255,255,${0.9 * a})`
      g.beginPath()
      g.arc(px(x - r * 0.3), py(y - r * 0.1), r * 0.28 * U, 0, Math.PI * 2)
      g.fill()
    }
    g.restore()
  }

  // Fear: the face drains to pale blue from the forehead down, striped with
  // anime gloom lines, and a sweat drop on the temple.
  function gloom(f) {
    const a = f.gloom
    g.save()
    const shade = g.createLinearGradient(0, py(0.4), 0, py(-0.42))
    shade.addColorStop(0, `rgba(90,110,190,${0.5 * a})`)
    shade.addColorStop(1, 'rgba(90,110,190,0)')
    g.fillStyle = shade
    g.fillRect(px(-0.8), py(0.4), 1.6 * U, 0.82 * U)
    g.strokeStyle = `rgba(60,70,150,${0.55 * a})`
    g.lineWidth = 4
    g.lineCap = 'round'
    for (let i = 0; i < 9; i++) {
      const x = -0.5 + i * 0.125
      const len = 0.12 + ((i * 37) % 5) * 0.025
      g.beginPath()
      g.moveTo(px(x), py(0.2))
      g.lineTo(px(x), py(0.2 - len))
      g.stroke()
    }
    // sweat drop beside the eye
    const sx = 0.66
    const sy = 0.02 + (f.tremble || 0) * 0.004
    const r = 0.045
    g.fillStyle = `rgba(190,228,255,${0.95 * a})`
    g.strokeStyle = `rgba(70,120,190,${0.9 * a})`
    g.lineWidth = 3.5
    g.beginPath()
    g.moveTo(px(sx), py(sy + r * 2))
    g.quadraticCurveTo(px(sx + r * 1.15), py(sy - r * 0.3), px(sx), py(sy - r))
    g.quadraticCurveTo(px(sx - r * 1.15), py(sy - r * 0.3), px(sx), py(sy + r * 2))
    g.fill()
    g.stroke()
    g.fillStyle = `rgba(255,255,255,${a})`
    g.beginPath()
    g.arc(px(sx - r * 0.3), py(sy), r * 0.25 * U, 0, Math.PI * 2)
    g.fill()
    g.restore()
  }

  let lastKey = ''
  function draw(f) {
    const q = (v, step) => Math.round((v || 0) / step)
    const key = [q(f.lid, 0.04), q(f.lookX, 0.04), q(f.lookY, 0.04), q(f.brow, 0.05), q(f.browY, 0.005), q(f.open, 0.08), q(f.smile, 0.1), q(f.blush, 0.1),
      q(f.tears, 0.05), q(f.pupil, 0.05), q(f.teeth, 0.5), q(f.gloom, 0.05), q(f.tremble, 0.25), f.tears > 0.02 ? q(f.t, 0.04) : 0].join(',')
    if (key === lastKey) return
    lastKey = key
    g.clearRect(0, 0, SIZE, SIZE)
    for (const s of [-1, 1]) blush(s, f)
    if (f.gloom > 0.02) gloom(f)
    nose()
    mouth(f)
    for (const s of [-1, 1]) {
      brow(s, f)
      // chibi eyes: drawn bigger around their center
      g.save()
      const big = EYE_SCALE * (1 + Math.max(0, 0.25 - f.lid) * 0.45) // wide-open eyes grow
      g.translate(px(s * 0.36), py(-0.07))
      g.scale(big, big)
      g.translate(-px(s * 0.36), -py(-0.07))
      eye(s, f)
      g.restore()
      if (f.tears > 0.02) tears(s, f)
    }
    texture.needsUpdate = true
  }

  return { texture, draw, canvas }
}

// Paints the drawn face onto a material, projected straight from the front of the head.
export function addFaceDecal(material, texture) {
  const prev = material.onBeforeCompile
  const prevKey = material.customProgramCacheKey?.() || ''
  material.onBeforeCompile = (sh, renderer) => {
    prev?.call(material, sh, renderer)
    sh.uniforms.faceMap = { value: texture }
    sh.vertexShader =
      'varying vec3 vFacePos;\nvarying float vFaceFront;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvFacePos = position;\nvFaceFront = normal.z;',
      )
    sh.fragmentShader =
      'uniform sampler2D faceMap;\nvarying vec3 vFacePos;\nvarying float vFaceFront;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec2 fuv = vFacePos.xy * 0.5 + 0.5;
    vec4 fc = texture2D(faceMap, fuv);
    float front = smoothstep(0.15, 0.45, vFaceFront) * step(0.0, vFacePos.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, fc.rgb, fc.a * front);
  }`,
      )
  }
  material.customProgramCacheKey = () => `${prevKey}|face2d`
  material.needsUpdate = true
  return material
}
