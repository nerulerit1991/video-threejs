// Local server for the chibi studio: video render (ffmpeg on this PC), the
// narrator voice, and the episode prompt (Claude writes the shot list). There is no image-to-3D service here any more.
import { createServer } from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRenderRoutes } from './render.js'
import { createNarrateRoutes } from './narrate.js'
import { createEpisodeRoutes } from './episode.js'
import { createMusicRoutes } from './music.js'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const PORT = Number(process.env.API_PORT || 8787)

try {
  process.loadEnvFile(path.join(root, '.env'))
} catch {
  // No .env file: fine, the studio needs no key.
}

const handleRender = createRenderRoutes(root, sendJson)
const handleNarrate = createNarrateRoutes(root, sendJson)
const handleEpisode = createEpisodeRoutes(root, sendJson)
const handleMusic = createMusicRoutes(root, sendJson)

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(data))
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`)
  const pathname = url.pathname

  try {
    if (pathname.startsWith('/api/render')) {
      if (await handleRender(req, res, pathname)) return
    }
    if (pathname.startsWith('/api/narrate')) {
      if (await handleNarrate(req, res, pathname)) return
    }
    if (pathname === '/api/episode' || pathname === '/api/review' || pathname === '/api/narrate/direct') {
      if (await handleEpisode(req, res, pathname)) return
    }
    if (pathname === '/api/music' || pathname.startsWith('/api/music/') || pathname === '/api/sfx' || pathname.startsWith('/api/sfx/')) {
      if (await handleMusic(req, res, pathname)) return
    }
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true })
    }
    sendJson(res, 404, { error: 'not_found' })
  } catch (error) {
    sendJson(res, 500, { error: 'server_error', message: error.message })
  }
})

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use. Stop the old server, then run npm run studio again.`)
  } else {
    console.error(error.message)
  }
  process.exit(1)
})

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Studio API on http://127.0.0.1:${PORT}`)
})
