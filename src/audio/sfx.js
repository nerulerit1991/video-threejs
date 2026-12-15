// Sound effects the script asks for ("long wind", "door creak"), matched to the
// files the user downloads into sound/sfx/. Nothing is downloaded here: what is
// missing is listed in the sound panel with where to find it and what to save
// it as.
import { RATE, isLasting } from './soundtrack.js'

const STOP = new Set(['a', 'an', 'the', 'of', 'and', 'in', 'on', 'sound', 'sounds', 'sfx', 'effect', 'effects'])

const words = (text) =>
  String(text || '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w && !STOP.has(w))

// the file name to save an effect as: "long wind" -> "long-wind"
export const slugOf = (name) => words(name).join('-')
// sounds that last (wind, rain): played under the shot, looped, not once
export const isAmbience = (name) => isLasting(String(name || '').toLowerCase())

// the effects named in the shots, in order: [{ name, shots: [index] }]
export function effectsOf(shots) {
  const map = new Map()
  shots.forEach((s, i) => {
    if (s.card) return // a card carries a lasting sound on, but is not a shot of its own
    for (const name of s.sfx || []) {
      const key = String(name).toLowerCase().trim()
      if (!key) continue
      if (!map.has(key)) map.set(key, { name: key, shots: [] })
      map.get(key).shots.push(i)
    }
  })
  return [...map.values()]
}

// "author_name-long-wind-howling-622546.mp3" -> ["author", "name", "long", "wind", "howling"]
export function wordsOf(file) {
  return String(file)
    .replace(/\.[^.]+$/, '')
    .split(/[-_\s]+/)
    .filter((w) => w && !/^\d+$/.test(w))
    .map((w) => w.toLowerCase())
}

// "barking" / "barks" -> "bark", so the effect and the file meet halfway
const stem = (w) => w.replace(/(ing|es|s)$/, '').replace(/(.)\1$/, '$1') || w

// The file for an effect, or null. A file saved under the effect's own name
// ("long-wind.mp3") wins; else the file with the most of the effect's words,
// which must include its last one (the thing that makes the sound: "wind" in
// "long wind"). files: [{ file }]
export function matchEffect(name, files) {
  const want = words(name)
  if (!want.length) return null
  const slug = want.join('-')
  const exact = files.find((f) => f.file.replace(/\.[^.]+$/, '').toLowerCase() === slug)
  if (exact) return exact.file
  const noun = stem(want[want.length - 1])
  let best = null
  for (const f of files) {
    const have = new Set(wordsOf(f.file).map(stem))
    if (!have.has(noun)) continue
    const hits = want.filter((w) => have.has(stem(w))).length
    const score = hits * 10 - have.size // more of the words, fewer extra words
    if (!best || score > best.score) best = { file: f.file, score }
  }
  return best?.file || null
}

// The files in sound/sfx/: { dir, files: [{ file, words }] }
export async function sfxFiles() {
  try {
    const r = await fetch('/api/sfx')
    return r.ok ? await r.json() : { dir: '', files: [] }
  } catch {
    return { dir: '', files: [] }
  }
}

// One effect, decoded at the soundtrack's rate, with how much to turn it up or
// down so its peak is about 0.9 (downloads come at all loudness levels). Kept.
const cache = new Map()
export function loadEffect(file) {
  if (!cache.has(file)) {
    const p = (async () => {
      const r = await fetch('/api/sfx/' + encodeURIComponent(file))
      if (!r.ok) throw new Error(`Sound effect "${file}" could not be loaded (${r.status}).`)
      const buffer = await new OfflineAudioContext(2, 1, RATE).decodeAudioData(await r.arrayBuffer())
      let peak = 0
      for (let c = 0; c < buffer.numberOfChannels; c++) {
        const d = buffer.getChannelData(c)
        for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]))
      }
      return { buffer, level: peak > 0.001 ? Math.min(4, 0.9 / peak) : 1 }
    })()
    cache.set(file, p)
    p.catch(() => cache.delete(file))
  }
  return cache.get(file)
}

// Where to look for an effect (the user downloads it and checks the licence)
export const searchLinks = (name) => {
  const q = words(name).join(' ')
  return [
    { site: 'Pixabay', url: `https://pixabay.com/sound-effects/search/${encodeURIComponent(q)}/` },
    { site: 'Freesound', url: `https://freesound.org/search/?q=${encodeURIComponent(q).replace(/%20/g, '+')}` },
  ]
}
