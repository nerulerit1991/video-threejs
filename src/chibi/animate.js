import { EXPRESSIONS, FACE_DEFAULTS } from './face.js'

// Animation is a pure function of time, so a video render is exact and repeatable.
// A "shot" is one piece of the timeline: what the character does for some seconds.

export const ACTIONS = ['idle', 'walk', 'run', 'run to walk', 'wave', 'jump', 'slide', 'sit', 'lie down', 'back flip', 'front flip']
// Eyes over a shot, on top of the expression: 'open slowly' (waking up, coming
// to), 'close slowly' (falling asleep, fainting), 'closed'.
export const EYES = ['normal', 'open slowly', 'close slowly', 'closed']
export const FACINGS = { front: 0, three: 0.6, side: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 }
// 'still' stays where it is placed and does not follow: the character moves through the frame.
// 'pov' looks out through the character's eyes.
export const CAMERAS = ['full', 'close', 'wide', 'low', 'high', 'birds eye', 'still', 'pov']
// Camera movement over a shot, on top of its camera angle (see applyCameraMove in stage.js).
export const CAMERA_MOVES = ['none', 'pan', 'zoom', 'rotate 360', 'shaky']
// How much of the scene's light is left per shot (moon behind clouds, lights out).
export const LIGHTS = { normal: 1, dim: 0.55, dark: 0.25, 'pitch dark': 0.08 }
// Colour grade per shot (see chibi/grade.js); 'none' leaves the picture as rendered.
export const GRADES = ['none', 'teal orange', 'cool', 'sepia', 'black & white']
export const DEFAULT_GRADE = 'teal orange' // what a shot gets unless another grade is picked
// Top speed per action. slide (run, then skid to a stop) changes speed during
// the shot: see speedOf(). Flips happen on the spot.
export const SPEED = { idle: 0, walk: 1.25, run: 3.4, 'run to walk': 3.4, wave: 0, jump: 0, slide: 3.4, sit: 0, 'lie down': 0, 'back flip': 0, 'front flip': 0 }
// Stride cycles per second; a foot lands twice per cycle (sound effects use this too).
export const STRIDE = { walk: 1.7, run: 2.7 }

const BLEND = 0.45 // seconds to blend into the next shot

const smooth = (x) => x * x * (3 - 2 * x)
const clamp01 = (x) => Math.min(1, Math.max(0, x))
const lerp = (a, b, t) => a + (b - a) * t

function hash(n) {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return s - Math.floor(s)
}

// Smooth 1D value noise, 0..1
function noise(x) {
  const i = Math.floor(x)
  const f = x - i
  return lerp(hash(i), hash(i + 1), smooth(f))
}

export function totalSeconds(shots) {
  return shots.reduce((sum, s) => sum + Math.max(0.1, Number(s.seconds) || 0), 0)
}

// Shots change with a hard cut. A shot glides in from the last one (camera,
// light and grade blend over BLEND seconds) only when it asks to (blend: true),
// and never after a text card or a jump to another place: nothing to blend from.
export const blendsIn = (shots, i) => i > 0 && shots[i].blend === true && !shots[i].jump && !shots[i - 1].card

// Find the shot at time t and how far we are into its blend.
export function locate(shots, t) {
  let start = 0
  for (let i = 0; i < shots.length; i++) {
    const len = Math.max(0.1, Number(shots[i].seconds) || 0)
    if (t < start + len || i === shots.length - 1) {
      const local = t - start
      const prev = i > 0 ? shots[i - 1] : shots[i]
      // a cut (the usual) starts the shot at once; a blend glides in from the last one
      const w = blendsIn(shots, i) ? smooth(clamp01(local / BLEND)) : 1
      return { index: i, shot: shots[i], prev, local, w, start }
    }
    start += len
  }
  return { index: 0, shot: shots[0], prev: shots[0], local: t, w: 1, start: 0 }
}

// A shot's camera effect; POV has none (it moves with the character's head).
const moveOf = (shot) => (shot.camera === 'pov' ? 'none' : shot.move || 'none')

// ---------- solid scenery ----------
// The backdrop's solid footprints (trunks, clumps, huts): circles the character
// cannot walk through. Set by the stage for the current backdrop; null = open ground.
let OBSTACLES = null
// how close the character's middle gets to a trunk: the big head sticks out
// about this far, so stopping here keeps it (and the push) clear of the bark
const BODY_RADIUS = 0.95
// o = { period, offsetX, list: [[x, z, r]] circles, boxes?: [[minX, minZ, maxX, maxZ]] }.
// period null = the scene does not repeat sideways (the street). The lists may
// fill in later (a model still loading): they are read on every query.
export function setObstacles(o) {
  OBSTACLES = o || null
}
// A big city has thousands of boxes: they go in a grid of cells, so a query
// only looks at the boxes in its own cell. Rebuilt when the list grows (a
// model finishing loading).
const GRID = 8
const EMPTY = []
function boxesNear(o, px, pz) {
  if (o.boxes.length < 64) return o.boxes
  let g = o._grid
  if (!g || g.n !== o.boxes.length) {
    g = o._grid = { n: o.boxes.length, cells: new Map() }
    for (const b of o.boxes) {
      const [cx0, cz0] = [Math.floor((b[0] - BODY_RADIUS) / GRID), Math.floor((b[1] - BODY_RADIUS) / GRID)]
      const [cx1, cz1] = [Math.floor((b[2] + BODY_RADIUS) / GRID), Math.floor((b[3] + BODY_RADIUS) / GRID)]
      if ((cx1 - cx0 + 1) * (cz1 - cz0 + 1) > 40000) continue // never: boxes that big are dropped by the scene
      for (let cx = cx0; cx <= cx1; cx++)
        for (let cz = cz0; cz <= cz1; cz++) {
          const k = cx * 100003 + cz
          const list = g.cells.get(k)
          if (list) list.push(b)
          else g.cells.set(k, [b])
        }
    }
  }
  return g.cells.get(Math.floor(px / GRID) * 100003 + Math.floor(pz / GRID)) || EMPTY
}
// One step of walking from (x0, z0) to (x1, z1); ox/oz = character offsets
// from still shots. Walking into a solid pushes the character off it and
// around it: the step turns to follow the solid's edge (toward the side the
// character was already off-centre to), so it keeps going and passes the
// trunk instead of stopping. Only when boxed in (both ways blocked) does it stop.
const WALL_STOP_COS = 0.8 // within ~37° of head-on
// from: [x, z] where the step starts. Given, the band along the edge of the map
// (o.edgeMargin wide) is solid too, but only for a step that goes nearer the
// edge: someone already in the band can always walk back out of it.
function solidAt(x, z, ox, oz, from) {
  const o = OBSTACLES
  const P = o.period
  const wrap = (wx) => (P ? ((wx % P) + P) % P : wx)
  const px = wrap(x + ox + o.offsetX)
  const pz = z + oz
  if (from && o.edgeDist) {
    const d = o.edgeDist(px, pz)
    if (d < o.edgeMargin && d < o.edgeDist(wrap(from[0] + ox + o.offsetX), from[1] + oz)) {
      // out of the band: toward where the ground goes on furthest
      let nx = 0
      let nz = 0
      for (let k = 0; k < 8; k++) {
        const a = (k * Math.PI) / 4
        const e = Math.min(o.edgeMargin + 2, o.edgeDist(px + Math.sin(a) * 2, pz + Math.cos(a) * 2))
        nx += Math.sin(a) * e
        nz += Math.cos(a) * e
      }
      const n = Math.hypot(nx, nz) || 1
      return { dx: (nx / n) * 1e-3, dz: (nz / n) * 1e-3, d: 1e-3, R: 1e-3, wall: true, edge: true }
    }
  }
  // off the model's ground (a gap, the sea, past the edge): solid, pushed back toward the ground
  if (o.walkable && !o.walkable(px, pz)) {
    let nx = 0
    let nz = 0
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4
      if (o.walkable(px + Math.sin(a) * 1.5, pz + Math.cos(a) * 1.5)) {
        nx += Math.sin(a)
        nz += Math.cos(a)
      }
    }
    const n = Math.hypot(nx, nz) || 1
    return { dx: (nx / n) * 1e-3, dz: (nz / n) * 1e-3, d: 1e-3, R: 1, wall: true }
  }
  // boxes (building footprints): too close to the nearest point of the box
  if (o.boxes)
    for (const [x0, z0, x1, z1] of boxesNear(o, px, pz)) {
      if (px < x0 - BODY_RADIUS || px > x1 + BODY_RADIUS || pz < z0 - BODY_RADIUS || pz > z1 + BODY_RADIUS) continue
      const cx = Math.min(Math.max(px, x0), x1)
      const cz = Math.min(Math.max(pz, z0), z1)
      const dx = px - cx
      const dz = pz - cz
      const d2 = dx * dx + dz * dz
      if (d2 >= BODY_RADIUS * BODY_RADIUS) continue
      if (d2 > 1e-10) return { dx, dz, d: Math.sqrt(d2), R: BODY_RADIUS, wall: true, box: [x0, z0, x1, z1] }
      // inside the box: out through the nearest side
      const sides = [[px - x0, -1, 0], [x1 - px, 1, 0], [pz - z0, 0, -1], [z1 - pz, 0, 1]].sort((a, b) => a[0] - b[0])
      const [e, nx, nz] = sides[0]
      return { dx: nx * 1e-3, dz: nz * 1e-3, d: 1e-3, R: e + BODY_RADIUS + 1e-3, wall: true, box: [x0, z0, x1, z1] }
    }
  for (const [sx, sz, sr] of o.list) {
    const R = sr + BODY_RADIUS
    const dz = pz - sz
    if (dz > R || dz < -R) continue
    let dx = px - sx
    if (P && dx > P / 2) dx -= P // the tiles repeat sideways
    else if (P && dx < -P / 2) dx += P
    const d2 = dx * dx + dz * dz
    if (d2 < R * R) return { dx, dz, d: Math.sqrt(d2) || 1e-6, R, center: [px - dx, pz - dz] }
  }
  return null
}
function step(x0, z0, x1, z1, ox, oz) {
  if (!OBSTACLES) return [x1, z1]
  const from = [x0, z0]
  const hit = solidAt(x1, z1, ox, oz, from)
  if (!hit) return [x1, z1]
  const mx = x1 - x0
  const mz = z1 - z0
  const len = Math.hypot(mx, mz) || 1e-6
  const nx = hit.dx / hit.d // out of the solid
  const nz = hit.dz / hit.d
  // a wall (building) met nearly head-on stops the walk, hands on it; sliding
  // along a long wall would look like moonwalking. Trunks are steered around.
  if (hit.wall && -(mx * nx + mz * nz) / len > WALL_STOP_COS) return [x0, z0]
  // along the edge, on the side the step already leans to (dead centre: go right)
  let tx = -nz
  let tz = nx
  if (mx * tx + mz * tz < 0) {
    tx = -tx
    tz = -tz
  }
  for (const [ax, az] of [[tx, tz], [-tx, -tz]]) {
    // a full step along the edge, then back out to just touching it
    const ex = x0 + ax * len
    const ez = z0 + az * len
    const h = solidAt(ex, ez, ox, oz, from)
    const k = h && !h.edge ? (h.R - h.d) / h.d + 1e-4 : 0
    const px = ex + (h ? h.dx * k : 0)
    const pz = ez + (h ? h.dz * k : 0)
    if (!solidAt(px, pz, ox, oz, from)) return [px, pz]
  }
  return [x0, z0] // boxed in
}
// A still shot may place the character inside a solid: push it out.
function pushOut(x, z, ox, oz) {
  if (!OBSTACLES) return [x, z]
  const hit = solidAt(x, z, ox, oz)
  if (!hit) return [x, z]
  const k = (hit.R - hit.d) / hit.d + 0.001
  return [x + hit.dx * k, z + hit.dz * k]
}

// ---------- walking with steering ----------
// Where the character has walked to by time t (scrolls the ground), and which
// way he is facing. Each shot's facing is where he WANTS to go. When something
// solid is in the way he looks for the way round it: he turns toward the
// nearest open direction (keeping to the same side, so he never dithers or
// circles), walks that way facing where he walks, and turns back to the shot's
// facing as soon as the way is clear. Only when every way is shut (a dead end)
// does he stop, facing the wall. Standing still he turns to the shot's facing.
//
// Simulated in fixed steps from t = 0 and cached, so any t gives the same
// answer (exact renders) and playing forward is cheap.
const SIM_DT = 1 / 120
const TURN_RATE = 5.5 // radians per second the body can turn
const PROBE = 0.35 // how far ahead (units) he checks that a direction is open
const DETOUR_STEP = Math.PI / 12 // tries directions 15°, 30°, … off the wanted one
const DETOUR_MAX = Math.PI * 0.8 // up to 144°; past that it counts as a dead end
const angleTo = (from, to) => Math.atan2(Math.sin(to - from), Math.cos(to - from))

// Which way round an obstacle is shorter: +1 = to the character's left of
// `want` (toward +angle), -1 = right. For a box: how far its corners reach
// along each sideways direction; for a trunk: the side he is already off-centre to.
function shorterSide(hit, px, pz, want, open) {
  const cost = (sd) => {
    const a = want + sd * Math.PI / 2
    const tx = Math.sin(a)
    const tz = Math.cos(a)
    if (hit.box) {
      const [x0, z0, x1, z1] = hit.box
      return Math.max(...[[x0, z0], [x1, z0], [x0, z1], [x1, z1]].map(([cx, cz]) => (cx - px) * tx + (cz - pz) * tz))
    }
    if (hit.center) return (hit.center[0] - px) * tx + (hit.center[1] - pz) * tz
    return 0
  }
  const l = cost(1)
  const r = cost(-1)
  // a side that is shut right away is not a way round
  const lOpen = [1, 2, 3, 4, 5, 6].some((k) => open(want + (k * Math.PI) / 12))
  const rOpen = [1, 2, 3, 4, 5, 6].some((k) => open(want - (k * Math.PI) / 12))
  if (lOpen !== rOpen) return lOpen ? 1 : -1
  return l <= r ? 1 : -1
}

// one cached path per shot list: each character in the cast has its own list
// (the same moves, its own actions), so keep a few
const SIMS = new Map()
function simKey(shots) {
  const o = OBSTACLES
  return JSON.stringify([
    shots.map((s) => [s.action, s.seconds, s.facing, s.camera, s.start, s.blend, s.card, s.turn, s.jump]),
    o ? [o.list?.length, o.boxes?.length, o.period] : null,
  ])
}
function simulate(shots, n) {
  const key = simKey(shots)
  let S = SIMS.get(key)
  if (!S || S.obstacles !== OBSTACLES) {
    // shot boundaries in steps, and where still shots move the character
    const lens = shots.map(lenOf)
    S = { key, obstacles: OBSTACLES, lens, X: [0], Z: [0], H: [wantOf(shots[0])], J: [false], side: 0, ox: 0, oz: 0, shot: -1, len: 1 }
    SIMS.delete(key)
    SIMS.set(key, S)
    while (SIMS.size > 12) SIMS.delete(SIMS.keys().next().value)
  }
  while (S.X.length <= n + 1) {
    const k = S.X.length - 1 // simulate step k → k+1
    const tm = (k + 0.5) * SIM_DT
    // which shot this step is in
    let i = 0
    let start = 0
    while (i < shots.length - 1 && tm >= start + S.lens[i]) start += S.lens[i++]
    let x = S.X[k]
    let z = S.Z[k]
    let h = S.H[k]
    const shot = shots[i]
    const want = wantOf(shot)
    let jumped = false
    if (i !== S.shot) {
      // a new shot: a still shot places the character; a cut snaps the facing
      for (let j = S.shot + 1; j <= i; j++)
        if (shots[j].camera === 'still') {
          S.ox += shots[j].start?.[0] || 0
          S.oz += shots[j].start?.[1] || 0
        }
      if (!blendsIn(shots, i)) h = want
      // a new place: the story moves to another spot on the map (planShots sets it)
      for (let j = S.shot + 1; j <= i; j++)
        if (Array.isArray(shots[j].jump) && j > 0) {
          x = shots[j].jump[0] - S.ox
          z = shots[j].jump[1] - S.oz
          h = want
          S.side = 0
          jumped = true
        }
      S.shot = i
      ;[x, z] = pushOut(x, z, S.ox, S.oz)
    }
    const len = S.lens[i]
    const u = tm - start
    const prev = i > 0 ? shots[i - 1] : shot
    const prevV = speedOf(prev.action, S.lens[Math.max(0, i - 1)], S.lens[Math.max(0, i - 1)])
    const d = lerp(!blendsIn(shots, i) ? speedOf(shot.action, u, len) : prevV, speedOf(shot.action, u, len), Math.min(1, u / BLEND)) * SIM_DT
    let target = want
    if (d > 0 && OBSTACLES) {
      const at = (a) => solidAt(x + Math.sin(a) * PROBE, z + Math.cos(a) * PROBE, S.ox, S.oz, [x, z])
      const open = (a) => !at(a)
      const ahead = at(want)
      if (!ahead) S.side = 0
      else {
        // which way round: first time, the side where the thing in the way ends
        // sooner; after that, keep to it (switching sides is what makes a
        // character dither or go round and round)
        if (!S.side) S.side = shorterSide(ahead, x + S.ox, z + S.oz, want, open)
        target = null
        for (let a = DETOUR_STEP; a <= DETOUR_MAX + 1e-6; a += DETOUR_STEP)
          if (open(want + S.side * a)) {
            target = want + S.side * a
            break
          }
        if (target == null) target = want // dead end: face the wall and push
      }
    }
    // turn the body toward where it is heading, at a limited speed
    const turn = angleTo(h, target)
    const maxTurn = TURN_RATE * SIM_DT
    h += Math.max(-maxTurn, Math.min(maxTurn, turn))
    if (d > 0) {
      // walk the way the body points once it is roughly turned; a hard turn first slows down
      const along = Math.max(0, Math.cos(turn))
      const dd = d * along
      if (dd > 0) [x, z] = step(x, z, x + Math.sin(h) * dd, z + Math.cos(h) * dd, S.ox, S.oz)
    }
    S.X.push(x)
    S.Z.push(z)
    S.H.push(h)
    S.J.push(jumped)
  }
  return S
}

// the way a shot wants to face, in the world: its facing, turned by shot.turn
// (degrees: the whole shot, character and camera, swung round to head down
// another street; set by the planner). Still shots are placed by hand: no turn.
export const turnOf = (shot) => (shot && shot.camera !== 'still' ? ((Number(shot.turn) || 0) * Math.PI) / 180 : 0)
function wantOf(shot) {
  return (FACINGS[shot?.facing] ?? 0) + turnOf(shot)
}

// How close (m) the nearest solid is straight ahead of the character's face at
// time t, looking up to `far` m; Infinity when open. Standing nose to a wall or a
// sign is no way to stand: the shot planner turns such shots round.
export function wallAhead(shots, t, far = 2.2) {
  if (!OBSTACLES || !shots.length) return Infinity
  const { x, z, heading } = travelAt(shots, t)
  for (let d = 0.3; d <= far - BODY_RADIUS + 1e-6; d += 0.2)
    if (solidAt(x + Math.sin(heading) * d, z + Math.cos(heading) * d, 0, 0)) return d + BODY_RADIUS
  return Infinity
}

// How far ahead (along the way he faces at time t) the map's ground ends: the
// edge of the map, a gap, the sea. Infinity if it goes on past `far`. Walls and
// buildings do not count here (see wallAhead).
export function edgeAhead(shots, t, far = 12) {
  if (!OBSTACLES?.walkable || !shots.length) return Infinity
  const o = OBSTACLES
  const P = o.period
  const { x, z, heading } = travelAt(shots, t)
  for (let d = 0.5; d <= far; d += 0.5) {
    const wx = x + Math.sin(heading) * d + o.offsetX
    const px = P ? ((wx % P) + P) % P : wx
    if (!o.walkable(px, z + Math.cos(heading) * d)) return d
  }
  return Infinity
}

// { x, z } travelled by time t, and heading: the way the body faces (radians).
export function travelAt(shots, t) {
  if (!shots.length) return { x: 0, z: 0, heading: 0 }
  const f = Math.max(0, t) / SIM_DT
  const n = Math.floor(f)
  const S = simulate(shots, n)
  let w = f - n
  if (S.J[n + 1]) w = w < 0.5 ? 0 : 1 // a jump to a new place: no sliding across the map
  return {
    x: lerp(S.X[n], S.X[n + 1], w),
    z: lerp(S.Z[n], S.Z[n + 1], w),
    // a cut snaps the body round in one step: show the new heading from the
    // cut's first frame, never a frame turned halfway (or the last shot's way)
    heading: Math.abs(angleTo(S.H[n], S.H[n + 1])) > TURN_RATE * SIM_DT * 1.5 ? S.H[n + 1] : S.H[n] + angleTo(S.H[n], S.H[n + 1]) * w,
  }
}

// ---------- shot-local actions (jump, slide, flips) ----------
const JUMP_PERIOD = 1.2 // one hop: crouch, launch, air, land, recover
const JUMP_HEIGHT = 0.8
const SKID = 0.8 // seconds the slide takes to stop

// When the slide starts skidding in a shot of length len.
const skidStart = (len) => Math.max(0.5, Math.min(len * 0.45, len - SKID - 0.3))

// Speed (units/s) at `local` seconds into a shot of length `len`.
// 'run to walk': runs for the first quarter, eases down over the middle half,
// walks the last quarter. 0 = running … 1 = walking.
export const slowing = (local, len) => smooth(clamp01((local - len * 0.25) / (len * 0.5)))
// stride cycles done by `local` seconds into a 'run to walk' shot (the step rate
// falls with the speed, so the phase is the sum of the rate, not rate × time)
function slowingPhase(local, len) {
  const n = Math.max(1, Math.ceil(local * 60))
  const dt = local / n
  let ph = 0
  for (let k = 0; k < n; k++) ph += lerp(STRIDE.run, STRIDE.walk, slowing((k + 0.5) * dt, len)) * dt
  return ph
}

function speedOf(action, local, len) {
  if (action === 'run to walk') return lerp(SPEED.run, SPEED.walk, slowing(local, len))
  if (action === 'slide') {
    const s = skidStart(len)
    return local < s ? SPEED.slide : SPEED.slide * Math.pow(Math.max(0, 1 - (local - s) / SKID), 1.4)
  }
  return SPEED[action] || 0
}

// Feet planted, knees bent by `a` radians: the hips drop exactly as far as the
// legs fold (thigh and shin are both 0.3 long), so the feet stay on the ground.
function crouch(p, a) {
  for (const s of ['L', 'R']) {
    p['hip' + s + 'X'] = -a
    p['knee' + s + 'X'] = 2 * a
    p['ankle' + s + 'X'] = -a
  }
  p.rootY = -0.6 * (1 - Math.cos(a))
}

function jumpPose(p, local, t) {
  const s = (local % JUMP_PERIOD) / JUMP_PERIOD
  const seg = (a, b) => clamp01((s - a) / (b - a))
  let bend = 0 // knee fold while on the ground
  let y = 0 // height of the feet off the ground
  let arms = 0 // -1 swung back … 1 thrown up
  let tuck = 0
  if (s < 0.25) {
    // anticipation: sink down, arms swing back
    const k = smooth(seg(0, 0.25))
    bend = 0.75 * k
    arms = -k
  } else if (s < 0.32) {
    // push off: legs extend, arms whip up
    const k = smooth(seg(0.25, 0.32))
    bend = 0.75 * (1 - k)
    arms = lerp(-1, 1, k)
  } else if (s < 0.78) {
    // in the air: a parabola, knees tucked at the top
    const k = seg(0.32, 0.78)
    y = 4 * JUMP_HEIGHT * k * (1 - k)
    tuck = Math.sin(Math.PI * k)
    arms = 1 - 0.4 * k
  } else if (s < 0.9) {
    // land: absorb with the knees
    const k = seg(0.78, 0.9)
    bend = 0.65 * Math.sin(Math.PI * Math.min(1, k * 1.4) * 0.5)
    arms = 0.6 * (1 - k)
  } else {
    bend = 0.65 * (1 - smooth(seg(0.9, 1)))
  }
  crouch(p, bend)
  if (tuck > 0) {
    for (const side of ['L', 'R']) {
      p['hip' + side + 'X'] = -0.75 * tuck
      p['knee' + side + 'X'] = 1.3 * tuck
      p['ankle' + side + 'X'] = 0.2 * tuck
    }
  }
  p.rootY += y
  p.spineX = 0.35 * bend - 0.08 * tuck
  p.headX = -0.15 * bend + 0.12 * Math.max(0, arms)
  // arms: back = +X, up overhead = toward -2.7 with the arms out a little
  const up = Math.max(0, arms)
  const back = Math.max(0, -arms)
  p.shoulderLX = 0.7 * back - 2.7 * up
  p.shoulderRX = p.shoulderLX
  p.shoulderLZ = 0.15 + 0.35 * up
  p.shoulderRZ = -p.shoulderLZ
  p.elbowLX = p.elbowRX = -0.25 - 0.3 * back
  p.headZ = 0.04 * Math.sin(t * 0.7)
}

function runCycle(p, t, freq, amp) {
  const ph = t * freq * Math.PI * 2
  Object.assign(p, legs(ph, 0.85 * amp, 1.5 * amp, amp))
  p.shoulderLX = Math.sin(ph + Math.PI) * 0.95 * amp
  p.shoulderRX = Math.sin(ph) * 0.95 * amp
  p.elbowLX = p.elbowRX = -1.35 * amp
  p.shoulderLZ = 0.28
  p.shoulderRZ = -0.28
  p.rootY = 0.1 * amp * Math.abs(Math.cos(ph)) - 0.06 * amp
  p.spineX = 0.24 * amp
  p.spineY = Math.sin(ph) * 0.16 * amp
  p.hipsY = -Math.sin(ph) * 0.12 * amp
  p.headX = -p.spineX * 0.7
  p.headY = -p.spineY * 0.8
}

// The skid: lean back, lead leg braced out front with the heel digging in,
// back knee bent, arms flung back for balance, a judder while sliding.
const SKID_POSE = {
  spineX: -0.32, hipsX: -0.08, headX: 0.3, rootY: -0.06,
  hipLX: -0.9, kneeLX: 0.15, ankleLX: 0.45,
  hipRX: 0.1, kneeRX: 1.3, ankleRX: -0.55,
  shoulderLX: 0.9, shoulderLZ: 0.95, elbowLX: -0.4,
  shoulderRX: 0.9, shoulderRZ: -0.95, elbowRX: -0.4,
}

function slidePose(p, local, len, t) {
  const s = skidStart(len)
  const run = { ...p }
  runCycle(run, t, STRIDE.run, 1)
  if (local < s) return Object.assign(p, run)
  const k = smooth(clamp01((local - s) / 0.18)) // drop into the skid
  const stopped = local - s - SKID
  const r = smooth(clamp01((stopped - 0.15) / 0.5)) // straighten up after stopping
  const fast = Math.max(0, 1 - (local - s) / SKID)
  for (const key in p) {
    const skid = key in SKID_POSE ? SKID_POSE[key] : 0
    p[key] = lerp(lerp(run[key], skid, k), p[key], r)
  }
  p.rootY += fast * k * 0.012 * Math.sin(t * 70) // judder over the ground
  p.headZ += fast * k * 0.03 * Math.sin(t * 43)
}

// Flip on the spot, once per FLIP_PERIOD: crouch, spring up, tuck and spin a full
// turn around the middle of the body, open out, land with bent knees.
// dir = 1 front flip (head goes forward and down), -1 back flip.
const FLIP_PERIOD = 1.6
const FLIP_HEIGHT = 1.45
const FLIP_PIVOT = 1.35 // height above the feet the body spins around

function flipPose(p, local, t, dir) {
  const s = (local % FLIP_PERIOD) / FLIP_PERIOD
  const seg = (a, b) => clamp01((s - a) / (b - a))
  let bend = 0
  let y = 0
  let tuck = 0
  let arms = 0 // -1 swung back … 1 thrown up
  let spin = 0 // 0..1 of the turn
  if (s < 0.22) {
    const k = smooth(seg(0, 0.22))
    bend = 0.85 * k
    arms = -k
  } else if (s < 0.3) {
    const k = smooth(seg(0.22, 0.3))
    bend = 0.85 * (1 - k)
    arms = lerp(-1, 1, k)
  } else if (s < 0.8) {
    const k = seg(0.3, 0.8)
    y = 4 * FLIP_HEIGHT * k * (1 - k)
    spin = smooth(clamp01((k - 0.06) / 0.84))
    tuck = smooth(clamp01(k / 0.25)) * (1 - smooth(clamp01((k - 0.7) / 0.25)))
    arms = 1 - tuck
  } else if (s < 0.9) {
    const k = seg(0.8, 0.9)
    bend = 0.75 * Math.sin(Math.PI * Math.min(1, k * 1.4) * 0.5)
    arms = 0.5 * (1 - k)
  } else {
    bend = 0.75 * (1 - smooth(seg(0.9, 1)))
  }
  crouch(p, bend)
  // tucked: knees pulled to the chest, hands grabbing the shins
  for (const side of ['L', 'R']) {
    p['hip' + side + 'X'] = lerp(p['hip' + side + 'X'], -1.7, tuck)
    p['knee' + side + 'X'] = lerp(p['knee' + side + 'X'], 2.3, tuck)
    p['ankle' + side + 'X'] = lerp(p['ankle' + side + 'X'], 0.3, tuck)
  }
  const up = Math.max(0, arms)
  const back = Math.max(0, -arms)
  p.shoulderLX = p.shoulderRX = 0.7 * back - 2.7 * up - 1.3 * tuck
  p.shoulderLZ = 0.15 + 0.35 * up + 0.1 * tuck
  p.shoulderRZ = -p.shoulderLZ
  p.elbowLX = p.elbowRX = -0.25 - 0.3 * back - 0.9 * tuck
  p.spineX = 0.35 * bend + 0.35 * tuck
  p.headX = -0.15 * bend + (dir > 0 ? 0.3 : -0.25) * tuck
  // full turn, wrapped to -π..π so the next hop starts from upright
  let a = dir * spin * Math.PI * 2
  if (a > Math.PI) a -= Math.PI * 2
  if (a < -Math.PI) a += Math.PI * 2
  p.rootPitch = a
  p.rootY += y
}

function blink(t) {
  // Blinks every 2–4.5 s, sometimes a double blink.
  let at = 0.8
  for (let k = 0; k < 400; k++) {
    const d = Math.abs(t - at)
    if (d < 0.09) return 1 - smooth(d / 0.09)
    if (at > t + 1) break
    at += hash(k) < 0.15 ? 0.28 : 2 + hash(k + 50) * 2.5
  }
  return 0
}

function talkAmount(t) {
  // Syllable-like mouth motion with short pauses between "words".
  const syll = noise(t * 9.5) * 0.7 + 0.3 * Math.abs(Math.sin(t * 17.3))
  const words = smooth(clamp01((noise(t * 1.7 + 40) - 0.25) * 3))
  return clamp01((syll - 0.15) * 1.3) * words
}

const ZERO = {
  rootY: 0, rootX: 0, rootPitch: 0, yaw: 0,
  hipsX: 0, hipsY: 0, hipsZ: 0,
  spineX: 0, spineY: 0, spineZ: 0,
  neckX: 0, headX: 0, headY: 0, headZ: 0,
  shoulderLX: 0, shoulderLY: 0, shoulderLZ: 0.12, elbowLX: 0, elbowLZ: 0,
  shoulderRX: 0, shoulderRY: 0, shoulderRZ: -0.12, elbowRX: 0, elbowRZ: 0,
  armStretch: 1,
  hipLX: 0, hipLZ: 0, kneeLX: 0, ankleLX: 0,
  hipRX: 0, hipRZ: 0, kneeRX: 0, ankleRX: 0,
  chair: 0, // 1 = sitting: the character's own chair is shown under them
}

// Both palms on the cheeks (the surprised face). The chibi's arms are far too
// short to reach its big head, so they stretch while the hands are up, a
// cartoon convention; the angles were solved against the rig so the palms land
// on the lower cheeks. The head holds still so the hands stay put.
// Meeting something solid. While steering around a trunk the hand on its side
// reaches out and pushes off it (PUSH_OFF, mirrored for the left), the body
// leaning away. Boxed in and stopped: both hands on it (PUSH), legs stepping smaller.
const PUSH_OFF_R = { shoulderRX: -1.05, shoulderRY: -0.25, shoulderRZ: -1.05, elbowRX: -0.25, elbowRZ: 0, spineZ: 0.1, headZ: 0.06 }
const PUSH = {
  shoulderLX: -1.5, shoulderLY: 0.1, shoulderLZ: 0.3, elbowLX: -0.3, elbowLZ: 0,
  shoulderRX: -1.5, shoulderRY: -0.1, shoulderRZ: -0.3, elbowRX: -0.3, elbowRZ: 0,
  spineX: 0.12, headX: -0.22, neckX: -0.05,
}
const PUSH_LEGS = 0.45 // how much of the stride stays while stopped and pushing
const PUSH_WINDOW = 0.5 // seconds looked back (also about how long the push blends in)

// How the last moment of walking differed from straight ahead:
//   side: -1 … 1, turned aside by a solid (+ = went left, so the solid is on the right)
//   stopped: 0 … 1, how much less ground was covered than the action asked for
function contact(shots, t, at, yaw) {
  const none = { side: 0, stopped: 0 }
  if (!OBSTACLES) return none
  const v = speedOf(at.shot.action, at.local, lenOf(at.shot))
  if (v < 0.3) return none
  const w = Math.min(PUSH_WINDOW, t)
  if (w < 0.05) return none
  const a = travelAt(shots, t - w)
  const b = travelAt(shots, t)
  const dx = b.x - a.x
  const dz = b.z - a.z
  const want = v * w
  const leftward = dx * Math.cos(yaw) - dz * Math.sin(yaw) // the character's left is its +x
  return {
    side: Math.max(-1, Math.min(1, (leftward / want) * 2.2)),
    stopped: clamp01(1 - Math.hypot(dx, dz) / want),
  }
}

const HANDS_ON_FACE = {
  shoulderLX: -1.677, shoulderLY: 0.087, shoulderLZ: -0.153, elbowLX: -0.637, elbowLZ: 0.106,
  shoulderRX: -1.677, shoulderRY: -0.087, shoulderRZ: 0.153, elbowRX: -0.637, elbowRZ: -0.106,
  armStretch: 1.58, headX: 0.174, headY: 0, headZ: 0, neckX: 0.05,
}

function legs(p, a, knee, lift) {
  const pose = {}
  for (const [side, off] of [['L', 0], ['R', Math.PI]]) {
    const ph = p + off
    const swing = Math.sin(ph) * a // + = leg back
    const forward = Math.cos(ph) < 0 // swinging forward → bend the knee
    const k = 0.1 + knee * Math.pow(Math.max(0, -Math.cos(ph)), 1.3) + lift * Math.max(0, Math.sin(ph)) * 0.3
    pose['hip' + side + 'X'] = swing - (forward ? 0.05 : 0)
    pose['knee' + side + 'X'] = k
    pose['ankle' + side + 'X'] = -swing * 0.35 - k * 0.45
  }
  return pose
}

// One step cycle at phase ph (radians), r = 1 running … 0 walking (in between
// for a run slowing to a walk).
function gaitPose(p, ph, r) {
  const m = (walk, run) => lerp(walk, run, r)
  Object.assign(p, legs(ph, m(0.5, 0.85), m(0.75, 1.5), r))
  const arm = m(0.5, 0.95)
  // Each arm swings opposite to the leg on its side.
  p.shoulderLX = Math.sin(ph + Math.PI) * arm
  p.shoulderRX = Math.sin(ph) * arm
  p.elbowLX = m(-0.3 - 0.15 * Math.max(0, -Math.sin(ph + Math.PI)), -1.35)
  p.elbowRX = m(-0.3 - 0.15 * Math.max(0, -Math.sin(ph)), -1.35)
  p.shoulderLZ = m(0.16, 0.28)
  p.shoulderRZ = -m(0.16, 0.28)
  p.rootY = m(0.04, 0.1) * Math.abs(Math.cos(ph)) - m(0.015, 0.06)
  p.spineX = m(0.06, 0.24)
  p.hipsX = m(0.02, 0.06)
  p.spineY = Math.sin(ph) * m(0.1, 0.16)
  p.hipsY = -Math.sin(ph) * m(0.08, 0.12)
  p.hipsZ = Math.cos(ph) * 0.04
  p.headX = -p.spineX * 0.7 + Math.abs(Math.cos(ph)) * 0.04
  p.headY = -p.spineY * 0.8
  p.headZ = Math.sin(ph) * 0.05
}

// Lying on his back on the ground, across the picture (the body turned a
// quarter from the shot's facing), face up, breathing; the head rests on the
// ground, so the body tips back a little short of flat (the chibi head is far
// bigger than the body). lieK: 0 standing … 1 lying, for the fall and getting up.
export const LIE_PITCH = -1.25
export const LIE_DROP = -0.6 // root height: the back of the head and the body rest on the ground (measured)
// Sitting on a plastic chair (the chair comes with the character, see
// character.js): thighs level, shins down, hands resting on the lap.
// The hips drop to the seat; the chair stays on the ground (applyPose).
export const SIT_DROP = -0.3
function sitPose(p, t) {
  const breathe = Math.sin(t * 1.9)
  Object.assign(p, {
    chair: 1,
    rootY: SIT_DROP,
    hipsX: 0, hipsZ: 0, spineZ: 0.01 * Math.sin(t * 0.8),
    spineX: -0.06 + 0.012 * breathe,
    hipLX: -1.52, hipRX: -1.5, hipLZ: 0.1, hipRZ: -0.1,
    kneeLX: 1.48, kneeRX: 1.5, ankleLX: 0.04, ankleRX: 0.02,
    shoulderLX: -0.5, shoulderLZ: 0.2, elbowLX: -0.75,
    shoulderRX: -0.5, shoulderRZ: -0.2, elbowRX: -0.75,
  })
}
function liePose(p, t) {
  const breathe = Math.sin(t * 1.6)
  Object.assign(p, {
    rootPitch: LIE_PITCH, rootY: LIE_DROP,
    spineX: 0.012 * breathe, hipsX: -0.12, headX: 0.3, headY: 0.18, headZ: 0.05, neckX: -0.05,
    shoulderLX: 0.15, shoulderLZ: 0.55, elbowLX: -0.35, shoulderRX: 0.25, shoulderRZ: -0.45, elbowRX: -0.6,
    hipLX: 0.05, hipLZ: 0.12, kneeLX: 0.25, ankleLX: 0.35, hipRX: -0.25, hipRZ: -0.08, kneeRX: 0.6, ankleRX: 0.2,
  })
}

function poseFor(action, t, talking, local = 0, len = 1) {
  const p = { ...ZERO }
  const breathe = Math.sin(t * 2.2)

  if (action === 'walk' || action === 'run' || action === 'run to walk') {
    // r: how much of a run it is (1 run … 0 walk); the cycle's phase in turns
    let r
    let cyc
    if (action === 'run to walk') {
      r = 1 - slowing(local, len)
      cyc = (t - local) * STRIDE.run + slowingPhase(local, len)
    } else {
      r = action === 'run' ? 1 : 0
      cyc = t * STRIDE[action]
    }
    gaitPose(p, cyc * Math.PI * 2, r)
  } else {
    // Idle: breathe, sway, look around a little.
    p.spineX = 0.015 * breathe
    p.rootY = -0.008 + 0.008 * breathe
    p.hipsZ = 0.025 * Math.sin(t * 0.9)
    p.spineZ = -0.03 * Math.sin(t * 0.9)
    p.headY = 0.22 * (noise(t * 0.35) - 0.5)
    p.headZ = 0.05 * Math.sin(t * 0.7) + 0.05
    p.headX = 0.04 * (noise(t * 0.5 + 9) - 0.5)
    p.shoulderLZ = 0.14 + 0.02 * breathe
    p.shoulderRZ = -0.14 - 0.02 * breathe
    p.elbowLX = -0.12
    p.elbowRX = -0.12
    p.kneeLX = 0.04
    p.kneeRX = 0.04
    p.hipLZ = 0.03
    p.hipRZ = -0.03

    if (action === 'lie down') liePose(p, t)
    else if (action === 'sit') sitPose(p, t)
    else if (action === 'jump') jumpPose(p, local, t)
    else if (action === 'slide') slidePose(p, local, len, t)
    else if (action === 'front flip') flipPose(p, local, t, 1)
    else if (action === 'back flip') flipPose(p, local, t, -1)

    if (action === 'wave') {
      const w = Math.sin(t * 9)
      p.shoulderRZ = -2.5
      p.shoulderRX = -0.25
      p.elbowRZ = -0.55 + 0.4 * w
      p.headZ = 0.12
      p.spineZ = 0.05
    }
  }

  if (talking) {
    // Talk: small nods and a hand gesture when standing.
    p.headX += 0.06 * (noise(t * 3.1 + 5) - 0.4)
    p.headZ += 0.05 * (noise(t * 1.3 + 2) - 0.5)
    if (action === 'idle' || action === 'sit' || (action === 'slide' && local > skidStart(len) + SKID + 0.6)) {
      const g = noise(t * 0.9 + 3)
      p.shoulderLX = -0.45 * g
      p.elbowLX = -1.0 * g - 0.12
      p.shoulderLZ = 0.2 + 0.15 * g
    }
  }
  return p
}

function face(at, t) {
  const a = { ...FACE_DEFAULTS, ...(EXPRESSIONS[at.prev.expression] || EXPRESSIONS.neutral) }
  const b = { ...FACE_DEFAULTS, ...(EXPRESSIONS[at.shot.expression] || EXPRESSIONS.neutral) }
  // Blend expressions a little faster than the body.
  const w = at.index > 0 ? Math.min(1, at.w * 1.6) : 1
  const expr = {}
  for (const k in b) expr[k] = lerp(a[k] ?? 0, b[k], w)
  const talkW = (at.shot.talk ? w : 0) + (at.prev.talk ? 1 - w : 0)
  // trembling: fast small jitter of the eyes and mouth
  const shake = expr.shake
  const jitter = (seed) => (noise(t * 9 + seed) - 0.5) * 2
  // eyes opening or closing slowly over the shot (blended over the cut)
  const shut = (shot, local) => {
    const len = lenOf(shot)
    const u = local / len
    if (shot.eyes === 'closed') return 1
    if (shot.eyes === 'open slowly') {
      // heavy lids: half open, a flutter shut, then all the way
      const a = smooth(clamp01((u - 0.12) / 0.3)) * 0.55
      const flutter = Math.exp(-Math.pow((u - 0.47) / 0.04, 2)) * 0.5
      const b = smooth(clamp01((u - 0.5) / 0.32)) * 0.45
      return clamp01(1 - a - b + flutter)
    }
    if (shot.eyes === 'close slowly') return smooth(clamp01((u - 0.2) / 0.6))
    return 0
  }
  const closed = lerp(shut(at.prev, at.index > 0 ? at.local + lenOf(at.prev) : at.local), shut(at.shot, at.local), at.w)
  return {
    expr,
    blink: Math.max(closed, blink(t) * (1 - 0.7 * shake) * (1 - closed)), // scared eyes barely blink
    talk: talkW * talkAmount(t),
    lookX: 0.35 * (noise(t * 0.4 + 17) - 0.5) * (at.shot.action === 'idle' ? 1 : 0.3) + shake * 0.12 * jitter(31),
    lookY: 0.2 * (noise(t * 0.3 + 23) - 0.5) + shake * 0.06 * jitter(47),
    tremble: shake * jitter(59),
    t,
  }
}

// ---------- still camera staging ----------
// Normally the character stays at the origin and the world scrolls under it
// (a treadmill), and the camera follows. In a 'still' shot the world stops
// scrolling and the character really moves, from its placed start, so a fixed
// camera sees it walk or run through the frame.
//   scroll: how far the world has scrolled; char: where the character is drawn
//   prevShift: when the last shot was still, how far its picture shifts at the
//   cut back (its camera is moved by this so the blend matches up)
const lenOf = (s) => Math.max(0.1, Number(s.seconds) || 0)
export const startOf = (s) => ({ x: s.start?.[0] || 0, z: s.start?.[1] || 0 })

export function staging(shots, t) {
  const at = locate(shots, t)
  const S = { x: 0, z: 0 } // character offsets carried over from earlier still shots
  let start = 0
  let prevShift = null
  for (let i = 0; i < at.index; i++) {
    const len = lenOf(shots[i])
    if (shots[i].camera === 'still') {
      const o = startOf(shots[i])
      const a = travelAt(shots, start)
      const b = travelAt(shots, start + len)
      S.x += o.x
      S.z += o.z
      if (i === at.index - 1) prevShift = { x: o.x + b.x - a.x, z: o.z + b.z - a.z }
    }
    start += len
  }
  const tr = travelAt(shots, t)
  if (at.shot.camera !== 'still') return { scroll: { x: tr.x + S.x, z: tr.z + S.z }, char: { x: 0, z: 0 }, prevShift, still: false }
  const o = startOf(at.shot)
  const a = travelAt(shots, at.start)
  return {
    scroll: { x: a.x + S.x, z: a.z + S.z },
    char: { x: o.x * at.w + tr.x - a.x, z: o.z * at.w + tr.z - a.z },
    prevShift,
    still: true,
  }
}

export function evaluate(shots, t) {
  const at = locate(shots, t)
  // the last shot keeps running through the blend (its local time goes past its end)
  const a = poseFor(at.prev.action, t, at.prev.talk, at.index > 0 ? at.local + lenOf(at.prev) : at.local, lenOf(at.prev))
  const b = poseFor(at.shot.action, t, at.shot.talk, at.local, lenOf(at.shot))
  const pose = {}
  for (const k in ZERO) pose[k] = lerp(a[k], b[k], at.w)
  pose.yaw = travelAt(shots, t).heading // the shot's facing, or the way round something in the way
  const lieK = lerp(at.prev.action === 'lie down' ? 1 : 0, at.shot.action === 'lie down' ? 1 : 0, at.w)
  pose.yaw += lieK * (Math.PI / 2) // lying across the picture, not feet first at the camera
  const f = face(at, t)
  const hands = f.expr.hands
  if (hands > 0.001) for (const k in HANDS_ON_FACE) pose[k] = lerp(pose[k], HANDS_ON_FACE[k], hands)
  const c = contact(shots, t, at, pose.yaw)
  const free = 1 - hands // the hands-on-face pose wins
  const off = smooth(Math.abs(c.side)) * free * (1 - c.stopped)
  if (off > 0.001) {
    // push off with the hand on the solid's side: went left = solid on the right
    const onRight = c.side > 0
    for (const k in PUSH_OFF_R) {
      const key = onRight ? k : k.replace('R', 'L')
      const mirror = !onRight && /Y$|Z$/.test(k) ? -1 : 1 // left arm: out and twist the other way
      pose[key] = lerp(pose[key], PUSH_OFF_R[k] * mirror, off)
    }
    pose.armStretch = lerp(pose.armStretch, 1.35, off)
  }
  const stop = smooth(c.stopped) * free
  if (stop > 0.001) {
    for (const k of ['hipLX', 'kneeLX', 'ankleLX', 'hipRX', 'kneeRX', 'ankleRX', 'rootY']) pose[k] *= lerp(1, PUSH_LEGS, stop)
    for (const k in PUSH) pose[k] = lerp(pose[k], PUSH[k], stop)
    pose.armStretch = lerp(pose.armStretch, 1.45, stop)
  }
  // how much the character is walking / running (blended over the cut): the POV sway uses it
  const gaitOf = (shot, local) => {
    if (shot.action === 'run to walk') {
      const k = slowing(local, lenOf(shot))
      return { walk: k, run: 1 - k }
    }
    return { walk: shot.action === 'walk' ? 1 : 0, run: shot.action === 'run' ? 1 : 0 }
  }
  const g0 = gaitOf(at.prev, at.index > 0 ? at.local + lenOf(at.prev) : at.local)
  const g1 = gaitOf(at.shot, at.local)
  const gait = { walk: lerp(g0.walk, g1.walk, at.w) * (1 - stop), run: lerp(g0.run, g1.run, at.w) * (1 - stop) }
  return {
    pose,
    face: f,
    gait,
    lie: lieK, // 0 standing … 1 lying down (the camera looks down at his face)
    camera: {
      from: at.prev.camera || 'full',
      to: at.shot.camera || 'full',
      w: at.w,
      // moves run over each shot: u = 0 at its start … 1 at its end; the last shot is held at its end
      // POV looks through the eyes: no camera effect on it
      moveFrom: at.index > 0 ? moveOf(at.prev) : 'none',
      moveTo: moveOf(at.shot),
      u: clamp01(at.local / Math.max(0.1, Number(at.shot.seconds) || 0)),
      sec: at.local, // seconds into the shot (rotate 360 turns at a fixed speed)
      // still cameras: their placed view (or none yet) and character start
      viewFrom: at.index > 0 && at.prev.camera === 'still' ? { view: at.prev.view, start: startOf(at.prev) } : null,
      viewTo: at.shot.camera === 'still' ? { view: at.shot.view, start: startOf(at.shot) } : null,
      prevSec: at.index > 0 ? Math.max(0.1, Number(at.prev.seconds) || 0) : 0,
      // the camera swung round him by this many degrees (0 = the usual side), so the
      // shot looks down the street instead of at a blank wall
      orbitFrom: at.index > 0 ? orbitDeg(at.prev) : orbitDeg(at.shot),
      orbitTo: orbitDeg(at.shot),
    },
    light: lerp(LIGHTS[at.prev.light] ?? 1, LIGHTS[at.shot.light] ?? 1, at.w), // fades over the shot blend
    // how much of each grade shows: crossfades over the shot blend
    // a shot with no grade set gets the house look, teal orange
    grade: Object.fromEntries(GRADES.slice(1).map((g) => [g, lerp((at.prev.grade || DEFAULT_GRADE) === g ? 1 : 0, (at.shot.grade || DEFAULT_GRADE) === g ? 1 : 0, at.w)])),
    ...(() => {
      const st = staging(shots, t)
      return { travel: st.scroll, stage: st } // the world scrolls by travel; st.char moves the character
    })(),
    index: at.index,
  }
}

// the camera's swing round the character: its own orbit plus the shot's turn
const orbitDeg = (shot) => (Number(shot?.orbit) || 0) + (shot?.camera !== 'still' ? Number(shot?.turn) || 0 : 0)

function lerpAngle(a, b, t) {
  let d = b - a
  while (d > Math.PI) d -= Math.PI * 2
  while (d < -Math.PI) d += Math.PI * 2
  return a + d * t
}

export function applyPose(joints, pose) {
  const j = joints
  // flips spin around a point FLIP_PIVOT above the feet, not around the feet
  const pitch = pose.rootPitch || 0
  const fwd = -FLIP_PIVOT * Math.sin(pitch)
  j.root.position.set(Math.sin(pose.yaw) * fwd, pose.rootY + FLIP_PIVOT * (1 - Math.cos(pitch)), Math.cos(pose.yaw) * fwd)
  j.root.rotation.set(pitch, pose.yaw, 0, 'YXZ')
  j.hips.rotation.set(pose.hipsX, pose.hipsY, pose.hipsZ)
  j.spine.rotation.set(pose.spineX, pose.spineY, pose.spineZ)
  j.neck.rotation.x = pose.neckX
  j.head.rotation.set(pose.headX, pose.headY, pose.headZ, 'YXZ')
  for (const s of ['L', 'R']) {
    j['shoulder' + s].rotation.set(pose['shoulder' + s + 'X'], pose['shoulder' + s + 'Y'] || 0, pose['shoulder' + s + 'Z'], 'ZXY')
    j['elbow' + s].rotation.set(pose['elbow' + s + 'X'], 0, pose['elbow' + s + 'Z'])
    const arm = j['arm' + s]
    if (arm) {
      const k = pose.armStretch ?? 1
      arm.elbow.position.y = arm.elbowY * k
      arm.hand.position.y = arm.handY * k
      if (arm.upperArm) arm.upperArm.scale.y = k
    }
    j['hip' + s].rotation.set(pose['hip' + s + 'X'], 0, pose['hip' + s + 'Z'])
    j['knee' + s].rotation.x = pose['knee' + s + 'X']
    j['ankle' + s].rotation.x = pose['ankle' + s + 'X']
  }
  // the chair stays on the ground while the body drops onto it
  if (j.chair) {
    j.chair.visible = (pose.chair || 0) > 0.5
    j.chair.position.y = -pose.rootY
  }
}

// ---------- the cast ----------
// Each shot is about one character (shot.who, a cast id; none = the first) and
// may have others in it (shot.with: [ids]). The others move with the group: they
// walk or run when the shot's character does (same path), and otherwise stand
// and listen with shot.otherFace (default neutral). So everyone's path is the
// same and the group stays together; each is only drawn a little to the side.
const MOVES = new Set(['walk', 'run', 'slide', 'run to walk'])
export const whoOf = (shot, cast) => (shot?.who && cast.some((c) => c.id === shot.who) ? shot.who : cast[0]?.id)
export function inShot(shot, id, cast) {
  if (!shot || shot.card) return false
  return whoOf(shot, cast) === id || (Array.isArray(shot.with) && shot.with.includes(id))
}
export function shotsFor(shots, id, cast) {
  return shots.map((s) => {
    if (s.card || whoOf(s, cast) === id) return s
    return { ...s, action: MOVES.has(s.action) ? s.action : 'idle', expression: s.otherFace || 'neutral', talk: false }
  })
}

// For explore mode (the stage drives the character from the keyboard): the
// pose of an action at a time, the face (blinks), and one collision-checked step.
export { poseFor, face as faceFor, step as stepAround }
