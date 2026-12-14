// Background music: the tracks in the project's sound/ folder.
//   GET /api/music          -> { tracks: [{ file, name }], footsteps: { grass, wood, concrete } }
//   (files with "footstep" in the name are footstep recordings, not music;
//    the surface comes from the name: grass / wood or parquet / concrete)
//   GET /api/music/<file>   -> the audio file itself
// Only plain file names inside sound/ are served (no paths, no ".."), and only audio types.
import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import path from 'node:path'

const TYPES = { '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac' }

// "sub_clair-suspense-tension-622546.mp3" -> "Suspense Tension (sub_clair)"
function niceName(file) {
  const base = file.replace(/\.[^.]+$/, '')
  const parts = base.split('-').filter((p) => !/^\d{4,}$/.test(p)) // drop the trailing id
  const by = parts.length > 1 && /_/.test(parts[0]) ? parts.shift() : ''
  const title = parts.join(' ').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
  return by ? `${title} (${by})` : title
}

export function createMusicRoutes(root, sendJson) {
  const dir = path.join(root, 'sound')
  return async function handle(req, res, pathname) {
    if (req.method !== 'GET') return false
    if (pathname === '/api/music') {
      const files = await readdir(dir).catch(() => [])
      const audio = files.filter((f) => TYPES[path.extname(f).toLowerCase()]).sort()
      const isStep = (f) => /footstep/i.test(f)
      const tracks = audio.filter((f) => !isStep(f)).map((file) => ({ file, name: niceName(file) }))
      const footsteps = {}
      for (const f of audio.filter(isStep)) {
        const surface = /grass/i.test(f) ? 'grass' : /wood|parquet|floorboard/i.test(f) ? 'wood' : /concrete|asphalt|stone|pavement/i.test(f) ? 'concrete' : null
        if (surface && !footsteps[surface]) footsteps[surface] = f
      }
      sendJson(res, 200, { tracks, footsteps })
      return true
    }
    const name = decodeURIComponent(pathname.slice('/api/music/'.length))
    const type = TYPES[path.extname(name).toLowerCase()]
    if (!name || !type || name !== path.basename(name) || name.startsWith('.')) {
      sendJson(res, 400, { error: 'bad_name', message: 'Not a music file name.' })
      return true
    }
    const file = path.join(dir, name)
    const info = await stat(file).catch(() => null)
    if (!info?.isFile()) {
      sendJson(res, 404, { error: 'not_found', message: 'No such track in the sound folder.' })
      return true
    }
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': info.size, 'Cache-Control': 'no-cache' })
    createReadStream(file).pipe(res)
    return true
  }
}
