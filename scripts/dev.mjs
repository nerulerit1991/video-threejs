import { spawn } from 'node:child_process'
import { createServer } from 'node:net'

// Pick the first free port from `start`, so an old run still holding a
// port does not stop a new one from starting.
const isFree = (port) =>
  new Promise((resolve) => {
    const probe = createServer()
      .once('error', () => resolve(false))
      .once('listening', () => probe.close(() => resolve(true)))
    probe.listen(port, '127.0.0.1')
  })
const freePort = async (start) => {
  for (let port = start; port < start + 50; port += 1) {
    if (await isFree(port)) return port
  }
  throw new Error(`No free port between ${start} and ${start + 49}`)
}

const apiPort = await freePort(Number(process.env.API_PORT || 8787))
if (apiPort !== 8787) console.log(`Port 8787 is busy, API uses ${apiPort}.`)
// Vite reads API_PORT for its /api proxy and finds its own free port.
const env = { ...process.env, API_PORT: String(apiPort) }

const node = process.execPath
const children = [
  spawn(node, ['server/index.js'], { stdio: 'inherit', env }),
  spawn(node, ['node_modules/vite/bin/vite.js'], { stdio: 'inherit', env }),
]

let closing = false
const stop = () => {
  if (closing) return
  closing = true
  for (const child of children) child.kill()
}

process.on('SIGINT', () => {
  stop()
  process.exit(0)
})
process.on('SIGTERM', () => {
  stop()
  process.exit(0)
})

for (const child of children) {
  child.on('exit', (code) => {
    stop()
    process.exit(code ?? 0)
  })
}
