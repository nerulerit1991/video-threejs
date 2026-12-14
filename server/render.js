// Local video render: the browser sends PNG frames, ffmpeg (on this PC) makes an MP4.
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg'
const MAX_FRAME = 40 * 1024 * 1024
const MAX_AUDIO = 200 * 1024 * 1024 // a few minutes of 48 kHz stereo WAV
const sessions = new Map()

export function createRenderRoutes(root, sendJson) {
  const rendersDir = path.join(root, 'renders')

  async function start(req, res) {
    let body
    try {
      body = JSON.parse(await readBody(req, 10_000))
    } catch {
      return sendJson(res, 400, { error: 'bad_request', message: 'Send JSON.' })
    }
    const width = Number(body.width)
    const height = Number(body.height)
    const fps = Number(body.fps)
    const valid = (n, lo, hi) => Number.isInteger(n) && n >= lo && n <= hi
    if (!valid(width, 64, 3840) || !valid(height, 64, 3840) || !valid(fps, 1, 120)) {
      return sendJson(res, 400, { error: 'bad_size', message: 'Width/height must be 64–3840, fps 1–120.' })
    }
    // libx264 + yuv420p needs even dimensions.
    if (width % 2 || height % 2) return sendJson(res, 400, { error: 'bad_size', message: 'Use even sizes.' })

    await mkdir(rendersDir, { recursive: true })
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
    const file = `chibi-${stamp}.mp4`
    const out = path.join(rendersDir, file)

    const args = [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
      '-vf', `scale=${width}:${height}:flags=lanczos`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', out,
    ]
    let proc
    try {
      proc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] })
    } catch (error) {
      return sendJson(res, 500, { error: 'no_ffmpeg', message: error.message })
    }
    const session = { proc, file, out, log: '', exited: null }
    proc.stderr.on('data', (d) => (session.log = (session.log + d).slice(-4000)))
    session.exited = new Promise((resolve) => {
      proc.on('error', (error) => {
        session.log += error.code === 'ENOENT' ? 'ffmpeg was not found. Install it or set FFMPEG_PATH.' : error.message
        resolve(-1)
      })
      proc.on('close', resolve)
    })
    proc.stdin.on('error', () => {}) // reported through exit code instead

    const id = randomUUID()
    sessions.set(id, session)
    // Drop abandoned renders after 30 minutes.
    setTimeout(() => {
      if (sessions.get(id) === session) {
        proc.kill()
        sessions.delete(id)
      }
    }, 30 * 60_000).unref()
    sendJson(res, 200, { id, file })
  }

  // Frames carry their number (?i=N) so the browser can safely retry an upload:
  // a frame already written is acknowledged again, and only whole frames reach ffmpeg.
  async function frame(req, res, id, index) {
    const session = sessions.get(id)
    if (!session) return sendJson(res, 404, { error: 'no_session', message: 'Render not found.' })
    if (session.proc.exitCode !== null || session.proc.stdin.destroyed) {
      return sendJson(res, 500, { error: 'ffmpeg_stopped', message: session.log || 'ffmpeg stopped.' })
    }
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_FRAME) return sendJson(res, 413, { error: 'too_large' })
      chunks.push(chunk)
    }
    session.next ??= 0
    if (Number.isInteger(index)) {
      if (index < session.next) return sendJson(res, 200, { ok: true, duplicate: true })
      if (index > session.next) return sendJson(res, 409, { error: 'out_of_order', message: `Expected frame ${session.next}, got ${index}.` })
    }
    if (!session.proc.stdin.write(Buffer.concat(chunks))) {
      await new Promise((resolve) => session.proc.stdin.once('drain', resolve))
    }
    session.next++
    sendJson(res, 200, { ok: true })
  }

  // The soundtrack (narration + sound effects) as a WAV, mixed in the browser.
  async function audio(req, res, id) {
    const session = sessions.get(id)
    if (!session) return sendJson(res, 404, { error: 'no_session', message: 'Render not found.' })
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      if (size > MAX_AUDIO) return sendJson(res, 413, { error: 'too_large' })
      chunks.push(chunk)
    }
    const buf = Buffer.concat(chunks)
    if (buf.length < 44 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WAVE') {
      return sendJson(res, 400, { error: 'bad_audio', message: 'Send a WAV file.' })
    }
    session.audio = session.out.replace(/\.mp4$/, '.wav')
    await writeFile(session.audio, buf)
    sendJson(res, 200, { ok: true })
  }

  // ffmpeg: put the soundtrack on the finished video (video is copied, not re-encoded).
  function mux(video, wav, out) {
    return new Promise((resolve) => {
      const args = [
        '-hide_banner', '-loglevel', 'error', '-y', '-i', video, '-i', wav,
        '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest',
        '-movflags', '+faststart', out,
      ]
      let log = ''
      const proc = spawn(FFMPEG, args, { stdio: ['ignore', 'ignore', 'pipe'] })
      proc.stderr.on('data', (d) => (log = (log + d).slice(-4000)))
      proc.on('error', (e) => resolve({ code: -1, log: e.message }))
      proc.on('close', (code) => resolve({ code, log }))
    })
  }

  async function finish(res, id) {
    const session = sessions.get(id)
    if (!session) return sendJson(res, 404, { error: 'no_session', message: 'Render not found.' })
    sessions.delete(id)
    session.proc.stdin.end()
    const code = await session.exited
    if (code !== 0) return sendJson(res, 500, { error: 'ffmpeg_failed', message: session.log || `ffmpeg exit ${code}` })
    if (session.audio) {
      const silent = session.out.replace(/\.mp4$/, '.silent.mp4')
      await rename(session.out, silent)
      const r = await mux(silent, session.audio, session.out)
      if (r.code !== 0) {
        await rename(silent, session.out).catch(() => {})
        return sendJson(res, 500, { error: 'mux_failed', message: r.log || 'Could not add the sound.' })
      }
      await rm(silent, { force: true })
      await rm(session.audio, { force: true })
    }
    sendJson(res, 200, { url: `/api/renders/${session.file}`, file: session.file, sound: Boolean(session.audio) })
  }

  async function file(req, res, name) {
    if (!/^chibi-[\w-]+\.mp4$/.test(name)) return sendJson(res, 400, { error: 'bad_file' })
    const full = path.join(rendersDir, name)
    let info
    try {
      info = await stat(full)
    } catch {
      return sendJson(res, 404, { error: 'not_found' })
    }
    // Range support so the browser can seek in the video.
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '')
    if (range) {
      const startByte = range[1] ? Number(range[1]) : 0
      const endByte = range[2] ? Math.min(Number(range[2]), info.size - 1) : info.size - 1
      res.writeHead(206, {
        'Content-Type': 'video/mp4',
        'Content-Range': `bytes ${startByte}-${endByte}/${info.size}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': endByte - startByte + 1,
      })
      return createReadStream(full, { start: startByte, end: endByte }).pipe(res)
    }
    res.writeHead(200, { 'Content-Type': 'video/mp4', 'Content-Length': info.size, 'Accept-Ranges': 'bytes' })
    createReadStream(full).pipe(res)
  }

  // Returns true when the request was handled.
  return async function handle(req, res, pathname) {
    if (req.method === 'POST' && pathname === '/api/render/start') return await start(req, res), true
    let m = /^\/api\/render\/([\w-]+)\/frame$/.exec(pathname)
    if (req.method === 'POST' && m) {
      const i = new URL(req.url, 'http://localhost').searchParams.get('i')
      return await frame(req, res, m[1], i === null ? null : Number(i)), true
    }
    m = /^\/api\/render\/([\w-]+)\/audio$/.exec(pathname)
    if (req.method === 'POST' && m) return await audio(req, res, m[1]), true
    m = /^\/api\/render\/([\w-]+)\/finish$/.exec(pathname)
    if (req.method === 'POST' && m) return await finish(res, m[1]), true
    if (req.method === 'GET' && pathname.startsWith('/api/renders/')) {
      return await file(req, res, pathname.slice('/api/renders/'.length)), true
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
