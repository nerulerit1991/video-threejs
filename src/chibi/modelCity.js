// A city backdrop made from a downloaded 3D model (a .glb in public/scenes/),
// scaled up around the chibi so he can walk anywhere in it.
//
// Works for any city model, flat or hilly:
//  - ground: pieces that are mostly flat and facing up are the ground. The
//    character stays at y = 0 and the city moves up and down under him, so he
//    walks up hills and down slopes (height sampled from the ground pieces).
//  - walls: every other piece is solid where it stands on the ground (its
//    footprint box), unless it is low clutter he can step over or above head
//    height (awnings, signs, upper floors).
//  - start: the open spot with the most room near the hint point.
//  - an edge fence keeps him inside the model.
//  - drawing: thousands of model pieces are merged per material, so the
//    preview stays smooth.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const STEP_OVER = 0.5 // world units: lower than this he walks over it
const HEAD = 2.6 // world units: higher than this (above the ground) he walks under it
const MAX_SIDE = 220 // world units: a "piece" wider than this is a merged blob, not a wall
const CELL = 1 // ground height samples every CELL world units
// Characters keep this far (world units, about metres) from the end of the
// model's ground, so no camera, not even POV, looks out past the map. On a
// small map it is at most a fifth of its narrow side, so there is still room.
const EDGE_MARGIN = 18
const EDGE_RING = 1.5 // the distance to the edge is measured in rings this far apart
const EDGE_DIRS = 12
// A level camera (POV, full, close, low) sees the horizon: the end of the map's
// ground that far away, with no building in between, shows as a bare plain.
const HORIZON_FAR = 120
const HORIZON_RAYS = 7 // across the width of the picture
const HORIZON_PITCH = 0.35 // a camera looking down more steeply than this sees only ground
const EYE_BAND = [1, 4] // height (above the street) where a wall blocks a level look

// How much of a mesh's surface faces up (0..1), in world space.
function upShare(geo, matrix) {
  const pos = geo.attributes.position
  const idx = geo.index
  const n = idx ? idx.count : pos.count
  const a = new THREE.Vector3()
  const b = new THREE.Vector3()
  const c = new THREE.Vector3()
  const ab = new THREE.Vector3()
  const ac = new THREE.Vector3()
  let up = 0
  let all = 0
  for (let i = 0; i + 2 < n; i += 3) {
    const [i0, i1, i2] = idx ? [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)] : [i, i + 1, i + 2]
    a.fromBufferAttribute(pos, i0).applyMatrix4(matrix)
    b.fromBufferAttribute(pos, i1).applyMatrix4(matrix)
    c.fromBufferAttribute(pos, i2).applyMatrix4(matrix)
    ab.subVectors(b, a)
    ac.subVectors(c, a)
    ab.cross(ac)
    const area = ab.length()
    if (!area) continue
    all += area
    if (Math.abs(ab.y) / area > 0.85) up += area
  }
  return all ? up / all : 0
}

/**
 * cfg = { name, url, scale, hint: {x, z} (model units, where to look for the start),
 *         missing: message if the file is not there }
 */
export function createModelCity(cfg) {
  const group = new THREE.Group()
  group.name = cfg.name
  const city = new THREE.Group() // moves by -travel, and up/down with the ground
  group.add(city)

  const obstacles = { period: null, offsetX: 0, list: [], boxes: [] }
  const groundMeshes = [] // baked world copies, for height sampling only (not drawn)
  const drawn = [] // merged meshes
  const heights = new Map()
  const ray = new THREE.Raycaster()
  const down = new THREE.Vector3(0, -1, 0)
  const from = new THREE.Vector3()
  let top = 100
  let lastY = 0
  const stats = {}
  const solids = [] // [x0, y0, z0, x1, y1, z1]: what the camera must not go into

  // Ground height at one sample point (the highest ground surface there).
  function sample(ix, iz) {
    const k = ix * 1000003 + iz
    let y = heights.get(k)
    if (y !== undefined) return y
    from.set(ix * CELL, top, iz * CELL)
    ray.set(from, down)
    ray.far = top + 1000
    const hit = ray.intersectObjects(groundMeshes, false)[0]
    y = hit ? hit.point.y : null
    heights.set(k, y)
    return y
  }
  // Smooth ground height at (x, z), in the city's own coordinates.
  function groundAt(x, z) {
    const fx = x / CELL
    const fz = z / CELL
    const ix = Math.floor(fx)
    const iz = Math.floor(fz)
    const tx = fx - ix
    const tz = fz - iz
    const s = [sample(ix, iz), sample(ix + 1, iz), sample(ix, iz + 1), sample(ix + 1, iz + 1)]
    const known = s.filter((v) => v !== null)
    if (!known.length) return lastY
    const fill = known.reduce((p, v) => p + v, 0) / known.length
    const [a, b, c, d] = s.map((v) => (v === null ? fill : v))
    return (lastY = (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz)
  }

  // How far the ground goes on all round (x, z), in the current coordinates:
  // 0 off the ground, Infinity past the margin (set once the model's size is known).
  let edgeMargin = EDGE_MARGIN
  const eyeWalls = new Set() // CELL squares where the drawn model stands at eye height
  const edgeCache = new Map()
  function edgeDist(x, z) {
    const ix = Math.round(x / CELL)
    const iz = Math.round(z / CELL)
    const k = ix * 100003 + iz
    let d = edgeCache.get(k)
    if (d !== undefined) return d
    d = Infinity
    if (sample(ix, iz) === null) d = 0
    else
      ring: for (let r = EDGE_RING; r <= edgeMargin + EDGE_RING; r += EDGE_RING)
        for (let a = 0; a < EDGE_DIRS; a++) {
          const ang = (a / EDGE_DIRS) * Math.PI * 2
          if (sample(Math.round((ix * CELL + Math.sin(ang) * r) / CELL), Math.round((iz * CELL + Math.cos(ang) * r) / CELL)) === null) {
            d = r - EDGE_RING
            break ring
          }
        }
    edgeCache.set(k, d)
    return d
  }

  const ready = new GLTFLoader()
    .loadAsync(cfg.url)
    .then((gltf) => {
      const model = gltf.scene
      model.scale.setScalar(cfg.scale)
      model.updateMatrixWorld(true)
      const meshes = []
      model.traverse((o) => o.isMesh && meshes.push(o))

      // 1. sort the pieces into ground and the rest
      const pieces = meshes.map((m) => {
        const box = new THREE.Box3().setFromObject(m)
        const size = box.getSize(new THREE.Vector3())
        // ground = thin slabs (roads, pavements, plazas), or wide gentle terrain; a
        // whole building block is wide too, but taller than 10 % of its width or with walls
        const thin = size.y < 1.2
        const terrain = size.y < 0.1 * Math.max(size.x, size.z)
        const up = thin || terrain ? upShare(m.geometry, m.matrixWorld) : 0
        const ground = (thin && up > 0.6) || (terrain && up > 0.85)
        return { m, box, size, ground }
      })
      for (const p of pieces) {
        if (!p.ground) continue
        const g = p.m.geometry.clone().applyMatrix4(p.m.matrixWorld)
        g.computeBoundingSphere()
        g.computeBoundingBox()
        groundMeshes.push(new THREE.Mesh(g))
      }
      const all = new THREE.Box3().setFromObject(model)
      top = all.max.y + 10

      // 2. walls, measured from the ground where they stand
      const walls = []
      for (const p of pieces) {
        if (p.ground) continue
        const { box, size } = p
        if (Math.max(size.x, size.z) > MAX_SIDE) continue
        // anything big enough to block the view (walls, awnings, roofs) keeps the camera out
        if (Math.max(size.x, size.y, size.z) > 1.2) solids.push([box.min.x, box.min.y, box.min.z, box.max.x, box.max.y, box.max.z])
        const gy = groundAt((box.min.x + box.max.x) / 2, (box.min.z + box.max.z) / 2)
        if (box.max.y < gy + STEP_OVER || box.min.y > gy + HEAD) continue
        walls.push([box.min.x, box.min.z, box.max.x, box.max.z])
      }

      // 3. the start: the most open ground spot near the hint
      let hx = (cfg.hint?.x ?? 0) * cfg.scale
      let hz = (cfg.hint?.z ?? 0) * cfg.scale
      // no ground at the hint (a gap in the map): start from the nearest ground piece instead
      if (sample(Math.round(hx / CELL), Math.round(hz / CELL)) === null && groundMeshes.length) {
        let best = Infinity
        const [tx, tz] = [hx, hz]
        for (const g of groundMeshes) {
          const b = g.geometry.boundingBox
          const cx = (b.min.x + b.max.x) / 2
          const cz = (b.min.z + b.max.z) / 2
          const d = Math.hypot(cx - tx, cz - tz) - Math.min(b.max.x - b.min.x, b.max.z - b.min.z) * 0.1 // a bit of preference for big pieces
          if (d < best && sample(Math.round(cx / CELL), Math.round(cz / CELL)) !== null) {
            best = d
            ;[hx, hz] = [cx, cz]
          }
        }
      }
      const room = (x, z) => {
        let best = 12
        for (const [x0, z0, x1, z1] of walls) {
          const dx = Math.max(x0 - x, 0, x - x1)
          const dz = Math.max(z0 - z, 0, z - z1)
          if (dx > best || dz > best) continue
          best = Math.min(best, Math.hypot(dx, dz))
        }
        return best
      }
      // the band along the edge no one walks into: at most a fifth of the map's narrow side
      edgeMargin = Math.min(EDGE_MARGIN, 0.2 * Math.min(all.max.x - all.min.x, all.max.z - all.min.z))
      let start = { x: hx, z: hz, score: -1 }
      const span = cfg.search ?? 60 // 0 = start exactly at the hint
      for (let x = hx - span; x <= hx + span; x += 3)
        for (let z = hz - span; z <= hz + span; z += 3) {
          if (sample(Math.round(x / CELL), Math.round(z / CELL)) === null) continue
          if (edgeDist(x, z) < edgeMargin) continue // too near the edge of the map
          const score = Math.min(room(x, z), 6) - Math.hypot(x - hx, z - hz) * 0.02
          if (score > start.score) start = { x, z, score }
        }
      if (start.score < 0) start = { x: hx, z: hz, score: 0 }
      const y0 = groundAt(start.x, start.z)
      Object.assign(stats, { pieces: pieces.length, ground: groundMeshes.length, walls: walls.length, start, y0, bounds: [all.min.toArray(), all.max.toArray()] })

      // 4. everything moves so the start is at the origin, on the ground
      const shift = new THREE.Vector3(-start.x, -y0, -start.z)
      for (const g of groundMeshes) {
        g.geometry.translate(shift.x, shift.y, shift.z)
        g.geometry.computeBoundingSphere()
      }
      heights.clear()
      edgeCache.clear() // measured before the shift
      top -= y0
      lastY = 0
      for (const [x0, z0, x1, z1] of walls) obstacles.boxes.push([x0 + shift.x, z0 + shift.z, x1 + shift.x, z1 + shift.z])
      for (const b of solids) {
        b[0] += shift.x
        b[3] += shift.x
        b[1] += shift.y
        b[4] += shift.y
        b[2] += shift.z
        b[5] += shift.z
      }
      // a plain floor all round under the model, so past its edge the view shows ground, not empty sky
      if (cfg.floor) {
        for (const g of groundMeshes) g.geometry.computeBoundingBox() // moved by the shift
        const low = groundMeshes.reduce((m, g) => Math.min(m, g.geometry.boundingBox.min.y), Infinity)
        const floor = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000), new THREE.MeshStandardMaterial({ color: cfg.floor, roughness: 0.95 }))
        floor.rotation.x = -Math.PI / 2
        floor.position.y = (Number.isFinite(low) ? low : 0) - 0.05
        floor.receiveShadow = true
        floor.userData.floor = true
        drawn.push(floor)
      }
      // only where the model has ground can he walk (not off its edge or into the sea)
      obstacles.walkable = (x, z) => sample(Math.round(x / CELL), Math.round(z / CELL)) !== null
      const m = 2
      const [x0, z0, x1, z1] = [all.min.x + shift.x - m, all.min.z + shift.z - m, all.max.x + shift.x + m, all.max.z + shift.z + m]
      obstacles.edgeMargin = edgeMargin
      obstacles.edgeDist = edgeDist
      const t = 2
      obstacles.boxes.push([x0 - t, z0 - t, x1 + t, z0], [x0 - t, z1, x1 + t, z1 + t], [x0 - t, z0, x0, z1], [x1, z0, x1 + t, z1])
      obstacles.bounds = [x0, z0, x1, z1]

      // 5. merge the drawn pieces per material (baked into place)
      const byKind = new Map()
      for (const mesh of meshes) {
        const mats = Array.isArray(mesh.material) ? null : mesh.material
        if (!mats) {
          // several materials on one mesh: keep it as it is
          const keep = mesh.clone()
          keep.geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld).translate(shift.x, shift.y, shift.z)
          keep.position.set(0, 0, 0)
          keep.rotation.set(0, 0, 0)
          keep.scale.set(1, 1, 1)
          drawn.push(keep)
          continue
        }
        let geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)
        geo.translate(shift.x, shift.y, shift.z)
        for (const name of Object.keys(geo.morphAttributes)) delete geo.morphAttributes[name]
        const sig = Object.keys(geo.attributes).sort().map((n) => `${n}${geo.attributes[n].itemSize}${geo.attributes[n].normalized ? 'n' : ''}`).join(',')
        const key = `${mats.uuid}|${sig}|${geo.index ? 'i' : 'n'}`
        if (!byKind.has(key)) byKind.set(key, { mat: mats, geos: [] })
        byKind.get(key).geos.push(geo)
      }
      for (const { mat, geos } of byKind.values()) {
        const merged = geos.length === 1 ? geos[0] : mergeGeometries(geos, false)
        if (!merged) continue
        if (geos.length > 1) geos.forEach((g) => g.dispose())
        mat.side = THREE.FrontSide
        if (mat.map) mat.map.anisotropy = 8
        const mesh = new THREE.Mesh(merged, mat)
        drawn.push(mesh)
      }
      for (const mesh of drawn) {
        mesh.castShadow = true
        mesh.receiveShadow = true
        mesh.matrixAutoUpdate = false
        mesh.updateMatrix()
        city.add(mesh)
      }
      meshes.forEach((mesh) => mesh.geometry.dispose()) // the originals are not drawn
      // where the model stands in the way at eye height: every triangle edge in
      // the band, traced onto the grid (once; the horizon check reads it)
      const a = new THREE.Vector3()
      const b = new THREE.Vector3()
      for (const mesh of drawn) {
        if (mesh.userData.floor) continue
        const pos = mesh.geometry.attributes.position
        const idx = mesh.geometry.index
        const count = idx ? idx.count : pos.count
        const at = (k) => (idx ? idx.getX(k) : k)
        for (let k = 0; k < count; k += 3)
          for (let e = 0; e < 3; e++) {
            a.fromBufferAttribute(pos, at(k + e))
            b.fromBufferAttribute(pos, at(k + ((e + 1) % 3)))
            if (Math.max(a.y, b.y) < EYE_BAND[0] || Math.min(a.y, b.y) > EYE_BAND[1]) continue
            const len = Math.hypot(b.x - a.x, b.z - a.z)
            if (len > 400) continue // a huge sheet, not a wall
            const steps = Math.max(1, Math.ceil(len / (CELL * 0.5)))
            for (let i = 0; i <= steps; i++) {
              const x = a.x + ((b.x - a.x) * i) / steps
              const z = a.z + ((b.z - a.z) * i) / steps
              eyeWalls.add(Math.round(x / CELL) * 100003 + Math.round(z / CELL))
            }
          }
      }
    })
    .catch((error) => {
      console.error(`${cfg.name} model could not load:`, error)
      throw new Error(cfg.missing || `The ${cfg.name} model is missing (${cfg.url}).`)
    })

  // n places for the scenes of a story, spread over the whole map: open spots
  // (room to walk and look round) on the ground, each as far as it can be
  // from the others. The first is the start (0, 0). Travel coordinates.
  const placeCache = new Map()
  function places(n) {
    if (placeCache.has(n)) return placeCache.get(n)
    const out = [{ x: 0, z: 0 }]
    const [bx0, bz0, bx1, bz1] = obstacles.bounds || [-50, -50, 50, 50]
    const boxes = obstacles.boxes
    const room = (x, z) => {
      let best = 10
      for (const [x0, z0, x1, z1] of boxes) {
        const dx = Math.max(x0 - x, 0, x - x1)
        const dz = Math.max(z0 - z, 0, z - z1)
        if (dx > best || dz > best) continue
        best = Math.min(best, Math.hypot(dx, dz))
      }
      return best
    }
    // open spots on a grid over the map
    const stepX = Math.max(3, (bx1 - bx0) / 48)
    const stepZ = Math.max(3, (bz1 - bz0) / 48)
    // how built-up a spot is: walls (buildings, fences, shops) within 30 m. A
    // place for a scene has things around it, not an empty beach or field.
    const centres = boxes.filter(([x0, z0, x1, z1]) => x1 - x0 < 200 && z1 - z0 < 200).map(([x0, z0, x1, z1]) => [(x0 + x1) / 2, (z0 + z1) / 2])
    const near = (x, z) => {
      let n = 0
      for (const [cx, cz] of centres) if (Math.abs(cx - x) < 30 && Math.abs(cz - z) < 30) n++
      return n
    }
    const spots = []
    // not near the outer edge: from there the camera would look past the model
    const mx = (bx1 - bx0) * 0.12
    const mz = (bz1 - bz0) * 0.12
    for (let x = bx0 + mx; x <= bx1 - mx; x += stepX)
      for (let z = bz0 + mz; z <= bz1 - mz; z += stepZ) {
        if (obstacles.walkable && !obstacles.walkable(x, z)) continue
        // well inside the margin: a scene there can look every way without seeing the edge
        if (obstacles.edgeDist && obstacles.edgeDist(x, z) < Infinity) continue
        // street level, like the start (flat roofs are ground too, but not a place to stand)
        if (Math.abs(groundAt(x, z)) > 3) continue
        const r = room(x, z)
        if (r >= 4) spots.push({ x, z, r, n: near(x, z) })
      }
    // only the built-up part of the map
    const busiest = spots.reduce((m, sp) => Math.max(m, sp.n), 0)
    for (let k = spots.length - 1; k >= 0; k--) if (spots[k].n < Math.max(4, busiest * 0.35)) spots.splice(k, 1)
    // farthest first: each new place as far as possible from those already picked
    // (a roomier spot wins a near tie), so the story visits the whole map
    while (out.length < n && spots.length) {
      let best = null
      let bestScore = -1
      for (const sp of spots) {
        let d = Infinity
        for (const p of out) d = Math.min(d, Math.hypot(sp.x - p.x, sp.z - p.z))
        const score = d * (0.8 + 0.04 * Math.min(sp.r, 10))
        if (score > bestScore) (bestScore = score), (best = sp)
      }
      out.push({ x: best.x, z: best.z })
      spots.splice(spots.indexOf(best), 1)
    }
    placeCache.set(n, out)
    return out
  }

  return {
    group,
    obstacles,
    ready,
    groundAt,
    places,
    get stats() {
      return stats
    },
    setDarkness() {},
    // The camera stays above the ground and in front of walls: if something is
    // between the character and the camera, the camera moves in, in front of it.
    // (Without this a hill behind him shows only sky, a wall shows black.)
    keepCamera(pos, target, travel) {
      if (!groundMeshes.length) return
      const base = groundAt(travel.x, travel.z)
      const ox = target.x + travel.x
      const oy = target.y + base
      const oz = target.z + travel.z
      // how far (0..1) along target -> target + (dx, dy, dz) is clear of walls and roofs
      const clear = (dx, dy, dz) => {
        let near = 1
        for (const b of solids) {
          let t0 = 0
          let t1 = near
          let miss = false
          for (const [o, d, lo, hi] of [[ox, dx, b[0], b[3]], [oy, dy, b[1], b[4]], [oz, dz, b[2], b[5]]]) {
            if (Math.abs(d) < 1e-9) {
              if (o < lo || o > hi) miss = true
              continue
            }
            let a = (lo - o) / d
            let c = (hi - o) / d
            if (a > c) [a, c] = [c, a]
            if (a > t0) t0 = a
            if (c < t1) t1 = c
            if (t0 > t1) {
              miss = true
              break
            }
          }
          // a box the target itself is inside (he stands under an awning) does not count
          if (!miss && t0 > 0 && t0 < near) near = t0
        }
        return near
      }
      const dx = pos.x - target.x
      const dy = pos.y - target.y
      const dz = pos.z - target.z
      const len = Math.hypot(dx, dy, dz)
      if (len > 0.01 && clear(dx, dy, dz) < 1) {
        // blocked: swing round him to the nearest clear side (same distance),
        // and only if every side is shut, move in as far as the clearest one allows
        let best = null
        for (const deg of [20, -20, 40, -40, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
          const a = (deg * Math.PI) / 180
          const rx = dx * Math.cos(a) + dz * Math.sin(a)
          const rz = -dx * Math.sin(a) + dz * Math.cos(a)
          const k = clear(rx, dy, rz)
          if (k >= 1) {
            best = { rx, rz, k: 1 }
            break
          }
          if (!best || k > best.k) best = { rx, rz, k }
        }
        const k = best.k >= 1 ? 1 : Math.max(0.3, best.k - 0.35 / len)
        pos.set(target.x + best.rx * k, target.y + dy * k, target.z + best.rz * k)
      }
      // never below the ground where the camera is (a hill behind him)
      const g = groundAt(pos.x + travel.x, pos.z + travel.z) - base
      if (pos.y < g + 0.6) pos.y = g + 0.6
    },
    // What a camera would see here, measured with a grid of rays (for the shot planner):
    //  blank: share of the frame that is a wall or roof right behind him (or, in POV, a few steps ahead)
    //  empty: share that is no ground at all (past the edge of the model, the void)
    //  sky:   share that hits nothing and looks up
    // bad: one number, 0 = a fine view; above ~0.3 the shot should be changed.
    viewCheck(camera, travel, { pov = false } = {}) {
      if (!groundMeshes.length) return { bad: 0 }
      camera.updateMatrixWorld() // set by setTime but not drawn yet: the rays need the new place
      const base = groundAt(travel.x, travel.z)
      const cp = camera.position
      const ox = cp.x + travel.x
      const oy = cp.y + base
      const oz = cp.z + travel.z
      const camDist = Math.hypot(cp.x, cp.z) // the character is at the origin
      const nearLimit = camDist + (pov ? 7 : 3.5)
      const dir = new THREE.Vector3()
      const COLS = 9
      const ROWS = 6
      let blank = 0
      let empty = 0
      let sky = 0
      let hitAny = 0
      let eye = 0 // rays near the horizon, at eye level
      let eyeShut = 0 // ... that hit a wall within a street's width of him
      for (let r = 0; r < ROWS; r++)
        for (let c = 0; c < COLS; c++) {
          dir.set(((c + 0.5) / COLS) * 2 - 1, ((r + 0.5) / ROWS) * 2 - 1, 0.5).unproject(camera).sub(cp).normalize()
          // nearest wall or roof along the ray
          let near = Infinity
          for (const b of solids) {
            let t0 = 0
            let t1 = near
            let miss = false
            for (const [o, d, lo, hi] of [[ox, dir.x, b[0], b[3]], [oy, dir.y, b[1], b[4]], [oz, dir.z, b[2], b[5]]]) {
              if (Math.abs(d) < 1e-9) {
                if (o < lo || o > hi) miss = true
                continue
              }
              let a1 = (lo - o) / d
              let a2 = (hi - o) / d
              if (a1 > a2) [a1, a2] = [a2, a1]
              if (a1 > t0) t0 = a1
              if (a2 < t1) t1 = a2
              if (t0 > t1) {
                miss = true
                break
              }
            }
            if (!miss && t0 < near) near = t0
          }
          // the ground along the ray (marched in steps), and whether there is any
          let ground = Infinity
          let voidHit = false
          if (dir.y < -0.01) {
            for (let d = 1; d < Math.min(near, 160); d += 1.5) {
              const x = ox + dir.x * d
              const z = oz + dir.z * d
              const y = oy + dir.y * d
              const known = sample(Math.round(x / CELL), Math.round(z / CELL))
              if (known === null) {
                if (y < oy - 0.5) {
                  voidHit = true
                  break
                }
                continue
              }
              if (y <= groundAt(x, z)) {
                ground = d
                break
              }
            }
          }
          if (near < Infinity || ground < Infinity) hitAny++
          if (Math.abs(dir.y) < 0.2) {
            eye++
            if (near < camDist + 22) eyeShut++
          }
          if (near < ground && near < nearLimit) blank++
          else if (voidHit) empty++
          else if (near === Infinity && ground === Infinity) {
            if (dir.y > 0) sky++
            else empty++
          }
        }
      const n = COLS * ROWS
      // the horizon: look level across the map from the camera, in a fan over the
      // picture's width. The first building really in the way (the drawn model at
      // eye height, not a rough box) stops the look; the end of the ground before it is the edge.
      let horizon = 0
      const fwd = camera.getWorldDirection(new THREE.Vector3())
      if (Math.abs(fwd.y) < HORIZON_PITCH) {
        const yaw = Math.atan2(fwd.x, fwd.z)
        const half = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect)
        for (let k = 0; k < HORIZON_RAYS; k++) {
          const a = yaw + half * ((k / (HORIZON_RAYS - 1)) * 2 - 1)
          const sx = Math.sin(a)
          const sz = Math.cos(a)
          for (let d = 1; d <= HORIZON_FAR; d += CELL * 0.5) {
            const ix = Math.round((ox + sx * d) / CELL)
            const iz = Math.round((oz + sz * d) / CELL)
            if (eyeWalls.has(ix * 100003 + iz)) break // a building in the way
            if (sample(ix, iz) === null) {
              horizon++
              break
            }
          }
        }
      }
      const horizonF = horizon / HORIZON_RAYS
      const blankF = blank / n
      const blankShare = hitAny ? blank / hitAny : 0
      const emptyF = empty / n
      const skyF = sky / n
      // shut in: at eye level there is nowhere to look (a wall across the whole view)
      const shut = eye ? eyeShut / eye : 0
      // any void at all is a bad view: the edge of the map must never show
      const bad = Math.max(blankF * (blankShare > 0.7 ? 1 : 0.3), shut > 0.85 ? shut : 0) + (empty ? 0.4 + emptyF * 1.5 : 0) + (horizon ? 0.4 + horizonF : 0) + Math.max(0, skyF - 0.75) * 2
      return { bad, blank: blankF, blankShare, empty: emptyF, sky: skyF, shut, horizon: horizonF }
    },
    update(travel) {
      const y = groundMeshes.length ? groundAt(travel.x, travel.z) : 0
      city.position.set(-travel.x, -y, -travel.z)
    },
    dispose() {
      for (const mesh of drawn) {
        mesh.geometry.dispose()
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const mat of mats) {
          for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'specularColorMap', 'specularIntensityMap']) mat[k]?.dispose?.()
          mat.dispose()
        }
      }
      for (const g of groundMeshes) g.geometry.dispose()
    },
  }
}

// ---------- the two model cities ----------

// "bbr2 - sun city strip" by amogusstrikesback2,
// https://sketchfab.com/3d-models/bbr2-sun-city-strip-0817ad40a0094fc9a126492f5aaf87d6
// CC-BY-4.0: free to use, credit the author (e.g. in the video description).
export const SUN_CITY_CREDIT = '"bbr2 - sun city strip" by amogusstrikesback2 (Sketchfab), CC BY 4.0'
export const createSunCity = () =>
  createModelCity({
    name: 'sun city strip',
    url: '/scenes/bbr2_-_sun_city_strip.glb',
    scale: 1.6, // the model is in metres; this makes the chibi about a child's height
    hint: { x: 317, z: 1005 }, // the main crossroads on the strip (picked from a top-down view)
    search: 60,
    floor: '#3d8fb8', // the sea round the strip
    missing: 'The sun city model is missing. Copy reference/bbr2_-_sun_city_strip.glb to public/scenes/.',
  })

// "Neighbourhood City Modular lowpoly" by golukumar,
// https://sketchfab.com/3d-models/neighbourhood-city-modular-lowpoly-6a0e3b97a8a54f2a909d351322916293
// Sketchfab Standard licence: fine in rendered videos; the .glb must not be
// redistributed (public/scenes/ is git-ignored).
export const createNeighbourhood = () =>
  createModelCity({
    name: 'neighbourhood',
    url: '/scenes/neighbourhood_city_modular_lowpoly.glb',
    scale: 2.4,
    hint: { x: 2.7, z: -1.6 }, // the middle of the model
    search: 40,
    floor: '#8d8a84',
    missing: 'The neighbourhood model is missing. Copy reference/neighbourhood_city_modular_lowpoly.glb to public/scenes/.',
  })

export const SUN_CITY_LIGHT = {
  hemi: ['#d8e8ff', '#94866e', 1.1], key: ['#fff0d0', 2.8], fill: ['#bcd6ff', 0.5], rim: ['#fff4e0', 1.3, [-3, 6, -8]],
  env: 0.6, fog: ['#d4e4f4', 120, 520],
  far: 600, // a big open city: see far down the strip
}
export const NEIGHBOURHOOD_LIGHT = {
  hemi: ['#d6e8ff', '#8a8478', 1.1], key: ['#fff1d8', 2.6], fill: ['#bcd6ff', 0.55], rim: ['#fff4e0', 1.4, [-3, 6, -8]],
  env: 0.6, fog: ['#cfe0f2', 80, 260],
  far: 300,
}

// "street city buildings (8)" by dasy444,
// https://sketchfab.com/3d-models/street-city-buildings-8-873c5f14ec464966a11a4d772d187270
// Sketchfab Standard licence (as above).
export const createStreetCity = () =>
  createModelCity({
    name: 'street',
    url: '/scenes/street_city_buildings_8.glb',
    scale: 5,
    hint: { x: -0.8, z: 1.3 }, // the open street through the square
    search: 0,
    floor: '#8d8a84',
    missing: 'The street model is missing. Copy reference/street_city_buildings_8.glb to public/scenes/.',
  })
