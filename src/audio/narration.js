// Narrator: the sample script (Tagalog + English) and fetching the spoken lines.
// Both languages use free neural voices from Microsoft Edge speech (no key).
// They are the same natural voices Azure sells, so nothing sounds robotic.

export const LANGS = { tl: 'Tagalog', en: 'English' }

export const VOICES = {
  tl: [
    ['fil-PH-AngeloNeural', 'Angelo (lalaki, Filipino)'],
    ['fil-PH-BlessicaNeural', 'Blessica (babae, Filipino)'],
  ],
  en: [
    // Microsoft's "News, Novel" voices: read like a narrator, deeper and steadier
    ['en-US-ChristopherNeural', 'Christopher (US, male, deep narrator)'],
    ['en-US-GuyNeural', 'Guy (US, male, storyteller)'],
    ['en-US-EricNeural', 'Eric (US, male, calm narrator)'],
    ['en-GB-RyanNeural', 'Ryan (UK, male)'],
    // "Conversation" voices: sound like someone chatting, better for characters
    ['en-US-AndrewMultilingualNeural', 'Andrew (US, male, casual / chatty)'],
    ['en-US-BrianNeural', 'Brian (US, male, casual)'],
    ['en-US-AvaMultilingualNeural', 'Ava (US, female, natural)'],
    ['en-US-EmmaMultilingualNeural', 'Emma (US, female, soft)'],
    ['en-GB-SoniaNeural', 'Sonia (UK, female)'],
    ['chatterbox', 'Chatterbox (deep cinematic narrator, directed by Claude; runs on this PC, slower)'],
  ],
}

// (Both languages start on a steady male narrator voice: Angelo, Christopher.)
export const defaultVoice = (lang) => VOICES[lang][0][0]
export const isVoice = (lang, voice) => VOICES[lang].some(([k]) => k === voice)

// How the line is said. Each mood changes the speed, the pitch and the loudness.
export const MOODS = {
  auto: 'Per line (from the story)',
  story: 'Storytelling (steady narrator)',
  warm: 'Warm and gentle',
  calm: 'Calm and slow',
  happy: 'Happy',
  excited: 'Excited',
  sad: 'Sad',
  scary: 'Scary',
  mysterious: 'Mysterious',
  tense: 'Tense',
  urgent: 'Urgent',
  whisper: 'Whisper',
  angry: 'Angry',
}
// the tones a single line can have (all but "auto")
export const TONES = Object.keys(MOODS).filter((k) => k !== 'auto')

// The emotion of one line, when the narrator setting is "Per line": the tone the
// AI gave it; else a character's line follows their face, and the narrator's
// follows where the story is (calm at the start, urgent at the climax).
const FACE_TONE = { neutral: 'story', happy: 'happy', surprised: 'excited', sad: 'sad', crying: 'sad', fear: 'urgent', grumpy: 'angry' }
const PART_TONE = { setup: 'story', curiosity: 'mysterious', rising: 'tense', climax: 'urgent', cliffhanger: 'mysterious' }
const NARRATOR_FACE = { fear: 'tense', sad: 'sad', crying: 'sad', happy: 'warm' }
export function toneFor(shot, talk, setting = 'auto') {
  if (setting && setting !== 'auto') return setting // one emotion for everything, as chosen
  if (TONES.includes(shot?.tone)) return shot.tone
  if (talk) return FACE_TONE[shot?.expression] || 'story'
  return PART_TONE[shot?.part] || NARRATOR_FACE[shot?.expression] || 'story'
}

// The silence between phrases. Short stops of a comma, longer stops of a period.
export const PAUSES = { short: 'Short', normal: 'Normal', long: 'Long' }

// One line per shot of the default shot list: a short bedtime-story narration
// of Kiko's night walk through the barrio. Written to be said naturally, the
// way a Filipino storyteller would say it (not a word-for-word translation).
export const SAMPLE_SCRIPT = [
  { tl: 'Hatinggabi na sa baryo.', en: 'Midnight in the barrio.' },
  { tl: 'Tulog na ang lahat… maliban kay Kiko.', en: "Everyone's asleep… except Kiko." },
  { tl: 'Teka—may kumaluskos sa damuhan!', en: "Wait—something's moving in the grass!" },
  { tl: 'Alitaptap lang pala. Ikaw talaga, Kiko.', en: 'Just a firefly. Oh, Kiko.' },
  { tl: 'Sige na, uwi na. Bukas ulit!', en: 'Alright, home you go. See you tomorrow!' },
]

export const LINE_DELAY = 0.25 // seconds after the shot starts

const cache = new Map()
let decoder = null

async function fetchOnce(lang, voice, text, speed, mood, pause, pitch = 0, segments = null) {
  const key = JSON.stringify([lang, voice, text, speed.toFixed(2), mood, pause, pitch, segments])
  if (cache.has(key)) return cache.get(key)
  const p = (async () => {
    const res = await fetch('/api/narrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang, voice, text, speed, mood, pause, pitch, segments }),
    })
    if (!res.ok) {
      const info = await res.json().catch(() => ({}))
      throw new Error(info.message || `Narration failed (${res.status}).`)
    }
    decoder ??= new OfflineAudioContext(1, 1, 48000)
    return decoder.decodeAudioData(await res.arrayBuffer())
  })()
  cache.set(key, p)
  p.catch(() => cache.delete(key)) // allow a retry after an error
  return p
}

// A spoken line that fits in `room` seconds: said a little faster only if it
// really does not fit (at most 5 %). A small speed-up makes the voice sound
// rushed, so the shots should be given enough time instead.
// The mood sets the emotion and the pause length sets the silences between phrases.
// pitch: a character's own voice pitch in Hz (0 = as the voice is).
// segments: the narration director's delivery for this line (Chatterbox only), or null.
export async function speakLine(lang, voice, text, room, mood = 'story', pause = 'normal', pitch = 0, segments = null) {
  let buf = await fetchOnce(lang, voice, text, 1, mood, pause, pitch, segments)
  if (buf.duration > room * 1.03 && room > 0.5) {
    const speed = Math.min(1.05, (buf.duration / room) * 1.01)
    buf = await fetchOnce(lang, voice, text, Math.round(speed * 20) / 20, mood, pause, pitch, segments)
  }
  return buf
}

// The narration director's delivery for a shot's narrator line: only for
// Chatterbox in English, and only while the line is still the one it directed.
export function directionFor(shot, lang, voice, line) {
  if (lang !== 'en' || voice !== 'chatterbox' || !shot?.direction) return null
  return shot.direction.text === line ? shot.direction.segments : null
}

export async function narrationStatus() {
  try {
    const r = await fetch('/api/narrate/status')
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}
