// The video's soundtrack, mixed in the browser with an OfflineAudioContext:
// narrator lines + footsteps + (at night) a Filipino barrio night: crickets,
// kuliglig (cicadas), palaka (frogs), a kuwago (owl), a tuko (gecko), a
// breeze in the leaves, and the river and waterfall behind the barrio. The
// night creatures are synthesised here; the water is a recording (WATER_FILE in
// sound/sfx/). The same mix plays in the preview and goes into the MP4.
import { SPEED, STRIDE, evaluate, slowing } from '../chibi/animate.js'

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

// The river and the waterfall behind the barrio: a recording, heard from a
// way off (softened top, a little to the right where the falls are in the
// opening shot), looped with a crossfade if the video is longer than the clip.
export const WATER_FILE = 'tramp963-waterfall-sounds-259625.mp3'
const WATER_GAIN = 0.16
const WATER_FADE = 1.5
function waterBed(ctx, out, buffer, t0, t1, r) {
  const bus = ctx.createGain()
  bus.gain.setValueAtTime(0, t0)
  bus.gain.linearRampToValueAtTime(WATER_GAIN, t0 + Math.min(WATER_FADE, (t1 - t0) / 3))
  bus.gain.setValueAtTime(WATER_GAIN, Math.max(t0, t1 - Math.min(WATER_FADE, (t1 - t0) / 3)))
  bus.gain.linearRampToValueAtTime(0, t1)
  chain(bus, filter(ctx, 'lowpass', 4200, 0.6), filter(ctx, 'highpass', 70), panner(ctx, 0.2), out)
  // skip the clip's own fade in and out; overlap the pieces by XF seconds
  const lead = Math.min(1, buffer.duration * 0.05)
  const usable = buffer.duration - lead * 2
  const XF = Math.min(2, usable / 4)
  let t = t0
  let from = lead + r() * Math.max(0, usable - (t1 - t0) - 0.1) // a different stretch of the river each time
  while (t < t1) {
    const len = Math.min(usable - (from - lead), t1 - t + XF)
    const g = ctx.createGain()
    const fi = t > t0 ? XF : 0.001
    g.gain.setValueAtTime(0, t)
    g.gain.linearRampToValueAtTime(1, t + fi)
    g.gain.setValueAtTime(1, Math.max(t + fi, t + len - XF))
    g.gain.linearRampToValueAtTime(0, t + len)
    const src = ctx.createBufferSource()
    src.buffer = buffer
    chain(src, g, bus)
    src.start(t, from, len)
    t += len - XF
    from = lead
  }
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
// Footfalls, only while he really walks or runs: not when a wall has stopped
// him (his legs stand still then), gain scaled by how much he is moving.
export function footstepTimes(shots) {
  const { starts } = shotStarts(shots)
  const out = []
  shots.forEach((s, i) => {
    if (s.action === 'run to walk') {
      // the step rate falls with the speed: a foot lands every half cycle of the summed phase
      const a = starts[i]
      const len = Math.max(0.1, Number(s.seconds) || 0)
      let cyc = a * STRIDE.run
      let next = Math.ceil((cyc - 0.25) * 2)
      const dt = 1 / 240
      for (let u = 0; u < len; u += dt) {
        const k = slowing(u, len)
        cyc += (STRIDE.run + (STRIDE.walk - STRIDE.run) * k) * dt
        if (cyc * 2 - 0.5 < next) continue
        const t = a + u
        const ramp = Math.min(1, u / 0.45)
        const g = evaluate(shots, t).gait
        const moving = Math.min(1, g.walk + g.run)
        if (moving >= 0.35) out.push({ t, run: k < 0.5, gain: (0.5 + (0.32 - 0.5) * k) * (0.4 + 0.6 * ramp) * moving, left: next % 2 === 0 })
        next++
      }
      return
    }
    const freq = STRIDE[s.action]
    if (!freq) return
    const a = starts[i]
    const b = a + Math.max(0.1, Number(s.seconds) || 0)
    for (let k = Math.ceil((a * freq - 0.25) * 2); ; k++) {
      const t = (k / 2 + 0.25) / freq
      if (t >= b) break
      if (t < a) continue
      const ramp = Math.min(1, (t - a) / 0.45) // the walk blends in at the shot start
      const g = evaluate(shots, t).gait
      const moving = Math.min(1, g.walk + g.run)
      if (moving < 0.35) continue // stopped against a wall
      out.push({ t, run: s.action === 'run', gain: (SPEED[s.action] > 2 ? 0.5 : 0.32) * (0.4 + 0.6 * ramp) * moving, left: k % 2 === 0 })
    }
  })
  return out
}

/**
 * Mix the whole soundtrack.
 * @param shots    the shot list
 * @param lines    [{ t, buffer: AudioBuffer }] narrator lines
 * @param opts     { night: bool, effects: bool, music: AudioBuffer | null,
 *                   steps: [AudioBuffer] single recorded footsteps for the floor (else synthesised),
 *                   water: AudioBuffer | null the river and falls (WATER_FILE),
 *                   daytime: bool the barrio by day or late afternoon: cicadas and breeze, no night creatures }
 */
export async function buildSoundtrack(shots, lines, { night = true, effects = true, music = null, steps = null, scriptFx = null, water = null, daytime = false } = {}) {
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
    let last = -1
    for (const f of footstepTimes(shots)) {
      const pan = f.left ? -0.08 : 0.08
      if (!steps?.length) {
        footstep(ctx, sfx, noise, f.t, r, { gain: f.gain, run: f.run, pan })
        continue
      }
      // a recorded step: never the same one twice in a row, a little higher or
      // lower each time, and cut short to fit the rhythm (running steps are quicker)
      let k = Math.floor(r() * steps.length)
      if (k === last && steps.length > 1) k = (k + 1) % steps.length
      last = k
      const buf = steps[k]
      const rate = (f.run ? 1.06 : 0.97) + r() * 0.08
      const room = 0.5 / (STRIDE[f.run ? 'run' : 'walk'] || 2) // time to the next footfall
      const dur = Math.min(buf.duration / rate, room * 0.95)
      const src = ctx.createBufferSource()
      src.buffer = buf
      src.playbackRate.value = rate
      const g = ctx.createGain()
      const peak = f.gain * (f.run ? 1.5 : 1.3) * (0.85 + r() * 0.3)
      g.gain.setValueAtTime(peak, f.t)
      g.gain.setValueAtTime(peak, f.t + dur * 0.55)
      g.gain.linearRampToValueAtTime(0, f.t + dur) // fade the tail out where it is cut
      chain(src, g, panner(ctx, pan), sfx)
      src.start(f.t)
      src.stop(f.t + dur + 0.01)
    }
    // a rustle in the grass when he's startled
    shots.forEach((s, i) => {
      if (s.expression === 'surprised') rustle(ctx, sfx, noise, starts[i] + 0.15, r, 0.8, 0.55)
    })

    // the script's sound effects (scriptFx: Map name -> { buffer, level } or a list of them, the user's files)
    if (scriptFx?.size) addEffects(ctx, shots, starts, total, scriptFx, amb, sfxBus(ctx, master))

    if (night) {
      crickets(ctx, amb, 0, total, r)
      kuliglig(ctx, amb, noise, 0, total, r)
      breeze(ctx, amb, noise, 0, total, r)
      frogs(ctx, amb, 0, total, r)
      // a couple of owl calls and one tuko, spread over the video
      owl(ctx, amb, Math.min(total - 2, 1.6), -0.6)
      if (total > 9) owl(ctx, amb, total * 0.52, 0.5)
      if (total > 6) tuko(ctx, amb, noise, Math.max(1, total * 0.74), r, Math.max(2, Math.min(5, Math.floor((total * 0.26 - 1.2) / 0.95))))
    } else if (daytime) {
      // a warm afternoon in the barrio: cicadas in the trees and a breeze
      kuliglig(ctx, amb, noise, 0, total, r)
      breeze(ctx, amb, noise, 0, total, r)
    }
    if (water) waterBed(ctx, amb, water, 0, total, r)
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

  if (music) addMusic(ctx, music, total)

  return ctx.startRendering()
}

// ---------- the script's sound effects ----------
const AMBIENCE_GAIN = 0.5
const HIT_GAIN = 0.8
const AMB_FADE_IN = 0.5
const AMB_FADE_OUT = 0.8
const HIT_DELAY = 0.2 // after the shot starts
const HIT_TAIL = 1.5 // a one-shot may ring this long past its shot

function sfxBus(ctx, master) {
  const g = ctx.createGain()
  g.gain.value = 1
  g.connect(master)
  return g
}
export { isLasting } from './sfxLibrary.js'
import { isLasting } from './sfxLibrary.js'

// A lasting sound (wind, rain) plays under every shot that names it, as one
// stretch across shots in a row (text cards between them do not break it),
// looped, faded in and out, on the ambience bus (ducked under the narrator).
// Any other sound plays once, just after its shot starts, and is faded out
// if it would ring on long after the shot.
function addEffects(ctx, shots, starts, total, sfx, amb, bus) {
  const end = (i) => starts[i] + (Number(shots[i].seconds) || 0)
  const names = new Set()
  for (const s of shots) for (const n of s.sfx || []) names.add(String(n).toLowerCase().trim())
  for (const name of names) {
    // one file, or several (the user's variants: each stretch or hit takes the next one)
    const all = [].concat(sfx.get(name) || [])
    if (!all.length) continue
    let turn = 0
    const has = (s) => (s.sfx || []).some((n) => String(n).toLowerCase().trim() === name)
    if (isLasting(name)) {
      // stretches: shots in a row that name it (cards carry it on)
      let i = 0
      while (i < shots.length) {
        if (shots[i].card || !has(shots[i])) {
          i++
          continue
        }
        let j = i
        while (j + 1 < shots.length && (has(shots[j + 1]) || (shots[j + 1].card && shots[j + 2] && has(shots[j + 2])))) j++
        const t0 = starts[i]
        const t1 = Math.min(total, end(j))
        const fx = all[turn++ % all.length]
        const g = ctx.createGain()
        const peak = AMBIENCE_GAIN * fx.level
        const fadeIn = Math.min(AMB_FADE_IN, (t1 - t0) / 3)
        const fadeOut = Math.min(AMB_FADE_OUT, (t1 - t0) / 3)
        g.gain.setValueAtTime(0, t0)
        g.gain.linearRampToValueAtTime(peak, t0 + fadeIn)
        g.gain.setValueAtTime(peak, Math.max(t0 + fadeIn, t1 - fadeOut))
        g.gain.linearRampToValueAtTime(0, t1)
        g.connect(amb)
        const src = ctx.createBufferSource()
        src.buffer = fx.buffer
        src.loop = fx.buffer.duration < t1 - t0
        src.connect(g)
        src.start(t0)
        src.stop(t1 + 0.01)
        i = j + 1
      }
      continue
    }
    shots.forEach((s, i) => {
      if (s.card || !has(s)) return
      const t0 = starts[i] + HIT_DELAY
      if (t0 >= total) return
      const fx = all[turn++ % all.length]
      const stopAt = Math.min(total, t0 + fx.buffer.duration, end(i) + HIT_TAIL)
      const g = ctx.createGain()
      const peak = HIT_GAIN * fx.level
      g.gain.setValueAtTime(peak, t0)
      g.gain.setValueAtTime(peak, Math.max(t0, stopAt - 0.3))
      g.gain.linearRampToValueAtTime(0, stopAt)
      g.connect(bus)
      const src = ctx.createBufferSource()
      src.buffer = fx.buffer
      src.connect(g)
      src.start(t0)
      src.stop(stopAt + 0.01)
    })
  }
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

// ---------- background music ----------
export const MUSIC_VOLUME = 0.05 // 5 %: well under the narrator and the effects
const MUSIC_FADE_IN = 2
const MUSIC_FADE_OUT = 3

// The track from the start of the video, looped if the video is longer, at a
// steady 5 % with a fade in at the start and a fade out at the end. It goes
// straight to the output (not through the compressor) so it stays at 5 %.
function addMusic(ctx, music, total) {
  const g = ctx.createGain()
  const fadeIn = Math.min(MUSIC_FADE_IN, total / 3)
  const fadeOut = Math.min(MUSIC_FADE_OUT, total / 3)
  g.gain.setValueAtTime(0, 0)
  g.gain.linearRampToValueAtTime(MUSIC_VOLUME, fadeIn)
  g.gain.setValueAtTime(MUSIC_VOLUME, Math.max(fadeIn, total - fadeOut))
  g.gain.linearRampToValueAtTime(0, total)
  g.connect(ctx.destination)
  const src = ctx.createBufferSource()
  src.buffer = music
  src.loop = music.duration < total
  src.connect(g)
  src.start(0)
  src.stop(total)
}

const musicCache = new Map()
// The tracks in the project's sound/ folder: [{ file, name }].
export async function musicTracks() {
  try {
    const r = await fetch('/api/music')
    return r.ok ? (await r.json()).tracks : []
  } catch {
    return []
  }
}
// One track, decoded at the soundtrack's rate (kept, so it loads once).
export function loadMusic(file) {
  if (!musicCache.has(file)) {
    const p = (async () => {
      const r = await fetch('/api/music/' + encodeURIComponent(file))
      if (!r.ok) throw new Error(`Music "${file}" could not be loaded (${r.status}).`)
      return new OfflineAudioContext(2, 1, RATE).decodeAudioData(await r.arrayBuffer())
    })()
    musicCache.set(file, p)
    p.catch(() => musicCache.delete(file))
  }
  return musicCache.get(file)
}

// ---------- recorded footsteps ----------
// The recordings in sound/ are cut into single steps: each step starts where
// the sound jumps up (the heel), and ends before the next one, with a short
// fade. Each step is levelled, and the quiet bits (rustles between steps) are
// left out. Kept per file, so it is done once.
const stepCache = new Map()
let stepFiles = null
export async function footstepFiles() {
  stepFiles ??= fetch('/api/music')
    .then((r) => (r.ok ? r.json() : {}))
    .then((d) => d.footsteps || {})
    .catch(() => ({}))
  return stepFiles
}

export function sliceSteps(buffer) {
  const rate = buffer.sampleRate
  const data = buffer.getChannelData(0)
  const other = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null
  const win = Math.round(rate * 0.005)
  const env = []
  for (let i = 0; i < data.length; i += win) {
    let m = 0
    for (let k = i; k < Math.min(data.length, i + win); k++) m = Math.max(m, Math.abs(data[k]), other ? Math.abs(other[k]) : 0)
    env.push(m)
  }
  const peak = Math.max(...env) || 1
  // onsets: the level jumps well above where it was a moment ago
  const onsets = []
  const gap = Math.round(0.22 / 0.005) // steps are at least this far apart
  for (let i = 4; i < env.length; i++) {
    const before = Math.max(...env.slice(Math.max(0, i - 8), i - 1))
    if (env[i] > peak * 0.05 && env[i] > before * 2 && (!onsets.length || i - onsets[onsets.length - 1] > gap)) onsets.push(i)
  }
  const cuts = []
  onsets.forEach((o, n) => {
    const start = Math.max(0, (o - 2) * win)
    const next = n + 1 < onsets.length ? onsets[n + 1] * win - Math.round(rate * 0.02) : data.length
    const end = Math.min(next, start + Math.round(rate * 0.45))
    const len = end - start
    if (len < rate * 0.06) return
    let top = 0
    for (let k = start; k < end; k++) top = Math.max(top, Math.abs(data[k]))
    // start just before the heel (the first moment at half the step's peak),
    // so the impact lands on the footfall, not a rustle before it
    let heel = start
    while (heel < end && Math.abs(data[heel]) < top * 0.5) heel++
    const from = Math.max(start, heel - Math.round(rate * 0.008))
    cuts.push({ start: from, len: end - from, top })
  })
  // keep the steps near the usual loudness: not faint rustles, not a loud bang or other noise
  const tops = cuts.map((c) => c.top).sort((a, b) => a - b)
  const median = tops[Math.floor(tops.length / 2)] || 0
  const steps = []
  for (const { start, len, top } of cuts) {
    if (top < median * 0.35 || top > median * 3) continue
    const step = new AudioBuffer({ length: len, numberOfChannels: 1, sampleRate: rate })
    const out = step.getChannelData(0)
    const fadeIn = Math.round(rate * 0.003)
    const fadeOut = Math.round(len * 0.35)
    for (let k = 0; k < len; k++) {
      const v = other ? (data[start + k] + other[start + k]) / 2 : data[start + k]
      const fi = Math.min(1, k / fadeIn)
      const fo = Math.min(1, (len - k) / fadeOut)
      out[k] = (v / top) * 0.9 * fi * fo
    }
    steps.push(step)
  }
  return steps
}

/** Single footsteps for a surface ('grass' | 'wood' | 'concrete'), [] if there is no recording. */
export async function loadSteps(surface) {
  const files = await footstepFiles()
  const file = files[surface]
  if (!file) return []
  if (!stepCache.has(file)) {
    const p = loadMusic(file).then(sliceSteps)
    stepCache.set(file, p)
    p.catch(() => stepCache.delete(file))
  }
  return stepCache.get(file)
}

// ---------- explore: live sound while the user walks the character round ----------
// The place's ambience as a seamless loop (rendered once, then looped live), the
// river on its own loop so it can swell near the water, and footsteps in time
// with his legs.
const LOOP_XF = 3 // seconds crossfaded at the seam

function loopable(buf, seconds) {
  const n = Math.round(seconds * RATE)
  const xf = Math.round(LOOP_XF * RATE)
  const out = new AudioBuffer({ length: n, numberOfChannels: buf.numberOfChannels, sampleRate: RATE })
  for (let c = 0; c < buf.numberOfChannels; c++) {
    const a = buf.getChannelData(c)
    const o = out.getChannelData(c)
    o.set(a.subarray(0, n))
    // the start fades in under the tail that runs past the loop's end: equal power
    for (let i = 0; i < xf; i++) {
      const w = i / xf
      o[i] = a[i] * Math.sqrt(w) + a[n + i] * Math.sqrt(1 - w)
    }
  }
  return out
}

export async function buildAmbience({ night = true, daytime = false, water = null, seconds = 40 } = {}) {
  const len = seconds + LOOP_XF
  const make = async (part) => {
    const ctx = new OfflineAudioContext(2, Math.ceil(len * RATE), RATE)
    const r = rng(2024)
    const noise = noiseBuffer(ctx, 4, 7)
    const amb = ctx.createGain()
    amb.connect(ctx.destination)
    if (part === 'water') waterBed(ctx, amb, water, 0, len, r)
    else if (night) {
      crickets(ctx, amb, 0, len, r)
      kuliglig(ctx, amb, noise, 0, len, r)
      breeze(ctx, amb, noise, 0, len, r)
      frogs(ctx, amb, 0, len, r)
      owl(ctx, amb, 6, -0.6)
      owl(ctx, amb, 27, 0.5)
      tuko(ctx, amb, noise, 17, r, 5)
    } else if (daytime) {
      kuliglig(ctx, amb, noise, 0, len, r)
      breeze(ctx, amb, noise, 0, len, r)
    }
    return loopable(await ctx.startRendering(), seconds)
  }
  return { bed: night || daytime ? await make('bed') : null, water: water ? await make('water') : null }
}

export class ExploreSound {
  // player: the LivePlayer, whose context and output (and mute) are shared
  constructor(player) {
    this.player = player
    this.loops = []
    this.waterGain = null
    this.steps = null
    this.phase = 0
    this.last = -1
    this.r = rng(77)
    this.noise = null
  }
  start({ bed, water, steps }) {
    this.stop()
    const ctx = this.player.ensure()
    this.noise ??= noiseBuffer(ctx, 4, 7)
    const loop = (buf, gain) => {
      const s = ctx.createBufferSource()
      s.buffer = buf
      s.loop = true
      const g = ctx.createGain()
      g.gain.value = 0
      g.gain.setTargetAtTime(gain, ctx.currentTime, 0.6) // fade in
      s.connect(g).connect(this.player.out)
      s.start()
      this.loops.push(s)
      return g
    }
    if (bed) loop(bed, 1)
    this.waterGain = water ? loop(water, 0) : null
    this.steps = steps?.length ? steps : null
    this.phase = 0.7
  }
  // every frame: is he moving / running, and how loud the river is where he stands (0..1+)
  update(dt, { moving, running, water = 0 }) {
    const ctx = this.player.ctx
    if (!ctx || !this.loops.length) return
    this.waterGain?.gain.setTargetAtTime(water, ctx.currentTime, 0.4)
    if (!moving) {
      this.phase = 0.7 // the first footfall comes soon after he sets off
      return
    }
    this.phase += dt * (STRIDE[running ? 'run' : 'walk'] || 2) * 2 // two footfalls a stride
    if (this.phase < 1) return
    this.phase -= 1
    this.footfall(running)
  }
  footfall(run) {
    const ctx = this.player.ctx
    const t = ctx.currentTime + 0.01
    const pan = (this.last = (this.last + 1) % 2) ? -0.08 : 0.08
    const gain = run ? 0.5 : 0.32
    if (!this.steps) return footstep(ctx, this.player.out, this.noise, t, this.r, { gain, run, pan })
    const buf = this.steps[Math.floor(this.r() * this.steps.length)]
    const rate = (run ? 1.06 : 0.97) + this.r() * 0.08
    const room = 0.5 / (STRIDE[run ? 'run' : 'walk'] || 2)
    const dur = Math.min(buf.duration / rate, room * 0.95)
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = rate
    const g = ctx.createGain()
    const peak = gain * (run ? 1.5 : 1.3) * (0.85 + this.r() * 0.3)
    g.gain.setValueAtTime(peak, t)
    g.gain.setValueAtTime(peak, t + dur * 0.55)
    g.gain.linearRampToValueAtTime(0, t + dur)
    chain(src, g, panner(ctx, pan), this.player.out)
    src.start(t)
    src.stop(t + dur + 0.01)
  }
  stop() {
    const ctx = this.player.ctx
    for (const s of this.loops) {
      try {
        s.stop(ctx ? ctx.currentTime + 0.05 : 0)
      } catch {
        // already stopped
      }
    }
    this.loops = []
    this.waterGain = null
  }
}
