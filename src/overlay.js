// What is drawn over the 3D picture: text cards (a shot of just words on
// black, e.g. "Ano ang narinig niya?") and subtitles of the narrator line.
// One function draws both, for the preview (an overlay canvas) and for the
// render (composited into every video frame), so the MP4 matches the preview.
import { locate } from './chibi/animate.js'
import { LINE_DELAY } from './audio/narration.js'

export const DEFAULT_NAME = 'Kiko'

// The line as it is spoken and subtitled. When the character himself speaks
// (talk), the narrator says who said it, the way a storyteller would, without
// repeating it every time:
//  - his first line, or the first after a while (a text card, or 3+ shots
//    since he last spoke): by name, "Where am I? Kiko asked."
//  - a line soon after narration: "he said" / "she said" (Tagalog "sabi niya")
//  - a line straight after another of his lines: no tag (it is clearly him)
// A question is "asked" ("tanong"), anything else "said" ("sabi").
const GAP = 3 // shots without him speaking before his name is said again

function hasText(shot, lang) {
  return !shot?.card && String(shot?.narration?.[lang] || '').trim() !== ''
}

/** The tag for shot i, '' for none. gender: 'male' | 'female'. */
export function saidTag(shots, i, lang, { name = DEFAULT_NAME, gender = 'male' } = {}) {
  const shot = shots[i]
  if (!shot?.talk || !hasText(shot, lang)) return ''
  // his last line before this one, and whether a card came in between
  let prev = -1
  let card = false
  for (let j = i - 1; j >= 0; j--) {
    if (shots[j].card) card = true
    if (shots[j].talk && hasText(shots[j], lang)) {
      prev = j
      break
    }
  }
  if (prev === i - 1) return '' // he is still talking
  const who = String(name || DEFAULT_NAME).trim() || DEFAULT_NAME
  const byName = prev < 0 || card || i - prev > GAP
  const asked = /\?["'”’]*$/.test(String(shot.narration[lang]).trim())
  if (lang === 'tl') return `${asked ? 'tanong' : 'sabi'} ${byName ? `ni ${who}` : 'niya'}`
  return `${byName ? who : gender === 'female' ? 'she' : 'he'} ${asked ? 'asked' : 'said'}`
}

export function spokenLine(shots, i, lang, opts = {}) {
  const shot = shots[i]
  if (shot?.card) return '' // a text card is read, not heard
  const text = String(shot?.narration?.[lang] || '').trim()
  if (!text || !shot.talk) return text
  const tag = saidTag(shots, i, lang, opts)
  if (!tag) return text
  // already written into the line by hand: leave it
  const tail = text.toLowerCase().replace(/[.!?…]+$/, '')
  if (/\b(said|asked|sabi|tanong)\b[^.!?]{0,20}$/.test(tail)) return text
  const join = /[.!?…"'”]$/.test(text) ? ' ' : ', '
  return `${text}${join}${tag}.`
}

// Card text in the chosen language (falls back to the other one).
export const cardText = (shot, lang) => String(shot?.text?.[lang] || shot?.text?.tl || shot?.text?.en || '').trim()

function wrap(g, text, maxWidth) {
  const lines = []
  for (const para of text.split('\n')) {
    let line = ''
    for (const word of para.split(/\s+/)) {
      const next = line ? line + ' ' + word : word
      if (line && g.measureText(next).width > maxWidth) {
        lines.push(line)
        line = word
      } else line = next
    }
    if (line) lines.push(line)
  }
  return lines
}

const FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif'

/**
 * lift: pixels to raise the subtitles by (the preview's player bar; 0 in the video).
 * captions: [{ t0, t1, text }] from the narrator audio; null = follow the shots.
 * Draws the overlay for time t onto a 2D context of size w x h.
 * Returns true when the frame is a text card (fully covers the picture).
 */
export function drawOverlay(g, w, h, shots, t, { lang = 'tl', subtitles = true, name = DEFAULT_NAME, gender = 'male', captions = null, lift = 0 } = {}) {
  if (!shots?.length) return false
  const at = locate(shots, t)
  const shot = at.shot
  const short = Math.min(w, h)
  if (shot.card) {
    // black card, the words fading in, then out just before the next shot
    const len = Math.max(0.1, Number(shot.seconds) || 0)
    const a = Math.min(1, at.local / 0.5, Math.max(0, (len - at.local) / 0.35))
    g.fillStyle = '#000'
    g.fillRect(0, 0, w, h)
    const text = cardText(shot, lang)
    if (!text) return true
    const size = Math.round(short * 0.075)
    g.font = `600 ${size}px ${FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillStyle = `rgba(255,255,255,${a})`
    const lines = wrap(g, text, w * 0.8)
    const lh = size * 1.3
    lines.forEach((l, i) => g.fillText(l, w / 2, h / 2 + (i - (lines.length - 1) / 2) * lh))
    return true
  }
  if (!subtitles) return false
  let line
  let a
  if (captions) {
    // timed to the narrator's voice (see captionsFor)
    const c = captions.find((k) => t >= k.t0 && t < k.t1 + 0.12)
    if (!c) return false
    line = c.text
    a = Math.min(1, (t - c.t0) / 0.12 + 0.35)
  } else {
    // no voice (narrator off, or still loading): the shot's line for the whole shot
    line = spokenLine(shots, at.index, lang, { name, gender })
    if (!line || at.local < LINE_DELAY) return false
    a = Math.min(1, (at.local - LINE_DELAY) / 0.2)
  }
  const size = Math.round(short * 0.042)
  g.font = `600 ${size}px ${FONT}`
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  const lines = wrap(g, line, w * 0.82)
  const lh = size * 1.32
  const bottom = h - short * 0.07 - lift // lift: room for the preview's player bar
  const top = bottom - lines.length * lh
  const boxW = Math.max(...lines.map((l) => g.measureText(l).width)) + size * 1.2
  g.fillStyle = `rgba(0,0,0,${0.55 * a})`
  const r = size * 0.35
  const bx = (w - boxW) / 2
  const by = top - size * 0.25
  const bh = lines.length * lh + size * 0.5
  g.beginPath()
  g.roundRect(bx, by, boxW, bh, r)
  g.fill()
  g.fillStyle = `rgba(255,255,255,${a})`
  lines.forEach((l, i) => g.fillText(l, w / 2, top + lh * (i + 0.5)))
  return false
}

// ---------- subtitles timed to the voice ----------
// A shot's line is often longer than its shot (it spills into the next one),
// so subtitles follow the narrator audio itself, not the shots: each line is
// shown from when the voice starts to when it ends, in short pieces (one
// phrase or so) switched at the voice's own pauses.
const MAX_CHUNK = 58 // characters on screen at once (about two short lines)

function chunksOf(text) {
  // phrases end at punctuation; join short ones, never past MAX_CHUNK
  const phrases = text.match(/[^.!?…,;:—]+[.!?…,;:—]*\s*/g) || [text]
  const out = []
  for (const p of phrases.map((x) => x.trim()).filter(Boolean)) {
    const last = out[out.length - 1]
    if (last && (last + ' ' + p).length <= MAX_CHUNK && !/[.!?…]$/.test(last)) out[out.length - 1] = last + ' ' + p
    else if (p.length > MAX_CHUNK) {
      // a long phrase: split at words
      let cur = ''
      for (const w of p.split(/\s+/)) {
        if (cur && (cur + ' ' + w).length > MAX_CHUNK) {
          out.push(cur)
          cur = w
        } else cur = cur ? cur + ' ' + w : w
      }
      if (cur) out.push(cur)
    } else out.push(p)
  }
  return out
}

// Speech and silence in a voice buffer: where it starts and ends, and the
// middle of every pause of at least 0.12 s.
function voiceShape(buffer) {
  const data = buffer.getChannelData(0)
  const rate = buffer.sampleRate
  const win = Math.round(rate * 0.02)
  const loud = []
  let peak = 0
  for (let i = 0; i < data.length; i += win) {
    let sum = 0
    const end = Math.min(data.length, i + win)
    for (let k = i; k < end; k++) sum += data[k] * data[k]
    const rms = Math.sqrt(sum / Math.max(1, end - i))
    loud.push(rms)
    peak = Math.max(peak, rms)
  }
  const on = loud.map((v) => v > peak * 0.06)
  const first = on.indexOf(true)
  const last = on.lastIndexOf(true)
  const gaps = []
  let run = -1
  for (let i = Math.max(0, first); i <= last; i++) {
    if (!on[i] && run < 0) run = i
    if (on[i] && run >= 0) {
      if ((i - run) * 0.02 >= 0.12) gaps.push(((run + i) / 2) * 0.02)
      run = -1
    }
  }
  return { start: Math.max(0, first) * 0.02, end: (last + 1) * 0.02, gaps }
}

/** Caption pieces { t0, t1, text } for one spoken line starting at time t. */
export function captionsFor(text, t, buffer) {
  const chunks = chunksOf(text)
  const shape = voiceShape(buffer)
  const span = Math.max(0.1, shape.end - shape.start)
  const total = chunks.reduce((n, c) => n + c.length, 0) || 1
  const out = []
  let done = 0
  let from = shape.start
  chunks.forEach((c, i) => {
    done += c.length
    let to = shape.start + span * (done / total)
    if (i < chunks.length - 1 && shape.gaps.length) {
      // switch at the nearest pause in the voice, if one is close
      const near = shape.gaps.reduce((a, g) => (Math.abs(g - to) < Math.abs(a - to) ? g : a))
      if (Math.abs(near - to) < 0.5 && near > from + 0.3) to = near
    } else if (i === chunks.length - 1) to = shape.end
    out.push({ t0: t + from, t1: t + to, text: c })
    from = to
  })
  return out
}
