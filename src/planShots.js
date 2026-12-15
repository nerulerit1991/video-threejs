// The shot planner: before a render (and after the AI writes an episode) it
// looks at where the character actually is on the backdrop's map, shot by
// shot, and what the camera would see. A shot that would show a blank wall,
// empty space past the edge of the map, or only sky is changed:
//  - POV and walking/running shots: he faces another way (his path changes too)
//  - other shots: the camera swings round him (orbit) to a side with a view
// The shots are planned in order, because each shot starts where the last
// one ended. Only model backdrops (the cities) can be checked; the others are
// built to look right from every camera.
import { ACTIONS, CAMERAS, FACINGS, travelAt, wallAhead, edgeAhead } from './chibi/animate.js'
import { EXPRESSIONS } from './chibi/face.js'
import { TONES } from './audio/narration.js'
import { steadyGrades } from './steadyGrade.js'
import { noDeadAir } from './deadAir.js'

const OK = 0.3 // a view this bad or better is fine
const MOVING = new Set(['walk', 'run', 'slide', 'run to walk'])
const EDGE_FAR = 12 // metres: the end of the map closer than this, ahead of him, shows in the picture
const EDGE_FAR_BEHIND = 25 // the same, with the camera behind him looking down the street
const ORBITS = [0, 45, -45, 90, -90, 135, -135, 180]
const FACING_NAMES = Object.keys(FACINGS)
const SIDE = { 45: 'a little to the left', '-45': 'a little to the right', 90: 'from his left', '-90': 'from his right', 135: 'from behind-left', '-135': 'from behind-right', 180: 'from behind' }

// How bad shot i looks: the worst of a few moments in it.
function viewOf(stage, shots, i) {
  const starts = startsOf(shots)
  const len = Math.max(0.1, Number(shots[i].seconds) || 0)
  let worst = { bad: 0 }
  for (const k of [0.2, 0.5, 0.85]) {
    const state = stage.setTime(shots, starts[i] + len * k, { moveCamera: 'force' })
    const v = stage.scenery.viewCheck(stage.camera, state.travel, { pov: shots[i].camera === 'pov' })
    // something between the camera and him (a sign post, a tree, a wall corner)
    if (shots[i].camera !== 'pov' && stage.visibleShare) {
      v.hidden = 1 - stage.visibleShare()
      if (v.hidden > 0.25) v.bad = Math.max(v.bad, 0.4 + v.hidden)
    }
    const s = shots[i]
    const wallOk = s.wall === 'keep' || s.turnAway // the story wants the wall here (the director said so)
    // a walk or run that ends pushing at a wall (stopped short of where it was going)
    if (MOVING.has(s.action) && !wallOk && k === 0.85 && state.gait && state.gait.walk + state.gait.run < 0.5) {
      v.stuck = true
      v.bad = Math.max(v.bad, 0.6)
    }
    // a walk or run heading for the end of the map (the empty edge comes into
    // the picture): the route should take another street
    // (only when the camera looks the way he goes, seeing his back: running at
    // the camera, the end of the map is behind it and never shows)
    if (MOVING.has(s.action) && !wallOk && k === 0.85 && s.camera !== 'pov') {
      const back = stage.faceAway ? stage.faceAway(s.who) > 90 : true
      const far = back ? EDGE_FAR_BEHIND : EDGE_FAR
      const edge = edgeAhead(shots, starts[i] + len * k, far)
      if (edge < far) {
        v.edge = edge
        v.bad = Math.max(v.bad, 0.45 + ((far - edge) / far) * 0.5)
      }
    }
    // standing with his face to a wall or a sign board, an arm's length away
    if (!wallOk && !MOVING.has(s.action) && s.action !== 'lie down' && s.camera !== 'still' && !s.card) {
      v.wall = wallAhead(shots, starts[i] + len * k)
      // what he really sees in front of his face (signs and thin walls too)
      if (stage.faceBlocked && stage.faceBlocked() > 0.55) v.wall = Math.min(v.wall, 1.5)
      if (v.wall < 2.2) v.bad = Math.max(v.bad, 0.5 + (2.2 - v.wall) / 2)
    }
    // a close-up of someone standing must show the face, not an ear or the back of the head
    if (s.camera === 'close' && !MOVING.has(s.action) && s.facing !== 'back' && stage.faceAway) {
      v.away = stage.faceAway(s.who)
      if (v.away > 70) v.bad = Math.max(v.bad, 0.3 + (v.away - 70) / 60)
    }
    // whoever speaks is seen speaking: never a line said with the back to the
    // camera (not even when the script asked for his back: the face tells it)
    const still = !MOVING.has(s.action) && s.camera !== 'pov' && s.camera !== 'still' && !s.card
    if (still && s.talk && stage.faceAway) {
      const away = stage.faceAway(s.who)
      if (away > 100) {
        v.away = Math.max(v.away || 0, away)
        v.backTalk = true
        v.bad = Math.max(v.bad, 0.45 + (away - 100) / 80)
      }
    }
    // standing with his back to us, facing the end of the street or a wall a few
    // steps ahead: the picture is his back and a dead end
    // (also when the script asked for his back: not toward a dead end)
    if (still && !wallOk && s.action !== 'lie down' && stage.faceAway && stage.faceAway(s.who) > 110) {
      const ahead = Math.min(wallAhead(shots, starts[i] + len * k, 5), edgeAhead(shots, starts[i] + len * k, EDGE_FAR))
      if (ahead < EDGE_FAR) {
        v.deadEnd = ahead
        v.bad = Math.max(v.bad, 0.45 + (EDGE_FAR - ahead) / (EDGE_FAR * 2))
      }
    }
    if (v.bad > worst.bad) worst = v
  }
  return worst
}

// The 180° rule: through a scene each character keeps their side of the screen
// (she stays on the left), across text cards too: a card does not start a new
// scene. Measured on screen at the start of each shot against the end of the
// last picture shot of the scene; a shot that swaps them is mirrored. POV shots
// are skipped (they look out of his eyes), but the sides carry on past them.
function pairsAgree(a, b) {
  const shared = a.filter((id) => b.includes(id))
  for (let x = 0; x < shared.length; x++)
    for (let y = x + 1; y < shared.length; y++) if (b.indexOf(shared[x]) > b.indexOf(shared[y])) return false
  return true
}
// Everyone a shot is about must be seen: a character in the frame but behind a
// barrier, a tree or someone else gets the camera swung a little (a small swing
// keeps everyone on their side of the screen, so keepSides still holds).
function seeEveryone(stage, shots, changes) {
  const starts = []
  let t = 0
  for (const s of shots) {
    starts.push(t)
    t += Number(s.seconds) || 0
  }
  const fixed = []
  const blocked = []
  shots.forEach((s, i) => {
    if (s.card || s.camera === 'still' || !(s.with || []).length) return
    const at = starts[i] + (Number(s.seconds) || 0) * 0.6
    const look = (shot) => {
      shots[i] = shot
      stage.setTime(shots, at, { moveCamera: 'force' })
      const facts = stage.castFacts(shot.who)
      return { hidden: facts.filter((f) => f.onScreen && f.hidden >= 0.6).length, order: stage.screenOrder().join('<') }
    }
    const first = look(s)
    if (!first.hidden) return
    for (const swing of [30, -30, 60, -60]) {
      const tryShot = { ...s, orbit: norm((Number(s.orbit) || 0) + swing) }
      const now = look(tryShot)
      if (!now.hidden && now.order === first.order) {
        fixed.push(i + 1)
        return
      }
    }
    shots[i] = s
    blocked.push(i + 1)
  })
  if (fixed.length) changes.push(`Someone was hidden behind something in shot${fixed.length > 1 ? 's' : ''} ${fixed.join(', ')}: the camera swings a little so everyone is seen.`)
  if (blocked.length) changes.push(`Shot${blocked.length > 1 ? 's' : ''} ${blocked.join(', ')}: someone stays behind something in front; no nearby angle shows them (left as it is).`)
}

function keepSides(stage, shots, changes) {
  if ((stage.cast?.length || 0) < 2 || !stage.screenOrder) return
  const starts = startsOf(shots)
  const orderAt = (t) => {
    stage.setTime(shots, t, { moveCamera: 'force' })
    return stage.screenOrder()
  }
  let last = null
  let lastScene = null
  const fixed = []
  for (let i = 0; i < shots.length; i++) {
    const s = shots[i]
    if (s.card) continue // a card does not break the scene
    const scene = s.scene || placeKey(s) || ''
    if (s.jump || (lastScene !== null && scene !== lastScene)) last = null // a new scene sets its own sides
    lastScene = scene
    if (s.camera === 'pov') continue
    const len = Math.max(0.1, Number(s.seconds) || 0)
    const t0 = starts[i] + Math.min(0.6, len * 0.3) // after the blend in
    let now = orderAt(t0)
    if (last && now.length > 1 && !pairsAgree(last, now)) {
      // the other way round; or, walking one behind the other (the one ahead is
      // on the side they walk to), film them from the other side of the street
      const back = norm((Number(s.orbit) || 0) + 180)
      const tries = [{ mirror: !s.mirror }, { orbit: back }, { orbit: back, mirror: !s.mirror }]
      let ok = false
      for (const change of tries) {
        shots[i] = { ...s, ...change }
        if (pairsAgree(last, orderAt(t0))) {
          ok = true
          break
        }
      }
      if (ok) fixed.push(i + 1)
      else shots[i] = s // nothing keeps the sides: leave it as written
    }
    const end = orderAt(starts[i] + len * 0.9)
    if (end.length > 1) last = end
  }
  if (fixed.length) changes.push(`Characters keep their side of the screen through the scene: ${fixed.length === 1 ? 'shot' : 'shots'} ${fixed.join(', ')} ${fixed.length === 1 ? 'was' : 'were'} turned round so nobody swaps sides.`)
}

function why(v) {
  if (v.stuck) return 'ran into a wall'
  if (v.wall < 2.2) return 'stood facing a wall or sign board'
  if (v.backTalk) return 'said a line with his back to the camera'
  if (v.edge < EDGE_FAR_BEHIND) return 'headed for the end of the map'
  if (v.deadEnd < EDGE_FAR) return 'showed his back, facing a dead end or the end of the map'
  if (v.away > 70) return 'showed his ear or the back of his head instead of his face'
  if (v.hidden > 0.25) return `had something in front of him (${Math.round(v.hidden * 100)} % hidden)`
  if (v.empty > 0 || v.horizon > 0) return 'could see the edge of the map'
  if (v.sky > 0.75) return 'showed only sky'
  if (v.shut > 0.85) return 'looked straight into a wall'
  return 'faced a blank wall'
}

const placeKey = (s) => String(s?.place || '').trim().toLowerCase()
const norm = (deg) => {
  let d = ((deg % 360) + 360) % 360
  if (d > 180) d -= 360
  return d
}
function startsOf(shots) {
  const starts = []
  let t = 0
  for (const s of shots) {
    starts.push(t)
    t += Math.max(0.1, Number(s.seconds) || 0)
  }
  return starts
}
// where the group is over shot i (travel coordinates): a few points along it
function pathOf(shots, i, n = 5) {
  const starts = startsOf(shots)
  const len = Math.max(0.1, Number(shots[i].seconds) || 0)
  const pts = []
  for (let k = 0; k <= n; k++) {
    const p = travelAt(shots, starts[i] + (len * k) / n + (k === 0 ? 0.02 : 0))
    pts.push({ x: p.x, z: p.z })
  }
  return pts
}

/**
 * Returns { shots, changes: [text], checked: bool }. Never changes text cards
 * or still cameras (those are placed by hand).
 * onProgress(i, n) is called between shots (it is async so the page stays live).
 *
 * Besides fixing views it uses the whole map:
 *  - places: each named place of the story (shot.place) gets its own spot on
 *    the map, spread far apart; when the story moves there the shot jumps
 *    there (a hard cut). The first place is the backdrop's start.
 *  - routes: each walk or run is turned (shot.turn: the whole shot, character
 *    and camera, swung round) to head down the street that leads furthest into
 *    ground not yet seen, so the story does not keep circling one corner.
 */
export async function planShots(stage, input, { onProgress, review, nameOf = (id) => id } = {}) {
  if (!review || !stage.scenery?.viewCheck) return planOnce(stage, input, { onProgress })
  // already watched by the director and unchanged since: just plan it
  const clean = input.map(({ directed, ...s }) => s)
  if (input[0]?.directed && input[0].directed === signOf(clean)) return planOnce(stage, input, { onProgress })

  // 1st pass: plan, and collect what the director must judge (walls)
  const findings = []
  const first = await planOnce(stage, clean, { onProgress: (i, n) => onProgress?.(i / 2, n), findings })
  // 2. the director watches every shot as it will look, and compares it with the script
  let answer
  try {
    answer = await review(
      findings.map((f) => ({ ...f, shot: f.i + 1 })),
      storyOf(stage, first.shots, nameOf),
    )
  } catch {
    // no director: the planner decides itself, as before
    return planOnce(stage, clean, { onProgress: (i, n) => onProgress?.(0.5 + i / 2 / Math.max(1, n), 1) })
  }
  const decisions = Array.isArray(answer) ? answer : answer?.decisions || []
  const fixes = Array.isArray(answer?.fixes) ? answer.fixes : []
  const scenes = Array.isArray(answer?.scenes) ? answer.scenes : []

  // 3. the director's choices go on the shots
  const marked = clean.map((s) => ({ ...s }))
  const notes = []
  const idOf = new Map(stage.cast.map((m) => [String(nameOf(m.id)).toLowerCase(), m.id]))
  for (const f of fixes) {
    const i = Number(f.shot) - 1
    if (!marked[i] || marked[i].card || !f.set || typeof f.set !== 'object') continue
    const done = []
    for (const [key, value] of Object.entries(f.set)) {
      const v = allowedFix(key, value, marked[i], idOf)
      if (v === undefined) continue
      marked[i][key] = v
      done.push(`${key} ${Array.isArray(v) ? v.map(nameOf).join(', ') || 'nobody' : v}`)
    }
    if (done.length) notes.push({ i, text: `${done.join(', ')}${f.why ? ` (${String(f.why).slice(0, 140)})` : ''}` })
  }
  for (const d of decisions) {
    const i = Number(d.shot) - 1
    if (!marked[i] || !CHOICES.has(d.choice)) continue
    marked[i].wall = d.choice
    notes.push({ i, text: `${findings.find((f) => f.i === i)?.kind || 'at a wall'}: ${CHOICE_TEXT[d.choice]}${d.why ? ` (${String(d.why).slice(0, 120)})` : ''}` })
  }
  // numbered as the shots will be, after the turn-away beats are added
  const added = (i) => marked.slice(0, i + 1).filter((s, k) => s.wall === 'turn away first' && !marked[k - 1]?.turnAway).length
  // "turn away first": a short beat of turning away before he talks
  for (let i = marked.length - 1; i >= 0; i--) {
    const s = marked[i]
    if (s.wall !== 'turn away first' || marked[i - 1]?.turnAway) continue
    const { talk, narration, eyes, wall, card, kind, text, cut, blend, ...rest } = s
    marked.splice(i, 0, { ...rest, action: 'idle', talk: false, narration: { tl: '', en: '' }, seconds: 1.5, camera: s.camera === 'pov' ? 'full' : s.camera, move: 'none', turnAway: true })
  }

  // 4. plan again with the director's changes, and remember it was watched
  const second = await planOnce(stage, marked, { onProgress: (i, n) => onProgress?.(0.5 + i / 2 / Math.max(1, n), 1) })
  const shots = second.shots.map((s) => ({ ...s }))
  shots[0] = { ...shots[0], directed: signOf(shots) }
  const watched = scenes
    .filter((sc) => sc && sc.scene)
    .map((sc) => `Director, scene "${String(sc.scene).slice(0, 60)}": ${sc.matches === false || sc.tellsStory === false ? 'changed' : 'OK'}. ${String(sc.feel || '').slice(0, 300)}`)
  const fixed = notes.sort((a, b) => a.i - b.i).map(({ i, text }) => `Director, shot ${i + 1 + added(i)}: ${text}.`)
  return { ...second, shots, changes: [...watched, ...fixed, ...second.changes.filter((c) => !/ran into a wall|facing a wall/.test(c) || !decisions.length)] }
}

// What the director may change on a shot, and to what. Anything else is ignored.
function allowedFix(key, value, shot, idOf) {
  switch (key) {
    case 'apart':
      return (shot.with || []).length && [true, false, 'far'].includes(value) ? value : undefined
    case 'camera':
      return CAMERAS.includes(value) ? value : undefined
    case 'facing':
      return FACING_NAMES.includes(value) ? value : undefined
    case 'action':
      return ACTIONS.includes(value) ? value : undefined
    case 'expression':
    case 'otherFace':
      return value in EXPRESSIONS ? value : undefined
    case 'tone':
      return TONES.includes(value) ? value : undefined
    case 'talk':
      return typeof value === 'boolean' && (!value || shot.narration?.en || shot.narration?.tl) ? value : undefined
    case 'seconds': {
      const n = Number(value)
      return Number.isFinite(n) ? Math.min(12, Math.max(1.5, Math.round(n * 2) / 2)) : undefined
    }
    case 'with': {
      if (!Array.isArray(value)) return undefined
      const ids = value.map((n) => idOf.get(String(n).toLowerCase())).filter((id) => id && id !== shot.who)
      return [...new Set(ids)]
    }
    case 'wall':
      return CHOICES.has(value) ? value : undefined
    default:
      return undefined
  }
}

// a short fingerprint of a shot list (did anything change since the director watched it?)
function signOf(shots) {
  const text = JSON.stringify(shots.map(({ directed, ...s }) => s))
  let h = 5381
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) | 0
  return (h >>> 0).toString(36) + text.length.toString(36)
}

// The episode as the director watches it: the script of every shot, and what is
// really on screen (measured on the map, a little past the middle of the shot):
// where everyone is, how big, how far apart, who looks at whom, walls.
function storyOf(stage, shots, nameOf) {
  const starts = []
  let t = 0
  for (const s of shots) {
    starts.push(t)
    t += Number(s.seconds) || 0
  }
  return shots.map((s, i) => {
    if (s.card) return { shot: i + 1, card: s.kind || 'card', text: s.text?.en || s.text?.tl || '' }
    const who = s.who || stage.cast[0]?.id
    stage.setTime(shots, starts[i] + (Number(s.seconds) || 0) * 0.6, { moveCamera: 'force' })
    const facts = stage.castFacts(who)
    const wall = stage.faceBlocked() > 0.55
    const seen = facts
      .map((f) => {
        const name = nameOf(f.id)
        if (f.pov) return `we see through ${name}'s eyes`
        let text = f.onScreen ? `${name}: ${f.place}, ${Math.round(f.size * 100)}% of the picture's height` : `${name}: not in the picture`
        if (f.onScreen && f.hidden >= 0.6) text += ' but HIDDEN behind something in front'
        else if (f.onScreen && f.hidden > 0) text += ' (partly behind something)'
        if (f.metres !== undefined) {
          text += `, ${f.metres} m from ${nameOf(who)}`
          if (f.seenByWho) text += `, ${nameOf(who)} looks at them`
          if (f.looksAtWho) text += `, looks at ${nameOf(who)}`
        }
        return text
      })
      .join('; ')
    return {
      shot: i + 1,
      scene: s.scene,
      ...(s.plan ? { plan: s.plan } : {}),
      beat: s.beat,
      part: s.part,
      who: nameOf(who),
      with: (s.with || []).map(nameOf).join(', '),
      apart: s.apart === 'far' ? 'far' : s.apart ? 'apart' : 'together',
      action: s.action,
      facing: s.facing,
      expression: s.expression,
      camera: s.camera,
      talk: !!s.talk,
      line: s.narration?.en || s.narration?.tl || '',
      seconds: s.seconds,
      onScreen: seen + (wall ? `; ${nameOf(who)}'s face is an arm's length from a wall` : ''),
    }
  })
}
const CHOICES = new Set(['keep', 'other way', 'stop short', 'face open', 'turn away first'])
const CHOICE_TEXT = {
  keep: 'kept, the story needs the wall there',
  'other way': 'he goes another way, down the open street',
  'stop short': 'he stops before he reaches the wall',
  'face open': 'he faces the open street instead',
  'turn away first': 'he turns away from the wall first, then talks',
}

async function planOnce(stage, input, { onProgress, findings = null } = {}) {
  // turn and jump are the planner's own: start from the shots as written
  const changes = []
  // one colour grade for the whole video (a real flashback run may differ)
  const steady = steadyGrades(input)
  if (steady.changed) {
    changes.push(`Colour grade kept the same (${steady.main}) across the video: ${steady.changed} ${steady.changed === 1 ? 'shot' : 'shots'} changed back.`)
    input = steady.shots
  }
  // no dead air: long silences (a shot far longer than its line, or a long
  // silent shot) are cut short, so the story keeps moving
  const quick = noDeadAir(input)
  if (quick.changed.length) {
    input = quick.shots
    const n = quick.changed.map((i) => i + 1)
    changes.push(`No dead air: shot${n.length > 1 ? 's' : ''} ${n.join(', ')} ${n.length > 1 ? 'were' : 'was'} silent for too long (no line, or long after the line ended); shortened so the story keeps moving.`)
  }
  const shots = input.map(({ turn, jump, mirror, ...s }) => s)
  if (!stage.scenery?.viewCheck) {
    // no map to check (a painted backdrop): only the sides of the screen
    const plain = input.map(({ mirror, ...s }) => s)
    keepSides(stage, plain, changes)
    return { shots: plain, changes, checked: true }
  }
  await stage.backdropReady()

  // 1. places
  const order = []
  for (const s of shots) if (!s.card && placeKey(s) && !order.includes(placeKey(s))) order.push(placeKey(s))
  if (order.length > 1 && stage.scenery.places) {
    const spots = stage.scenery.places(order.length)
    let cur = null
    shots.forEach((s, i) => {
      if (s.card) return
      const p = placeKey(s) || cur
      const spot = spots[order.indexOf(p)]
      if (cur && p !== cur && spot) {
        s.jump = [Math.round(spot.x * 10) / 10, Math.round(spot.z * 10) / 10]
        changes.push(`Shot ${i + 1}: the story moves to "${s.place}", ${Math.round(Math.hypot(spot.x, spot.z))} m across the map from the first place.`)
      }
      cur = p
    })
  }

  // 2. routes and views, in order (each shot starts where the last one ended)
  let carry = 0
  const trail = []
  let turned = 0
  for (let i = 0; i < shots.length; i++) {
    onProgress?.(i, shots.length)
    await new Promise((r) => setTimeout(r, 0))
    const s = shots[i]
    if (s.card || s.camera === 'still') continue
    if (s.jump) {
      carry = 0 // a new place: look for its own best way
      trail.length = 0
    }
    if (carry) s.turn = carry
    if (MOVING.has(s.action)) {
      const tried = new Set()
      let best = null
      for (const d of [0, 45, -45, 90, -90, 135, -135, 180]) {
        const cand = norm(carry + d)
        if (tried.has(cand)) continue
        tried.add(cand)
        const trial = shots.slice()
        trial[i] = { ...s, turn: cand }
        const pts = pathOf(trial, i)
        const a = pts[0]
        const b = pts[pts.length - 1]
        const net = Math.hypot(b.x - a.x, b.z - a.z)
        let fresh = 40
        for (const p of trail) fresh = Math.min(fresh, Math.hypot(b.x - p.x, b.z - p.z))
        const v = viewOf(stage, trial, i)
        const score = net + 0.6 * Math.min(fresh, net + 5) - (v.bad > OK ? 40 + v.bad * 20 : v.bad * 5) - (d ? 2 + Math.abs(d) / 90 : 0) - (v.stuck && s.wall === 'other way' ? 200 : 0)
        if (!best || score > best.score) best = { cand, score, net }
      }
      if (best.cand !== carry) turned++
      carry = best.cand
      if (carry) s.turn = carry
      else delete s.turn
      // the best way still runs at the end of the map, and we see his back: film
      // him coming toward the camera instead (the end of the map is behind it)
      const ahead = viewOf(stage, shots, i)
      if (ahead.edge != null && s.facing !== 'front' && s.facing !== 'three' && s.camera !== 'pov') {
        let pick = null
        for (const facing of ['three', 'front']) {
          const trial = shots.slice()
          trial[i] = { ...s, facing }
          const v = viewOf(stage, trial, i)
          if (v.edge == null && v.bad < ahead.bad && (!pick || v.bad < pick.v.bad)) pick = { facing, v }
        }
        if (pick) {
          changes.push(`Shot ${i + 1} ${s.action === 'run' ? 'ran' : 'walked'} toward the end of the map with the camera behind him: now he comes toward the camera, so the end of the map stays out of the picture.`)
          s.facing = pick.facing
        }
      }
      // still ending at a wall: the director decides (1st pass), or he stops short of it
      if (s.wall !== 'keep' && viewOf(stage, shots, i).stuck) {
        if (findings && !s.wall) findings.push({ i, kind: `${s.action === 'run' ? 'runs' : 'walks'} into a wall and stops pushing at it` })
        else if (s.wall === 'stop short' || s.wall === 'other way') {
          const was = s.seconds
          while (s.seconds > 1.5 && viewOf(stage, shots, i).stuck) s.seconds = Math.max(1.5, s.seconds - 0.5)
          if (s.seconds !== was) changes.push(`Shot ${i + 1}: shortened to ${s.seconds} s so he stops before the wall.`)
        }
      }
    }
    trail.push(...pathOf(shots, i, 3))

    // a turn-away beat starts at the wall on purpose (he turns from it)
    if (s.turnAway) continue
    // a still bad view (a standing shot facing a wall): swing the camera round
    const before = viewOf(stage, shots, i)
    if (before.bad <= OK) continue
    // facing a wall: is it natural, does it tell the story? The director decides (1st pass)
    if (findings && before.wall < 2.2 && !s.wall) {
      findings.push({ i, kind: s.talk ? 'talks while facing a wall or sign, an arm\'s length away' : 'stands facing a wall or sign, an arm\'s length away' })
      continue
    }
    const options = []
    // a line said with his back to us (the script turned him away): turn him to face us first
    if (before.backTalk && s.facing === 'back') options.push({ facing: 'three' }, { facing: 'front' })
    if (s.camera === 'pov' && !MOVING.has(s.action)) for (const f of FACING_NAMES) if (f !== s.facing) options.push({ facing: f })
    // standing at a wall: turn him (and the camera with him) to face the open street
    if (before.wall < 2.2) for (const d of [180, 90, -90, 135, -135, 45, -45]) options.push({ turn: norm((Number(s.turn) || 0) + d) })
    else if (s.camera !== 'pov') for (const o of ORBITS) if (o !== (Number(s.orbit) || 0)) options.push({ orbit: o })
    let fix = { change: null, v: before }
    for (const change of options) {
      const trial = shots.slice()
      trial[i] = { ...s, ...change }
      const v = viewOf(stage, trial, i)
      if (v.bad < fix.v.bad - 0.05) fix = { change, v }
      if (fix.v.bad <= 0.05) break
    }
    if (!fix.change) {
      changes.push(`Shot ${i + 1} ${why(before)}; no better view was found nearby, so it was left as it is.`)
      continue
    }
    shots[i] = { ...s, ...fix.change }
    const what = fix.change.turn != null ? 'he now turns to face the open street' : fix.change.facing ? `now faces ${fix.change.facing}` : fix.change.orbit ? `camera now films him ${SIDE[fix.change.orbit]}` : 'camera back to the usual side'
    changes.push(`Shot ${i + 1} ${why(before)}: ${what}.`)
  }
  if (turned) changes.push(`Walks and runs follow the open streets: ${turned} ${turned === 1 ? 'shot heads' : 'shots head'} down a new street instead of circling one spot.`)
  // a turn-away beat: he turns from the wall to where the next shot faces, while
  // the camera holds where it was (its orbit undoes the turn), so we see him turn
  for (let k = 0; k < shots.length - 1; k++) {
    const s = shots[k]
    const next = shots[k + 1]
    if (!s.turnAway || next.card) continue
    const from = Number(s.turn) || 0
    const to = Number(next.turn) || 0
    shots[k] = { ...s, turn: to, orbit: norm((Number(next.orbit) || 0) + from - to) }
  }
  onProgress?.(shots.length, shots.length)
  keepSides(stage, shots, changes)
  seeEveryone(stage, shots, changes)
  return { shots, changes, checked: true }
}
