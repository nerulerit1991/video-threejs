// Narrator: the sample script (Tagalog + English) and fetching the spoken lines.
// Both languages use free neural voices from Microsoft Edge speech (no key).
// They are the same natural voices Azure sells, so nothing sounds robotic.

export const LANGS = { tl: 'Tagalog', en: 'English' }

export const VOICES = {
  tl: [
    ['fil-PH-BlessicaNeural', 'Blessica (babae, Filipino)'],
    ['fil-PH-AngeloNeural', 'Angelo (lalaki, Filipino)'],
  ],
  en: [
    ['en-US-AvaMultilingualNeural', 'Ava (US, female, natural)'],
    ['en-US-AndrewMultilingualNeural', 'Andrew (US, male, natural)'],
    ['en-US-EmmaMultilingualNeural', 'Emma (US, female, soft)'],
    ['en-US-BrianNeural', 'Brian (US, male)'],
    ['en-GB-RyanNeural', 'Ryan (UK, male)'],
    ['en-GB-SoniaNeural', 'Sonia (UK, female)'],
  ],
}

export const defaultVoice = (lang) => VOICES[lang][0][0]
export const isVoice = (lang, voice) => VOICES[lang].some(([k]) => k === voice)

// How the line is said. Each mood changes the speed, the pitch and the loudness.
export const MOODS = {
  story: 'Storytelling (natural)',
  warm: 'Warm and gentle',
  calm: 'Calm and slow',
  happy: 'Happy',
  excited: 'Excited',
  sad: 'Sad',
  scary: 'Scary',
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

async function fetchOnce(lang, voice, text, speed, mood, pause) {
  const key = JSON.stringify([lang, voice, text, speed.toFixed(2), mood, pause])
  if (cache.has(key)) return cache.get(key)
  const p = (async () => {
    const res = await fetch('/api/narrate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ lang, voice, text, speed, mood, pause }),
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

// A spoken line that fits in `room` seconds: said a little faster if needed (at most 25 %).
// The mood sets the emotion and the pause length sets the silences between phrases.
export async function speakLine(lang, voice, text, room, mood = 'story', pause = 'normal') {
  let buf = await fetchOnce(lang, voice, text, 1, mood, pause)
  if (buf.duration > room && room > 0.5) {
    const speed = Math.min(1.25, (buf.duration / room) * 1.04)
    buf = await fetchOnce(lang, voice, text, Math.round(speed * 20) / 20, mood, pause)
  }
  return buf
}

export async function narrationStatus() {
  try {
    const r = await fetch('/api/narrate/status')
    return r.ok ? await r.json() : null
  } catch {
    return null
  }
}
