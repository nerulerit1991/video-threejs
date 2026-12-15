// Narrator voice for the video.
//  - Both languages: Microsoft Edge speech (fil-PH and en-US neural voices),
//    free and key-free. The same voices Azure sells, read aloud without an account.
//    Only the narration text leaves this PC; nothing is stored by us.
//  - English, "chatterbox": Chatterbox (Resemble AI, MIT), on this PC's GPU, in a
//    deep male narrator voice copied from assets/voices/narrator_ref.wav (made
//    with Kokoro from Hugging Face). A line may come "directed": segments from
//    the narration director (episode.js), each with its own emotion, speed and
//    pauses. Slower (seconds a line, a minute to load). If it fails, the line is
//    said by Edge's Christopher instead.
//  - English fallback: Kokoro-82M, offline on this PC, used if Edge cannot be reached.
// Results are cached on disk by (engine, voice, speed, text), so a line is only
// synthesised once.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rename, stat, unlink } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(here, '..')
// Prefer the project's own Python, which has edge-tts installed.
const venv = ['Scripts/python.exe', 'bin/python'].map((p) => path.join(root, '.venv', p)).find(existsSync)
const PYTHON = process.env.PYTHON_PATH || venv || 'python'

// Only these voices, moods and pause lengths may be requested.
export const VOICES = {
  tl: ['fil-PH-BlessicaNeural', 'fil-PH-AngeloNeural'],
  en: [
    'chatterbox',
    'en-US-AvaMultilingualNeural',
    'en-US-AndrewMultilingualNeural',
    'en-US-EmmaMultilingualNeural',
    'en-US-BrianNeural',
    'en-US-ChristopherNeural',
    'en-US-GuyNeural',
    'en-US-EricNeural',
    'en-GB-RyanNeural',
    'en-GB-SoniaNeural',
  ],
}

export const MOODS = ['story', 'warm', 'calm', 'happy', 'excited', 'sad', 'scary', 'mysterious', 'tense', 'urgent', 'whisper', 'angry']
export const PAUSES = ['short', 'normal', 'long']
// the deliveries the narration director may ask Chatterbox for (tts_chatterbox.py)
export const DIRECTED = ['story', 'warm', 'peaceful', 'calm', 'happy', 'excited', 'sad', 'emotional', 'scary', 'mysterious', 'suspense', 'tense', 'reveal', 'cliffhanger', 'urgent', 'danger', 'whisper', 'angry']

// A directed line, made safe: at most 12 segments of plain text, known
// emotions, speed 0.75 to 1.1, pauses up to 2.5 s. null if there are none.
export function cleanSegments(list) {
  if (!Array.isArray(list)) return null
  const out = list
    .slice(0, 12)
    .map((g) => ({
      text: String(g?.text || '').replace(/\s+/g, ' ').trim().slice(0, 300),
      emotion: DIRECTED.includes(g?.emotion) ? g.emotion : 'story',
      speed: Math.round(Math.min(1.1, Math.max(0.75, Number(g?.speed) || 1)) * 100) / 100,
      pause_before_ms: Math.round(Math.min(2500, Math.max(0, Number(g?.pause_before_ms) || 0))),
      pause_after_ms: Math.round(Math.min(2500, Math.max(0, Number(g?.pause_after_ms) || 0))),
    }))
    .filter((g) => /\w/.test(g.text))
  return out.length ? out : null
}

// One Python worker per engine (each one loads once, then answers in order).
const workers = new Map()
function pythonWorker(script, label) {
  if (workers.has(script)) return workers.get(script)
  // UTF-8 both ways: on Windows Python would read the pipe as cp1252, turning
  // "…" into "â€¦", which the voice reads out loud as "euro"
  const proc = spawn(PYTHON, [path.join(here, script)], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, PYTHONIOENCODING: 'utf-8', PYTHONUTF8: '1' },
  })
  const waiting = []
  let buf = ''
  let log = ''
  proc.stdout.on('data', (d) => {
    buf += d
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i)
      buf = buf.slice(i + 1)
      // a line that is not a reply (a library printing something) is only logged:
      // it must not be taken as the answer to the next request
      let r
      try {
        r = JSON.parse(line)
      } catch {
        log = (log + line + '\n').slice(-2000)
        continue
      }
      if (!r || typeof r.ok !== 'boolean') continue
      const job = waiting.shift()
      if (!job) continue
      r.ok ? job.resolve() : job.reject(new Error(`${label}: ${r.error}`))
    }
  })
  proc.stderr.on('data', (d) => (log = (log + d).slice(-2000)))
  const fail = (msg) => {
    workers.delete(script)
    while (waiting.length) waiting.shift().reject(new Error(msg))
  }
  proc.on('error', (e) => fail(e.code === 'ENOENT' ? 'Python was not found (set PYTHON_PATH).' : e.message))
  proc.on('close', (code) => fail(`${label} stopped (${code}): ${log.trim().split('\n').pop() || ''}`))
  proc.stdin.on('error', () => {})
  const worker = {
    say(text, voice, speed, mood, pause, out, pitch = 0, segments = null) {
      return new Promise((resolve, reject) => {
        waiting.push({ resolve, reject })
        proc.stdin.write(JSON.stringify({ text, voice, speed, mood, pause, pitch, out, segments }) + '\n')
      })
    },
  }
  workers.set(script, worker)
  return worker
}

const edge = (text, voice, speed, mood, pause, out, pitch = 0) =>
  pythonWorker('tts_edge.py', 'Edge speech').say(text, voice, speed, mood, pause, out, pitch)
const chatterbox = (text, speed, mood, pause, out, pitch = 0, segments = null) =>
  pythonWorker('tts_chatterbox.py', 'Chatterbox').say(text, 'chatterbox', speed, mood, pause, out, pitch, segments)
const kokoro = (text, voice, speed, out) => pythonWorker('tts_kokoro.py', 'Kokoro').say(text, voice, speed, out)

export function createNarrateRoutes(root, sendJson) {
  const cacheDir = path.join(root, 'renders', 'voice-cache')

  async function narrate(req, res) {
    let body
    try {
      body = JSON.parse(await readBody(req, 20_000))
    } catch {
      return sendJson(res, 400, { error: 'bad_request', message: 'Send JSON.' })
    }
    const lang = body.lang === 'tl' ? 'tl' : 'en'
    const voice = String(body.voice || '')
    const text = String(body.text || '').trim().slice(0, 600)
    const speed = Math.min(1.5, Math.max(0.7, Number(body.speed) || 1))
    const mood = MOODS.includes(body.mood) ? body.mood : 'story'
    const pause = PAUSES.includes(body.pause) ? body.pause : 'normal'
    // a character's own pitch, in Hz (the narrator: 0)
    const pitch = Math.round(Math.min(40, Math.max(-20, Number(body.pitch) || 0)))
    if (!VOICES[lang].includes(voice)) return sendJson(res, 400, { error: 'bad_voice', message: 'Unknown voice.' })
    // directed delivery: only Chatterbox reads it (Edge says the plain line)
    const segments = voice === 'chatterbox' ? cleanSegments(body.segments) : null
    if (!text) return sendJson(res, 400, { error: 'no_text', message: 'Nothing to say.' })

    await mkdir(cacheDir, { recursive: true })
    // The version is part of the key: a change in how a line is spoken makes a new file,
    // so an old recording can never be played again.
    const engine = voice === 'chatterbox' ? 'cb5' : 'edge9'
    const key = [engine, lang, voice, speed.toFixed(2), mood, pause, text]
    if (pitch) key.push(pitch)
    if (segments) key.push(segments)
    const hash = createHash('sha1').update(JSON.stringify(key)).digest('hex')
    const file = path.join(cacheDir, `${hash}.wav`)
    try {
      await stat(file)
    } catch {
      let tmp = `${file}.${process.pid}.tmp.wav`
      let standIn = false // Edge said a Chatterbox line: sent once, not kept, so Chatterbox is tried again
      try {
        if (voice === 'chatterbox') {
          try {
            await chatterbox(text, speed, mood, pause, tmp, pitch, segments)
          } catch (error) {
            // the GPU voice failed (not installed, out of memory): Edge says it instead
            console.warn(`[narrate] Chatterbox failed, using Edge: ${error.message}`)
            standIn = true
            await edge(text, 'en-US-ChristopherNeural', speed, mood, pause, tmp, pitch)
          }
        } else await edge(text, voice, speed, mood, pause, tmp, pitch)
      } catch (error) {
        // English can still be said offline; Tagalog has no offline voice.
        if (lang !== 'en') return sendJson(res, 502, { error: 'tts_failed', message: `${error.message} Check your internet connection.` })
        tmp = tmp.replace(/\.wav$/, '.k.wav')
        try {
          await kokoro(text, 'am_michael', speed, tmp)
        } catch (fallback) {
          return sendJson(res, 502, { error: 'tts_failed', message: `${error.message} The offline voice also failed: ${fallback.message}` })
        }
      }
      if (standIn) {
        const wav = await readFile(tmp)
        await unlink(tmp).catch(() => {})
        res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store', 'X-Voice': 'edge-stand-in' })
        res.end(wav)
        return
      }
      try {
        await rename(tmp, file)
      } catch (error) {
        return sendJson(res, 500, { error: 'tts_failed', message: error.message })
      }
    }
    const wav = await readFile(file)
    res.writeHead(200, { 'Content-Type': 'audio/wav', 'Content-Length': wav.length, 'Cache-Control': 'no-store' })
    res.end(wav)
  }

  return async function handle(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/narrate') return await narrate(req, res), true
    if (req.method === 'GET' && pathname === '/api/narrate/status') {
      return sendJson(res, 200, { tl: true, en: true, engine: 'edge', voices: VOICES, moods: MOODS, pauses: PAUSES }), true
    }
    return false
  }
}

async function readBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('too large')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8')
}
