// The video's soundtrack, mixed in the browser with an OfflineAudioContext:
// narrator lines + footsteps + (at night) a Filipino barrio night: crickets,
// kuliglig (cicadas), palaka (frogs), a kuwago (owl), a tuko (gecko) and a
// breeze in the leaves. Every sound is synthesised here (no sample files,
// so nothing to license). The same mix plays in the preview and goes into the MP4.
import { SPEED, STRIDE } from '../chibi/animate.js'

export const RATE = 48000

function rng(seed) {
  let s = seed
  return () => ((s = (s * 16807) % 2147483647) / 2147483647)
}

function noiseBuffer(ctx, seconds, seed) {
  const r = rng(seed)
  const b = ctx.createBuffer(1, Math.floor(seconds * ctx.sampleRate), ctx.sampleRate)
  const d = b.getChannelData(0)
  for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1
  return b
}

// Small helpers ------------------------------------------------------------
function noiseSrc(ctx, noise, t, dur, r) {
  const s = ctx.createBufferSource()
  s.buffer = noise
  s.loop = true
  s.start(t, r() * (noise.duration - 0.5), dur + 0.6)
  return s
}
function filter(ctx, type, freq, q = 0.7) {
  const f = ctx.createBiquadFilter()
  f.type = type
  f.frequency.value = freq
  f.Q.value = q
  return f
}
function env(ctx, t, peak, attack, decay, hold = 0) {
  const g = ctx.createGain()
  g.gain.setValueAtTime(0, t)
  g.gain.linearRampToValueAtTime(peak, t + attack)
  g.gain.setValueAtTime(peak, t + attack + hold)
  g.gain.exponentialRampToValueAtTime(0.0001, t + attack + hold + decay)
  return g
}
function panner(ctx, pan) {
  const p = ctx.createStereoPanner()
  p.pan.value = pan
  return p
}
function chain(...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1])
  return nodes[nodes.length - 1]
}
// A far-away space: a short feedback echo, darkened.
function distance(ctx, out, delay = 0.17, fb = 0.32, lp = 1400) {
  const input = ctx.createGain()
  const d = ctx.createDelay(1)
  d.delayTime.value = delay
  const g = ctx.createGain()
  g.gain.value = fb
  const f = filter(ctx, 'lowpass', lp)
  input.connect(f)
  f.connect(out)
  f.connect(d)
  d.connect(g)
  g.connect(d)
  g.connect(out)
  return input
}

// Sounds -------------------------------------------------------------------
function footstep(ctx, out, noise, t, r, { gain, run, pan }) {
  const g = gain * (0.8 + r() * 0.35)
  const p = panner(ctx, pan)
  p.connect(out)
  // heel thump
  const o = ctx.createOscillator()
  o.frequency.setValueAtTime(95 + r() * 20, t)
  o.frequency.exponentialRampToValueAtTime(45, t + 0.08)
  chain(o, env(ctx, t, g * 0.9, 0.004, run ? 0.07 : 0.09), p)
  o.start(t)
  o.stop(t + 0.2)
  // dirt scuff
  chain(noiseSrc(ctx, noise, t, 0.2, r), filter(ctx, 'bandpass', 550 + r() * 400, 0.9), env(ctx, t, g * 0.9, 0.003, run ? 0.07 : 0.11), p)
  // grass and grit
  chain(noiseSrc(ctx, noise, t + 0.012, 0.15, r), filter(ctx, 'highpass', 2600 + r() * 1500), env(ctx, t + 0.012, g * 0.3, 0.004, 0.06), p)
}

function crickets(ctx, out, t0, t1, r) {
  for (let c = 0; c < 4; c++) {
    const o = ctx.createOscillator()
    o.frequency.value = 4300 + r() * 1100
    const g = ctx.createGain()
    g.gain.value = 0
    chain(o, g, panner(ctx, (r() - 0.5) * 1.5), out)
    const vol = 0.012 + r() * 0.016
    const period = 0.55 + r() * 0.6
    const pulses = 2 + Math.floor(r() * 3)
    for (let t = t0 + r() * period; t < t1; t += period * (0.9 + r() * 0.2)) {
      if (r() < 0.12) continue // a pause now and then
      for (let k = 0; k < pulses; k++) {
        const s = t + k * 0.034
        g.gain.setValueAtTime(0, s)
        g.gain.linearRampToValueAtTime(vol, s + 0.004)
        g.gain.linearRampToValueAtTime(0, s + 0.02)
      }
    }
    o.start(t0)
    o.stop(t1 + 0.1)
  }
}

function kuliglig(ctx, out, noise, t0, t1, r) {
  // a shimmering cicada drone that swells and fades
  const src = noiseSrc(ctx, noise, t0, t1 - t0, r)
  const g = ctx.createGain()
  g.gain.value = 0.006
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.13
  const depth = ctx.createGain()
  depth.gain.value = 0.005
  lfo.connect(depth)
  depth.connect(g.gain)
  const trem = ctx.createGain()
  const tremLfo = ctx.createOscillator()
  tremLfo.frequency.value = 38
  const tremDepth = ctx.createGain()
  tremDepth.gain.value = 0.5
  trem.gain.value = 0.6
  tremLfo.connect(tremDepth)
  tremDepth.connect(trem.gain)
  chain(src, filter(ctx, 'bandpass', 6200, 5), trem, g, panner(ctx, -0.4), out)
  for (const n of [lfo, tremLfo]) {
    n.start(t0)
    n.stop(t1)
  }
}

function breeze(ctx, out, noise, t0, t1, r) {
  const g = ctx.createGain()
  g.gain.value = 0.02
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 0.09
  const depth = ctx.createGain()
  depth.gain.value = 0.016
  lfo.connect(depth)
  depth.connect(g.gain)
  chain(noiseSrc(ctx, noise, t0, t1 - t0, r), filter(ctx, 'lowpass', 900), filter(ctx, 'highpass', 180), g, out)
  // leaves: a brighter rustle riding on top
  const leaves = ctx.createGain()
  leaves.gain.value = 0.004
  depth.connect(leaves.gain)
  chain(noiseSrc(ctx, noise, t0, t1 - t0, r), filter(ctx, 'bandpass', 3200, 0.6), leaves, panner(ctx, 0.3), out)
  lfo.start(t0)
  lfo.stop(t1)
}

function frogs(ctx, out, t0, t1, r) {
  const far = distance(ctx, out, 0.21, 0.3, 1600)
  for (let t = t0 + 0.5 + r() * 1.5; t < t1 - 0.4; t += 1.4 + r() * 2.2) {
    const pan = (r() - 0.5) * 1.6
    const p = panner(ctx, pan)
    p.connect(far)
    const n = 2 + Math.floor(r() * 3)
    const f0 = 95 + r() * 70
    for (let k = 0; k < n; k++) {
      const s = t + k * (0.16 + r() * 0.05)
      const o = ctx.createOscillator()
      o.type = 'sawtooth'
      o.frequency.setValueAtTime(f0 * 1.1, s)
      o.frequency.linearRampToValueAtTime(f0, s + 0.1)
      // throaty buzz: fast amplitude pulses
      const am = ctx.createGain()
      const lfo = ctx.createOscillator()
      lfo.type = 'square'
      lfo.frequency.value = 26 + r() * 10
      const d = ctx.createGain()
      d.gain.value = 0.5
      am.gain.value = 0.5
      lfo.connect(d)
      d.connect(am.gain)
      chain(o, filter(ctx, 'bandpass', 520 + r() * 300, 2.5), am, env(ctx, s, 0.06, 0.012, 0.12, 0.03), p)
      for (const x of [o, lfo]) {
        x.start(s)
        x.stop(s + 0.3)
      }
    }
  }
}

function owl(ctx, out, t, pan) {
  // kuwago: "hoo … hoo-hoo", soft and far
  const far = distance(ctx, out, 0.23, 0.35, 900)
  const p = panner(ctx, pan)
  p.connect(far)
  for (const [dt, len] of [[0, 0.42], [0.85, 0.2], [1.12, 0.45]]) {
    const s = t + dt
    const o = ctx.createOscillator()
    o.frequency.setValueAtTime(375, s)
    o.frequency.linearRampToValueAtTime(395, s + len * 0.3)
    o.frequency.linearRampToValueAtTime(340, s + len)
    const o2 = ctx.createOscillator()
    o2.frequency.value = 750
    const h = ctx.createGain()
    h.gain.value = 0.12
    o2.connect(h)
    const g = env(ctx, s, 0.11, 0.07, 0.18, len - 0.07)
    o.connect(g)
    h.connect(g)
    g.connect(p)
    for (const x of [o, o2]) {
      x.start(s)
      x.stop(s + len + 0.3)
    }
  }
}

function tuko(ctx, out, noise, t, r, calls = 5) {
  // the tuko gecko: a throaty wind-up rattle, then "to-KO … to-KO …", fading
  const far = distance(ctx, out, 0.19, 0.3, 2200)
  const p = panner(ctx, 0.55)
  p.connect(far)
  // wind-up
  const am = ctx.createGain()
  const lfo = ctx.createOscillator()
  lfo.frequency.value = 22
  const d = ctx.createGain()
  d.gain.value = 0.5
  am.gain.value = 0.5
  lfo.connect(d)
  d.connect(am.gain)
  chain(noiseSrc(ctx, noise, t, 0.9, r), filter(ctx, 'bandpass', 850, 3), am, env(ctx, t, 0.09, 0.25, 0.2, 0.35), p)
  lfo.start(t)
  lfo.stop(t + 1)
  for (let k = 0; k < calls; k++) {
    const s = t + 1.05 + k * 0.95
    const vol = 0.11 * (1 - k * 0.12)
    for (const [dt, f0, f1, len, v, bp] of [[0, 520, 470, 0.07, 0.55, 1300], [0.13, 400, 290, 0.2, 1, 900]]) {
      const o = ctx.createOscillator()
      o.type = 'square'
      o.frequency.setValueAtTime(f0, s + dt)
      o.frequency.exponentialRampToValueAtTime(f1, s + dt + len)
      chain(o, filter(ctx, 'bandpass', bp, 2.2), env(ctx, s + dt, vol * v, 0.01, len * 0.6, len * 0.4), p)
      o.start(s + dt)
      o.stop(s + dt + len + 0.3)
    }
  }
}

function rustle(ctx, out, noise, t, r, dur = 0.7, pan = 0.5) {
  const g = ctx.createGain()
  g.gain.value = 0
  for (let s = t; s < t + dur; s += 0.03 + r() * 0.05) {
    g.gain.setValueAtTime(0, s)
    g.gain.linearRampToValueAtTime(0.06 + r() * 0.08, s + 0.01)
    g.gain.linearRampToValueAtTime(0, s + 0.05 + r() * 0.04)
  }
  chain(noiseSrc(ctx, noise, t, dur, r), filter(ctx, 'bandpass', 2600, 0.7), g, panner(ctx, pan), out)
}

// Timing -------------------------------------------------------------------
export function shotStarts(shots) {
  const starts = []
  let t = 0
  for (const s of shots) {
    starts.push(t)
    t += Math.max(0.1, Number(s.seconds) || 0)
  }
  return { starts, total: t }
}

// Each foot lands twice per stride cycle: t·freq ≡ 0.25 or 0.75 (see legs() in animate.js).
export function footstepTimes(shots) {
  const { starts } = shotStarts(shots)
  const out = []
  shots.forEach((s, i) => {
    const freq = STRIDE[s.action]
    if (!freq) return
    const a = starts[i]
    const b = a + Math.max(0.1, Number(s.seconds) || 0)
    for (let k = Math.ceil((a * freq - 0.25) * 2); ; k++) {
      const t = (k / 2 + 0.25) / freq
      if (t >= b) break
      if (t < a) continue
      const ramp = Math.min(1, (t - a) / 0.45) // the walk blends in at the shot start
      out.push({ t, run: s.action === 'run', gain: (SPEED[s.action] > 2 ? 0.5 : 0.32) * (0.4 + 0.6 * ramp), left: k % 2 === 0 })
    }
  })
  return out
}

/**
 * Mix the whole soundtrack.
 * @param shots    the shot list
 * @param lines    [{ t, buffer: AudioBuffer }] narrator lines
 * @param opts     { night: bool, effects: bool }
 */
export async function buildSoundtrack(shots, lines, { night = true, effects = true } = {}) {
  const { starts, total } = shotStarts(shots)
  const ctx = new OfflineAudioContext(2, Math.ceil((total + 0.05) * RATE), RATE)
  const r = rng(2024)
  const noise = noiseBuffer(ctx, 4, 7)

  const master = ctx.createDynamicsCompressor()
  master.threshold.value = -10
  master.ratio.value = 3
  master.connect(ctx.destination)

  // ambience bus, ducked under the narrator
  const amb = ctx.createGain()
  amb.connect(master)
  amb.gain.value = 1
  for (const l of lines) {
    const a = l.t
    const b = l.t + l.buffer.duration
    amb.gain.setTargetAtTime(0.45, Math.max(0, a - 0.15), 0.08)
    amb.gain.setTargetAtTime(1, b + 0.1, 0.25)
  }

  if (effects) {
    const sfx = ctx.createGain()
    sfx.gain.value = 1
    sfx.connect(master)
    for (const f of footstepTimes(shots)) footstep(ctx, sfx, noise, f.t, r, { gain: f.gain, run: f.run, pan: f.left ? -0.08 : 0.08 })
    // a rustle in the grass when he's startled
    shots.forEach((s, i) => {
      if (s.expression === 'surprised') rustle(ctx, sfx, noise, starts[i] + 0.15, r, 0.8, 0.55)
    })

    if (night) {
      crickets(ctx, amb, 0, total, r)
      kuliglig(ctx, amb, noise, 0, total, r)
      breeze(ctx, amb, noise, 0, total, r)
      frogs(ctx, amb, 0, total, r)
      // a couple of owl calls and one tuko, spread over the video
      owl(ctx, amb, Math.min(total - 2, 1.6), -0.6)
      if (total > 9) owl(ctx, amb, total * 0.52, 0.5)
      if (total > 6) tuko(ctx, amb, noise, Math.max(1, total * 0.74), r, Math.max(2, Math.min(5, Math.floor((total * 0.26 - 1.2) / 0.95))))
    }
  }

  // the narrator, warm and close: a little body at 220 Hz, and the thin, brittle
  // top of the voice taken off so it sounds like a person in the room, not a speaker
  const voice = ctx.createGain()
  voice.gain.value = 1.15
  const warm = filter(ctx, 'peaking', 220, 0.8)
  warm.gain.value = 2.5
  const body = filter(ctx, 'peaking', 420, 1)
  body.gain.value = 1
  const soft = filter(ctx, 'highshelf', 6500, 0.7)
  soft.gain.value = -3
  const air = filter(ctx, 'lowpass', 12500, 0.7)
  chain(voice, warm, body, soft, air, master)
  for (const l of lines) {
    const s = ctx.createBufferSource()
    s.buffer = l.buffer
    s.connect(voice)
    s.start(l.t)
  }

  return ctx.startRendering()
}

// 16-bit PCM WAV of an AudioBuffer (for the MP4).
export function encodeWav(buffer) {
  const ch = buffer.numberOfChannels
  const n = buffer.length
  const out = new DataView(new ArrayBuffer(44 + n * ch * 2))
  const str = (o, s) => [...s].forEach((c, i) => out.setUint8(o + i, c.charCodeAt(0)))
  str(0, 'RIFF')
  out.setUint32(4, 36 + n * ch * 2, true)
  str(8, 'WAVE')
  str(12, 'fmt ')
  out.setUint32(16, 16, true)
  out.setUint16(20, 1, true)
  out.setUint16(22, ch, true)
  out.setUint32(24, buffer.sampleRate, true)
  out.setUint32(28, buffer.sampleRate * ch * 2, true)
  out.setUint16(32, ch * 2, true)
  out.setUint16(34, 16, true)
  str(36, 'data')
  out.setUint32(40, n * ch * 2, true)
  const data = Array.from({ length: ch }, (_, c) => buffer.getChannelData(c))
  let o = 44
  for (let i = 0; i < n; i++) {
    for (let c = 0; c < ch; c++) {
      const v = Math.max(-1, Math.min(1, data[c][i]))
      out.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true)
      o += 2
    }
  }
  return new Blob([out.buffer], { type: 'audio/wav' })
}

// Plays the mixed soundtrack in step with the preview timeline.
export class LivePlayer {
  constructor() {
    this.ctx = null
    this.buffer = null
    this.src = null
    this.startedAt = 0
    this.offset = 0
    this.out = null
    this.muted = false
  }
  ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: RATE })
      this.out = this.ctx.createGain()
      this.out.gain.value = this.muted ? 0 : 1
      this.out.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') this.ctx.resume()
    return this.ctx
  }
  setMuted(muted) {
    this.muted = muted
    if (this.out) this.out.gain.value = muted ? 0 : 1
  }
  setBuffer(buffer) {
    this.buffer = buffer
    this.stop()
  }
  stop() {
    try {
      this.src?.stop()
    } catch {
      // already stopped
    }
    this.src = null
  }
  // Call every frame with the preview time.
  sync(t, playing) {
    if (!playing || !this.buffer || !this.ctx || this.ctx.state !== 'running') return this.stop()
    const now = this.ctx.currentTime
    const heard = this.offset + (now - this.startedAt)
    if (this.src && Math.abs(heard - t) < 0.12) return
    this.stop()
    if (t >= this.buffer.duration - 0.05) return
    const s = this.ctx.createBufferSource()
    s.buffer = this.buffer
    s.connect(this.out)
    s.start(now, t)
    this.src = s
    this.startedAt = now
    this.offset = t
  }
}
