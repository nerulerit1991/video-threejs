// Turns a signed distance function f(x, y, z) into a smooth triangle mesh.
// Surface Nets on a grid, with a coarse pass that skips empty space, then each
// vertex is snapped onto the true surface and given an exact gradient normal.

export function meshSdf(f, min, max, h, coarse = 4) {
  const C = coarse
  const dims = [0, 1, 2].map((a) => C * Math.ceil((max[a] - min[a]) / h / C) + 1)
  const [nx, ny, nz] = dims
  const idx = (i, j, k) => i + nx * (j + ny * k)
  const v = new Float32Array(nx * ny * nz)

  // Coarse pass: find coarse cells that cannot contain the surface.
  const cn = dims.map((n) => (n - 1) / C + 1)
  const cv = new Float32Array(cn[0] * cn[1] * cn[2])
  const cidx = (i, j, k) => i + cn[0] * (j + cn[1] * k)
  for (let k = 0; k < cn[2]; k++)
    for (let j = 0; j < cn[1]; j++)
      for (let i = 0; i < cn[0]; i++)
        cv[cidx(i, j, k)] = f(min[0] + i * C * h, min[1] + j * C * h, min[2] + k * C * h)

  const far = new Float32Array((cn[0] - 1) * (cn[1] - 1) * (cn[2] - 1)) // 0 = near, else fill value
  const limit = 2.2 * C * h
  for (let k = 0; k < cn[2] - 1; k++)
    for (let j = 0; j < cn[1] - 1; j++)
      for (let i = 0; i < cn[0] - 1; i++) {
        let mn = Infinity
        let pos = 0
        for (let c = 0; c < 8; c++) {
          const val = cv[cidx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]
          mn = Math.min(mn, Math.abs(val))
          if (val > 0) pos++
        }
        if (mn > limit && (pos === 0 || pos === 8)) far[i + (cn[0] - 1) * (j + (cn[1] - 1) * k)] = pos ? limit : -limit
      }

  for (let k = 0; k < nz; k++) {
    const K = Math.min(cn[2] - 2, Math.floor(k / C))
    const z = min[2] + k * h
    for (let j = 0; j < ny; j++) {
      const J = Math.min(cn[1] - 2, Math.floor(j / C))
      const y = min[1] + j * h
      for (let i = 0; i < nx; i++) {
        const I = Math.min(cn[0] - 2, Math.floor(i / C))
        const fill = far[I + (cn[0] - 1) * (J + (cn[1] - 1) * K)]
        v[idx(i, j, k)] = fill !== 0 ? fill : f(min[0] + i * h, y, z)
      }
    }
  }

  // Surface Nets: one vertex per cell that the surface crosses.
  const cellId = new Int32Array((nx - 1) * (ny - 1) * (nz - 1)).fill(-1)
  const cid = (i, j, k) => i + (nx - 1) * (j + (ny - 1) * k)
  const pos = []
  const edges = []
  for (let c = 0; c < 8; c++) for (const b of [1, 2, 4]) if (!(c & b)) edges.push([c, c | b])
  const corner = new Float32Array(8)
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let mask = 0
        for (let c = 0; c < 8; c++) {
          const val = v[idx(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))]
          corner[c] = val
          if (val < 0) mask |= 1 << c
        }
        if (mask === 0 || mask === 255) continue
        let sx = 0
        let sy = 0
        let sz = 0
        let n = 0
        for (const [a, b] of edges) {
          const va = corner[a]
          const vb = corner[b]
          if (va < 0 === vb < 0) continue
          const t = va / (va - vb)
          sx += (a & 1) + ((b & 1) - (a & 1)) * t
          sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t
          sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t
          n++
        }
        cellId[cid(i, j, k)] = pos.length / 3
        pos.push(min[0] + (i + sx / n) * h, min[1] + (j + sy / n) * h, min[2] + (k + sz / n) * h)
      }

  const quads = []
  const quad = (a, b, c, d) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return
    quads.push(a, b, c, d)
  }
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        const a = v[idx(i, j, k)] < 0
        if (j > 0 && k > 0 && a !== v[idx(i + 1, j, k)] < 0)
          quad(cellId[cid(i, j - 1, k - 1)], cellId[cid(i, j, k - 1)], cellId[cid(i, j, k)], cellId[cid(i, j - 1, k)])
        if (i > 0 && k > 0 && a !== v[idx(i, j + 1, k)] < 0)
          quad(cellId[cid(i - 1, j, k - 1)], cellId[cid(i, j, k - 1)], cellId[cid(i, j, k)], cellId[cid(i - 1, j, k)])
        if (i > 0 && j > 0 && a !== v[idx(i, j, k + 1)] < 0)
          quad(cellId[cid(i - 1, j - 1, k)], cellId[cid(i, j - 1, k)], cellId[cid(i, j, k)], cellId[cid(i - 1, j, k)])
      }

  // Snap vertices onto the surface and compute gradient normals.
  const count = pos.length / 3
  const positions = new Float32Array(pos)
  const normals = new Float32Array(count * 3)
  const e = h * 0.25
  const grad = (x, y, z, out, o) => {
    const a = f(x + e, y - e, z - e)
    const b = f(x - e, y - e, z + e)
    const c = f(x - e, y + e, z - e)
    const d = f(x + e, y + e, z + e)
    let gx = a - b - c + d
    let gy = -a - b + c + d
    let gz = -a + b - c + d
    const l = Math.hypot(gx, gy, gz) || 1
    out[o] = gx / l
    out[o + 1] = gy / l
    out[o + 2] = gz / l
  }
  for (let p = 0; p < count; p++) {
    const o = p * 3
    for (let it = 0; it < 2; it++) {
      grad(positions[o], positions[o + 1], positions[o + 2], normals, o)
      const d = f(positions[o], positions[o + 1], positions[o + 2])
      positions[o] -= normals[o] * d
      positions[o + 1] -= normals[o + 1] * d
      positions[o + 2] -= normals[o + 2] * d
    }
    grad(positions[o], positions[o + 1], positions[o + 2], normals, o)
  }

  // Triangles, oriented to face outward along the gradient.
  const index = new Uint32Array((quads.length / 4) * 6)
  let w = 0
  for (let q = 0; q < quads.length; q += 4) {
    let [a, b, c, d] = [quads[q], quads[q + 1], quads[q + 2], quads[q + 3]]
    const ax = positions[b * 3] - positions[a * 3]
    const ay = positions[b * 3 + 1] - positions[a * 3 + 1]
    const az = positions[b * 3 + 2] - positions[a * 3 + 2]
    const bx = positions[c * 3] - positions[a * 3]
    const by = positions[c * 3 + 1] - positions[a * 3 + 1]
    const bz = positions[c * 3 + 2] - positions[a * 3 + 2]
    const nx_ = ay * bz - az * by
    const ny_ = az * bx - ax * bz
    const nz_ = ax * by - ay * bx
    const dot = nx_ * normals[a * 3] + ny_ * normals[a * 3 + 1] + nz_ * normals[a * 3 + 2]
    if (dot < 0) [b, d] = [d, b]
    index[w++] = a
    index[w++] = b
    index[w++] = c
    index[w++] = a
    index[w++] = c
    index[w++] = d
  }
  return { positions, normals, index }
}
