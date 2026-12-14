// The shot planner: before a render (and after the AI writes an episode) it
// looks at where the character actually is on the backdrop's map, shot by
// shot, and what the camera would see. A shot that would show a blank wall,
// empty space past the edge of the map, or only sky is changed:
//  - POV and walking/running shots: he faces another way (his path changes too)
//  - other shots: the camera swings round him (orbit) to a side with a view
// The shots are planned in order, because each shot starts where the last
// one ended. Only model backdrops (the cities) can be checked; the others are
// built to look right from every camera.
import { FACINGS } from './chibi/animate.js'

const OK = 0.3 // a view this bad or better is fine
const MOVING = new Set(['walk', 'run', 'slide'])
const ORBITS = [0, 45, -45, 90, -90, 135, -135, 180]
const FACING_NAMES = Object.keys(FACINGS)
const SIDE = { 45: 'a little to the left', '-45': 'a little to the right', 90: 'from his left', '-90': 'from his right', 135: 'from behind-left', '-135': 'from behind-right', 180: 'from behind' }

// How bad shot i looks: the worst of a few moments in it.
function viewOf(stage, shots, i) {
  const starts = []
  let t = 0
  for (const s of shots) {
    starts.push(t)
    t += Math.max(0.1, Number(s.seconds) || 0)
  }
  const len = Math.max(0.1, Number(shots[i].seconds) || 0)
  let worst = { bad: 0 }
  for (const k of [0.2, 0.5, 0.85]) {
    const state = stage.setTime(shots, starts[i] + len * k, { moveCamera: 'force' })
    const v = stage.scenery.viewCheck(stage.camera, state.travel, { pov: shots[i].camera === 'pov' })
    if (v.bad > worst.bad) worst = v
  }
  return worst
}

function why(v) {
  if (v.empty > 0.2) return 'looked past the edge of the map'
  if (v.sky > 0.75) return 'showed only sky'
  if (v.shut > 0.85) return 'looked straight into a wall'
  return 'faced a blank wall'
}

/**
 * Returns { shots, changes: [text], checked: bool }. Never changes text cards
 * or still cameras (those are placed by hand).
 * onProgress(i, n) is called between shots (it is async so the page stays live).
 */
export async function planShots(stage, input, { onProgress } = {}) {
  if (!stage.scenery?.viewCheck) return { shots: input, changes: [], checked: false }
  await stage.backdropReady()
  const shots = input.map((s) => ({ ...s }))
  const changes = []
  for (let i = 0; i < shots.length; i++) {
    onProgress?.(i, shots.length)
    await new Promise((r) => setTimeout(r, 0))
    const s = shots[i]
    if (s.card || s.camera === 'still') continue
    const before = viewOf(stage, shots, i)
    if (before.bad <= OK) continue
    // what can change: the facing for POV and moving shots, the orbit for the rest
    const options = []
    if (s.camera === 'pov' || MOVING.has(s.action)) for (const f of FACING_NAMES) if (f !== s.facing) options.push({ facing: f })
    if (s.camera !== 'pov') for (const o of ORBITS) if (o !== (Number(s.orbit) || 0)) options.push({ orbit: o })
    let best = { change: null, v: before }
    for (const change of options) {
      const trial = shots.slice()
      trial[i] = { ...s, ...change }
      const v = viewOf(stage, trial, i)
      if (v.bad < best.v.bad - 0.05) best = { change, v }
      if (best.v.bad <= 0.05) break
    }
    if (!best.change) {
      changes.push(`Shot ${i + 1} ${why(before)}; no better view was found nearby, so it was left as it is.`)
      continue
    }
    shots[i] = { ...s, ...best.change }
    const what = best.change.facing ? `now faces ${best.change.facing}` : best.change.orbit ? `camera now films him ${SIDE[best.change.orbit]}` : 'camera back to the usual side'
    changes.push(`Shot ${i + 1} ${why(before)}: ${what}.`)
  }
  onProgress?.(shots.length, shots.length)
  return { shots, changes, checked: true }
}
