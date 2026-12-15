// Meshes one part of the sculpted head off the main thread.
// The skin is meshed once per mouth opening (`open`), each a clean sculpt.
import { meshSdf } from './mesher.js'
import { setStyle, setHairCut, setFaceShape, beard, mustache, beardFlow, hairCut, skin, hair, hairUnderHat, hairUnderCap, brows, teeth, tongue, glasses, scene, skinTint, hairFlow } from './model.js'

// Brow hairs run outward along the brow (left brow; the right one is a mirror).
function browFlow(x, y, z, nx, ny, nz) {
  let tx = 1
  let ty = 0.15
  let tz = -0.35
  const dn = tx * nx + ty * ny + tz * nz
  tx -= nx * dn
  ty -= ny * dn
  tz -= nz * dn
  const l = Math.hypot(tx, ty, tz) || 1
  return [tx / l, ty / l, tz / l]
}

// Brows are meshed for the character's left side only (x > 0) and mirrored.
const PARTS = {
  skin: (open) => ({ f: (x, y, z) => skin(x, y, z, open), min: [-1.5, -1.25, -1.05], max: [1.5, 1.3, 1.2], tint: (x, y, z) => skinTint(x, y, z, open), thin: true }),
  // the spiky cut reaches further out than the others
  hair: () => ({ flow: hairFlow, f: hair, ...(hairCut() === 'spiky' ? { min: [-1.95, -1.0, -1.95], max: [1.95, 2.1, 1.3] } : { min: [-1.7, -0.95, -1.4], max: [1.7, 2.05, 1.25] }) }),
  hairUnderHat: () => ({ flow: hairFlow, f: hairUnderHat, ...(hairCut() === 'spiky' ? { min: [-1.95, -1.0, -1.95], max: [1.95, 1.5, 1.3] } : { min: [-1.7, -0.95, -1.4], max: [1.7, 1.5, 1.25] }) }),
  hairUnderCap: () => ({ flow: hairFlow, f: hairUnderCap, ...(hairCut() === 'spiky' ? { min: [-1.95, -1.0, -1.95], max: [1.95, 1.5, 1.3] } : { min: [-1.7, -0.95, -1.4], max: [1.7, 1.5, 1.25] }) }),
  brows: () => ({ flow: browFlow, f: brows, min: [0.02, 0.28, 0.55], max: [0.65, 0.55, 0.98], fine: 2 }),
  teeth: () => ({ f: teeth, min: [-0.4, -0.6, 0.5], max: [0.4, -0.3, 1.0], fine: 3 }),
  tongue: () => ({ f: tongue, min: [-0.25, -0.78, 0.55], max: [0.25, -0.5, 0.95], fine: 3 }),
  beard: () => ({ flow: beardFlow, f: beard, min: [-1.15, -1.1, -0.3], max: [1.15, 0.15, 1.15], fine: 2.5 }),
  mustache: () => ({ flow: beardFlow, f: mustache, min: [-0.32, -0.66, 0.4], max: [0.32, -0.36, 1.15], fine: 4 }),
  glasses: () => ({ f: glasses, min: [-1.0, -0.35, -0.1], max: [1.0, 0.3, 1.15], fine: 2 }),
}

self.onmessage = (e) => {
  const { part, step, glassesOn, open = 1, style, cut, shape } = e.data
  setStyle(style)
  setFaceShape(shape)
  setHairCut(cut)
  const P = PARTS[part](open)
  const t0 = performance.now()
  const h = step / (P.fine || 1)
  const { positions, normals, index } = meshSdf(P.f, P.min, P.max, h)
  const n = positions.length / 3
  const colors = new Float32Array(n * 3)
  const thin = new Float32Array(n)
  const flow = P.flow ? new Float32Array(n * 3) : null
  const sceneF = (x, y, z) => scene(x, y, z, glassesOn, open)

  for (let i = 0; i < n; i++) {
    const o = i * 3
    const x = positions[o]
    const y = positions[o + 1]
    const z = positions[o + 2]
    const nx = normals[o]
    const ny = normals[o + 1]
    const nz = normals[o + 2]
    // Ambient occlusion: how much the surroundings crowd this point.
    let occ = 0
    let w = 1
    for (let s = 1; s <= 5; s++) {
      const d = 0.035 * s
      occ += w * (d - sceneF(x + nx * d, y + ny * d, z + nz * d))
      w *= 0.55
    }
    const ao = Math.max(0.25, Math.min(1, 1 - 2.2 * occ))
    const tint = P.tint ? P.tint(x, y, z) : [1, 1, 1]
    colors[o] = tint[0] * ao
    colors[o + 1] = tint[1] * ao
    colors[o + 2] = tint[2] * ao
    // Strand direction, for hair shading
    if (flow) {
      const t = P.flow(x, y, z, nx, ny, nz)
      flow[o] = t[0]
      flow[o + 1] = t[1]
      flow[o + 2] = t[2]
    }
    // Thickness for the skin glow: thin parts (ears, nose) let light through.
    if (P.thin) {
      const inner = P.f(x - nx * 0.16, y - ny * 0.16, z - nz * 0.16)
      thin[i] = Math.max(0, Math.min(1, 1 + inner / 0.16)) * ao
    }
  }
  const transfer = [positions.buffer, normals.buffer, index.buffer, colors.buffer, thin.buffer]
  if (flow) transfer.push(flow.buffer)
  self.postMessage({ part, open, positions, normals, index, colors, thin, flow, ms: performance.now() - t0 }, transfer)
}
