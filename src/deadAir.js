// No dead air: the narrator keeps the story moving. A shot with a line lasts
// as long as the line needs plus a short beat; a silent shot is a short beat of
// its own (a reaction, a scare), never a long empty wait; and the third silent
// shot in a row is cut short. Used by the AI episode writer (server) and by the
// shot planner (so shot lists written by hand get it too). Pure: no imports.

const WORDS_PER_SEC = { tl: 2.2, en: 2.5 }
const LINE_START = 0.25 // a line starts this long into its shot (LINE_DELAY)
const MOVING = new Set(['walk', 'run', 'run to walk', 'slide'])
// after the line: a beat to let it land (more when he is moving through the place)
const HOLD = { still: 1.5, moving: 2.5, cliffhanger: 3 }
// a silent shot, by story part
const SILENT_MAX = { setup: 3.5, curiosity: 3, rising: 3, climax: 2.5, cliffhanger: 4 }
const SILENT_DEFAULT = 3.5
const RUN_MAX = 2 // the third silent picture shot in a row and after

const words = (t) => String(t || '').trim().split(/\s+/).filter(Boolean).length
const half = (n) => Math.ceil(n * 2) / 2

// seconds a shot's line needs (0: no line)
export function lineNeeds(s) {
  const need = Math.max(0, ...Object.entries(WORDS_PER_SEC).map(([lang, wps]) => words(s.narration?.[lang]) / wps))
  return need ? need + LINE_START + 0.6 : 0
}

// Shortens what is too long. Returns { shots (new list), changed: [index] }.
export function noDeadAir(input) {
  const changed = []
  let silentRun = 0
  const shots = input.map((s, i) => {
    if (s.card) {
      silentRun = 0 // a card is words on screen, not dead air
      return s
    }
    const need = lineNeeds(s)
    const slow = s.action === 'lie down' || s.eyes === 'open slowly' || s.eyes === 'close slowly' ? 1.5 : 0
    let max
    if (need) {
      silentRun = 0
      const hold = s.part === 'cliffhanger' ? HOLD.cliffhanger : MOVING.has(s.action) ? HOLD.moving : HOLD.still
      max = need + hold + slow
    } else {
      silentRun++
      max = (SILENT_MAX[s.part] ?? SILENT_DEFAULT) + slow + (MOVING.has(s.action) ? 1 : 0)
      if (silentRun >= 3) max = Math.min(max, RUN_MAX + slow)
    }
    const seconds = Number(s.seconds) || 0
    // only real dead air: a little over is fine
    if (seconds > max + 0.5) {
      changed.push(i)
      return { ...s, seconds: Math.max(1.5, half(max)) }
    }
    return s
  })
  return { shots, changed }
}
