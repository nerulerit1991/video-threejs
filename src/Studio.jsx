import { useEffect, useRef, useState } from 'react'
import { createStage, BACKDROPS } from './chibi/stage.js'
import { PRESETS, DEFAULT_PRESET, HAT_STYLES, HAT_LABELS, TOP_STYLES, TOP_LABELS, HAIR_CUTS, HAIR_CUT_LABELS, HAIR_COLORS } from './chibi/presets.js'
import { ACTIONS, CAMERAS, CAMERA_MOVES, FACINGS, LIGHTS, GRADES, totalSeconds } from './chibi/animate.js'
import { EXPRESSIONS } from './chibi/face.js'
import { buildSoundtrack, encodeWav, LivePlayer, shotStarts } from './audio/soundtrack.js'
import { LANGS, VOICES, MOODS, PAUSES, SAMPLE_SCRIPT, LINE_DELAY, speakLine, narrationStatus, defaultVoice, isVoice } from './audio/narration.js'
import Notes from './Notes.jsx'
import './studio.css'

const DEFAULT_SHOTS = [
  { action: 'idle', expression: 'grumpy', facing: 'front', camera: 'full', talk: false, seconds: 2.5 },
  { action: 'walk', expression: 'grumpy', facing: 'side', camera: 'full', talk: false, seconds: 3.5 },
  { action: 'run', expression: 'surprised', facing: 'three', camera: 'wide', talk: false, seconds: 3 },
  { action: 'idle', expression: 'grumpy', facing: 'front', camera: 'close', talk: true, seconds: 4 },
  { action: 'wave', expression: 'happy', facing: 'front', camera: 'full', talk: false, seconds: 2.5 },
].map((s, i) => ({ ...s, narration: { ...SAMPLE_SCRIPT[i] } }))

const DEFAULT_SOUND = {
  lang: 'tl',
  voice: { tl: defaultVoice('tl'), en: defaultVoice('en') },
  mood: 'story',
  pause: 'normal',
  narrator: true,
  effects: true,
}

const SIZES = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  'Vertical 1080×1920': [1080, 1920],
  'Square 1080': [1080, 1080],
}

const STORAGE_KEY = 'chibi-shots-v1'
const LOOK_KEY = 'chibi-look-v11'

const EDITABLE = ['hat', 'hatColor', 'topStyle', 'hairCut', 'glasses', 'skin', 'hair', 'eyes', 'top', 'bottom', 'shoes']
const pick = (c) => Object.fromEntries(EDITABLE.filter((k) => k in c).map((k) => [k, c[k]]))

// Old saves may name a voice this app no longer has (an offline or Azure voice).
function validSound(sound) {
  const voice = { ...sound.voice }
  for (const lang of Object.keys(VOICES)) if (!isVoice(lang, voice[lang])) voice[lang] = defaultVoice(lang)
  return {
    ...sound,
    voice,
    mood: sound.mood in MOODS ? sound.mood : DEFAULT_SOUND.mood,
    pause: sound.pause in PAUSES ? sound.pause : DEFAULT_SOUND.pause,
  }
}

function loadLook() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY))
    // only colors and accessories can change; the character itself is fixed
    if (saved?.character)
      return {
        dof: 0.5,
        ...saved,
        sound: validSound({ ...DEFAULT_SOUND, ...saved.sound }),
        character: { ...PRESETS[DEFAULT_PRESET], ...pick(saved.character) },
      }
  } catch {
    // Ignore bad saved data.
  }
  return { character: { ...PRESETS[DEFAULT_PRESET] }, backdrop: 'filipino night', ao: true, dof: 0.5, sound: { ...DEFAULT_SOUND } }
}

function loadShots() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY))
    // older saved shots have no narration yet: give them the sample script
    if (Array.isArray(saved) && saved.length) return saved.map((s, i) => (s.narration ? s : { ...s, narration: { ...(SAMPLE_SCRIPT[i] || { tl: '', en: '' }) } }))
  } catch {
    // Ignore bad saved data.
  }
  return DEFAULT_SHOTS
}

export default function Studio() {
  const mountRef = useRef(null)
  const stageRef = useRef(null)
  const [shots, setShots] = useState(loadShots)
  const shotsRef = useRef(shots)
  const [playing, setPlaying] = useState(true)
  const playingRef = useRef(true)
  const timeRef = useRef(0)
  const [time, setTime] = useState(0)
  // index of the still shot whose camera and character start are being placed
  const [placingIdx, setPlacingIdx] = useState(null)
  const placingRef = useRef(null)
  const [placeMode, setPlaceMode] = useState('character') // what a drag or the arrow keys move
  const [outline, setOutline] = useState(0.014) // ink line, like a sticker
  const [look, setLook] = useState(loadLook)
  const lookRef = useRef(look)
  const [freeCam, setFreeCam] = useState(false)
  const [size, setSize] = useState('720p')
  const [fps, setFps] = useState(30)
  const [render, setRender] = useState({ state: 'idle', progress: 0, url: '', error: '' })
  const renderingRef = useRef(false)
  const total = totalSeconds(shots)
  const playerRef = useRef(null)
  playerRef.current ??= new LivePlayer()
  const soundtrackRef = useRef(null) // { key, promise }
  const [soundState, setSoundState] = useState({ state: 'idle', message: '' })
  const [voiceReady, setVoiceReady] = useState(null)

  useEffect(() => {
    shotsRef.current = shots
    localStorage.setItem(STORAGE_KEY, JSON.stringify(shots))
  }, [shots])

  useEffect(() => {
    playingRef.current = playing
  }, [playing])

  useEffect(() => {
    stageRef.current?.setOutline(outline)
  }, [outline])

  // Rebuild the character when its look changes; backdrop and AO are cheap.
  const builtRef = useRef(null)
  useEffect(() => {
    lookRef.current = look
    localStorage.setItem(LOOK_KEY, JSON.stringify(look))
    const stage = stageRef.current
    if (!stage) return
    const key = JSON.stringify(look.character)
    if (builtRef.current !== key) {
      builtRef.current = key
      stage.setCharacter(look.character)
    }
    stage.setBackdrop(look.backdrop)
    stage.setAO(look.ao)
    stage.setDOF(look.dof)
  }, [look])

  useEffect(() => {
    stageRef.current?.setFreeCamera(freeCam)
  }, [freeCam])

  useEffect(() => {
    narrationStatus().then((st) => setVoiceReady(st ? Boolean(st.tl && st.en) : null))
  }, [])

  // Narrator lines + sound effects, mixed into one soundtrack (rebuilt when the shots or settings change).
  const sound = look.sound || DEFAULT_SOUND
  const soundKey = JSON.stringify([shots, sound, look.backdrop])
  function getSoundtrack() {
    if (soundtrackRef.current?.key === soundKey) return soundtrackRef.current.promise
    const snapShots = shots
    const snapSound = sound
    const night = look.backdrop === 'filipino night'
    const promise = (async () => {
      const { starts } = shotStarts(snapShots)
      const lines = []
      const problems = []
      if (snapSound.narrator) {
        const lang = snapSound.lang
        const voice = snapSound.voice[lang]
        await Promise.all(snapShots.map(async (s, i) => {
          const text = s.narration?.[lang]?.trim()
          if (!text) return
          const room = Math.max(0.5, (Number(s.seconds) || 0) - LINE_DELAY - 0.15)
          try {
            const buffer = await speakLine(lang, voice, text, room, snapSound.mood, snapSound.pause)
            lines.push({ t: starts[i] + LINE_DELAY, buffer })
            if (buffer.duration > room + 0.3) problems.push(`Shot ${i + 1}: the line is ${buffer.duration.toFixed(1)}s, longer than the shot.`)
          } catch (error) {
            problems.push(error.message)
          }
        }))
      }
      const buffer = await buildSoundtrack(snapShots, lines, { night, effects: snapSound.effects })
      return { buffer, problems: [...new Set(problems)] }
    })()
    soundtrackRef.current = { key: soundKey, promise }
    return promise
  }
  useEffect(() => {
    let cancelled = false
    setSoundState({ state: 'building', message: '' })
    const id = setTimeout(() => {
      getSoundtrack()
        .then(({ buffer, problems }) => {
          if (cancelled) return
          playerRef.current.setBuffer(buffer)
          setSoundState({ state: problems.length ? 'warn' : 'ready', message: problems.join(' ') })
        })
        .catch((error) => !cancelled && setSoundState({ state: 'error', message: error.message }))
    }, 500)
    return () => {
      cancelled = true
      clearTimeout(id)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [soundKey])

  // Browsers only allow sound after a click: wake the audio on the first one.
  useEffect(() => {
    const wake = () => playerRef.current.ensure()
    window.addEventListener('pointerdown', wake)
    return () => window.removeEventListener('pointerdown', wake)
  }, [])

  // Set up the 3D stage once.
  useEffect(() => {
    const mount = mountRef.current
    const stage = createStage(mount)
    stageRef.current = stage
    window.__chibi = stage // handy for debugging in the console
    const l = lookRef.current
    builtRef.current = JSON.stringify(l.character)
    stage.setCharacter(l.character)
    stage.setBackdrop(l.backdrop)
    stage.setAO(l.ao)
    stage.setDOF(l.dof)

    const fit = () => {
      if (renderingRef.current) return
      const [w, h] = SIZES[sizeRef.current] || SIZES['720p']
      const box = mount.getBoundingClientRect()
      // Letterbox the preview to the output aspect so it shows exactly what renders.
      const scale = Math.min(box.width / w, box.height / h)
      const cw = Math.max(1, Math.floor(w * scale))
      const ch = Math.max(1, Math.floor(h * scale))
      stage.renderer.domElement.style.width = cw + 'px'
      stage.renderer.domElement.style.height = ch + 'px'
      stage.setSize(cw, ch, Math.min(window.devicePixelRatio || 1, 2))
    }
    fitRef.current = fit
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(mount)

    let raf = 0
    let last = performance.now()
    let lastUi = 0
    const loop = (now) => {
      raf = requestAnimationFrame(loop)
      const dt = Math.min(0.1, (now - last) / 1000)
      last = now
      if (renderingRef.current) return
      const length = totalSeconds(shotsRef.current)
      if (playingRef.current) timeRef.current = (timeRef.current + dt) % length
      // while placing, show that shot as it starts (as a cut, so nothing blends in)
      const pi = placingRef.current
      const list = pi == null ? shotsRef.current : shotsRef.current.map((s, k) => (k === pi ? { ...s, cut: true } : s))
      stage.setTime(list, timeRef.current)
      stage.render()
      playerRef.current.sync(timeRef.current, playingRef.current)
      if (now - lastUi > 100) {
        lastUi = now
        setTime(timeRef.current)
      }
    }
    raf = requestAnimationFrame(loop)

    return () => {
      cancelAnimationFrame(raf)
      playerRef.current.stop()
      observer.disconnect()
      stage.dispose()
      stageRef.current = null
    }
  }, [])

  const sizeRef = useRef(size)
  const fitRef = useRef(() => {})
  useEffect(() => {
    sizeRef.current = size
    fitRef.current()
  }, [size])

  const setSound = (patch) => setLook((l) => ({ ...l, sound: { ...(l.sound || DEFAULT_SOUND), ...patch } }))
  const updateShot = (i, patch) => setShots((list) => list.map((s, k) => (k === i ? { ...s, ...patch } : s)))
  const removeShot = (i) => setShots((list) => (list.length > 1 ? list.filter((_, k) => k !== i) : list))
  const moveShot = (i, d) =>
    setShots((list) => {
      const j = i + d
      if (j < 0 || j >= list.length) return list
      const next = [...list]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const setChar = (patch) => setLook((l) => ({ ...l, character: { ...l.character, ...patch } }))
  const addShot = () => setShots((list) => [...list, { ...list[list.length - 1] }])

  const seek = (t) => {
    timeRef.current = t
    setTime(t)
  }

  const jumpToShot = (i) => seek(totalSeconds(shots.slice(0, i)) + 0.01)

  // Still camera: pause on the shot's first frame, drag the view and the character.
  function startPlacing(i) {
    if (placingIdx != null) finishPlacing()
    setPlaying(false)
    seek(totalSeconds(shots.slice(0, i)) + 0.001)
    placingRef.current = i
    setPlacingIdx(i)
    stageRef.current?.startPlacing({ view: shots[i].view, start: shots[i].start, mode: placeMode, onStart: (start) => updateShot(i, { start }) })
  }
  // play: start playing that shot from its beginning, to see the result at once
  function choosePlaceMode(mode) {
    setPlaceMode(mode)
    stageRef.current?.setPlaceMode(mode)
  }
  function resetStart(i) {
    updateShot(i, { start: [0, 0] })
    if (placingRef.current === i) stageRef.current?.setPlaceStart([0, 0])
  }
  function finishPlacing({ play = false } = {}) {
    const i = placingRef.current
    if (i == null) return false
    const view = stageRef.current?.stopPlacing()
    placingRef.current = null
    setPlacingIdx(null)
    if (view) updateShot(i, { view })
    if (play) {
      seek(totalSeconds(shotsRef.current.slice(0, i)) + 0.001)
      playerRef.current.ensure()
      setPlaying(true)
    }
    return true
  }

  // Upload one frame; retry network hiccups (the server ignores frames it already has).
  async function sendFrame(id, index, blob) {
    for (let attempt = 0; ; attempt++) {
      try {
        const r = await fetch(`/api/render/${id}/frame?i=${index}`, { method: 'POST', body: blob })
        if (r.ok) return
        const msg = (await r.json().catch(() => ({}))).message || `Frame ${index} failed (${r.status}).`
        if (r.status < 500 || attempt >= 4) throw new Error(msg)
      } catch (err) {
        if (attempt >= 4 || !(err instanceof TypeError)) throw err
      }
      await new Promise((resolve) => setTimeout(resolve, 400 * 2 ** attempt))
    }
  }

  async function renderVideo() {
    const stage = stageRef.current
    if (!stage || renderingRef.current) return
    const [width, height] = SIZES[size]
    const frames = Math.round(total * fps)
    finishPlacing()
    renderingRef.current = true
    playerRef.current.stop()
    setRender({ state: 'rendering', progress: 0, url: '', error: '' })

    // Render at 2× and let ffmpeg scale down: smoother edges than MSAA alone.
    const ss = width * height > 1920 * 1080 ? 1 : 2
    stage.setSize(width * ss, height * ss, 1)

    try {
      await stage.chibi.ready // the sculpted head builds in the background
      const start = await fetch('/api/render/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ width, height, fps, frames }),
      })
      const info = await start.json()
      if (!start.ok) throw new Error(info.message || 'Could not start the render.')

      const canvas = stage.renderer.domElement
      let pending = null
      for (let i = 0; i < frames; i++) {
        stage.setTime(shotsRef.current, i / fps, { moveCamera: 'force' })
        stage.render()
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        // Send the previous frame while this one is encoded; keep order.
        if (pending) await pending
        pending = sendFrame(info.id, i, blob)
        if (i % 5 === 0) setRender((r) => ({ ...r, progress: i / frames }))
      }
      if (pending) await pending

      const { buffer } = await getSoundtrack()
      if (buffer && (sound.narrator || sound.effects)) {
        const up = await fetch(`/api/render/${info.id}/audio`, { method: 'POST', body: encodeWav(buffer) })
        if (!up.ok) throw new Error((await up.json().catch(() => ({}))).message || 'Could not add the sound.')
      }

      const done = await fetch(`/api/render/${info.id}/finish`, { method: 'POST' })
      const result = await done.json()
      if (!done.ok) throw new Error(result.message || 'ffmpeg could not finish the video.')
      setRender({ state: 'done', progress: 1, url: result.url, error: '', file: result.file })
    } catch (error) {
      setRender({ state: 'error', progress: 0, url: '', error: error.message })
    } finally {
      renderingRef.current = false
      fitRef.current()
    }
  }

  const rendering = render.state === 'rendering'

  return (
    <div className="studio">
      <main className="stage" ref={mountRef}>
        {placingIdx != null && (
          <div className="place-bar">
            <b>Placing shot {placingIdx + 1}</b>
            <div className="place-mode" role="group" aria-label="What to move">
              {['character', 'view'].map((m) => (
                <button key={m} className={placeMode === m ? 'on' : ''} onClick={() => choosePlaceMode(m)}>
                  {m === 'character' ? '🧍 Character' : '🎥 View'}
                </button>
              ))}
            </div>
            <span className="place-hint">
              {placeMode === 'character'
                ? 'Drag anywhere to slide the character · arrow keys nudge (Shift = bigger)'
                : 'Left-drag turns · right-drag slides · wheel zooms · arrow keys slide'}
            </span>
            <button className="place-done" onClick={() => finishPlacing({ play: true })}>✓ Done &amp; play</button>
          </div>
        )}
        {rendering && (
          <div className="render-overlay">
            Rendering… {Math.round(render.progress * 100)}%
          </div>
        )}
      </main>

      <aside className="panel">
        <header>
          <h1>Chibi Studio</h1>
          <p>Free, local 3D. Build shots, then render an MP4 on this PC.</p>
        </header>

        <section className="transport">
          <button onClick={() => { if (finishPlacing({ play: true })) return; playerRef.current.ensure(); setPlaying((p) => !p) }} disabled={rendering}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <input
            type="range"
            min={0}
            max={total}
            step={0.01}
            value={Math.min(time, total)}
            onChange={(e) => seek(Number(e.target.value))}
            disabled={rendering}
          />
          <span className="time">
            {time.toFixed(1)} / {total.toFixed(1)}s
          </span>
        </section>

        <section className="shots">
          <h2>Shots</h2>
          {shots.map((s, i) => (
            <div className="shot" key={i}>
              <div className="shot-head">
                <button className="link" onClick={() => jumpToShot(i)} title="Jump here">
                  {i + 1}
                </button>
                <label>
                  <input
                    type="number"
                    min={0.5}
                    max={60}
                    step={0.5}
                    value={s.seconds}
                    onChange={(e) => updateShot(i, { seconds: Number(e.target.value) })}
                  />
                  s
                </label>
                <label className="check">
                  <input type="checkbox" checked={!!s.talk} onChange={(e) => updateShot(i, { talk: e.target.checked })} />
                  talk
                </label>
                {i > 0 && (
                  <label className="check" title="Start this shot at once, with no transition from the last one">
                    <input type="checkbox" checked={!!s.cut} onChange={(e) => updateShot(i, { cut: e.target.checked })} />
                    cut
                  </label>
                )}
                <span className="spacer" />
                <button className="icon" onClick={() => moveShot(i, -1)} title="Move up">↑</button>
                <button className="icon" onClick={() => moveShot(i, 1)} title="Move down">↓</button>
                <button className="icon" onClick={() => removeShot(i)} title="Delete">×</button>
              </div>
              <div className="shot-grid">
                <Select label="Action" value={s.action} options={ACTIONS} onChange={(v) => updateShot(i, { action: v })} />
                <Select label="Face" value={s.expression} options={Object.keys(EXPRESSIONS)} onChange={(v) => updateShot(i, { expression: v })} />
                <Select label="Facing" value={s.facing} options={Object.keys(FACINGS)} onChange={(v) => updateShot(i, { facing: v })} />
                <Select label="Camera" value={s.camera} options={CAMERAS} onChange={(v) => updateShot(i, { camera: v })} />
                <Select label="Camera effect" value={s.move || 'none'} options={CAMERA_MOVES} onChange={(v) => updateShot(i, { move: v })} />
                <Select label="Light" value={s.light || 'normal'} options={Object.keys(LIGHTS)} onChange={(v) => updateShot(i, { light: v })} />
                <Select label="Grade" value={s.grade || 'none'} options={GRADES} onChange={(v) => updateShot(i, { grade: v })} />
              </div>
              {s.camera === 'still' && (
                <div className={'still-place' + (placingIdx === i ? ' on' : '')}>
                  {placingIdx === i ? (
                    <>
                      <p>
                        Pick <b>Character</b> or <b>View</b> on the bar over the picture, then drag or use the arrow keys
                        (Shift for bigger steps).
                      </p>
                      <div className="still-buttons">
                        <button onClick={() => finishPlacing({ play: true })}>✓ Done &amp; play</button>
                        <button className="ghost" onClick={() => resetStart(i)}>Reset start</button>
                      </div>
                    </>
                  ) : (
                    <div className="still-buttons">
                      <button onClick={() => startPlacing(i)} disabled={rendering}>📍 Place camera & character</button>
                      {(s.view || s.start) && (
                        <button className="ghost" onClick={() => updateShot(i, { view: undefined, start: undefined })}>Reset</button>
                      )}
                      <span className="still-note">{s.view ? 'Placed' : 'Not placed yet: framed where it starts'}</span>
                    </div>
                  )}
                </div>
              )}
              <label className="line">
                <span>Narrator ({LANGS[sound.lang]})</span>
                <textarea
                  rows={2}
                  value={s.narration?.[sound.lang] || ''}
                  placeholder="(no line)"
                  onChange={(e) => updateShot(i, { narration: { ...s.narration, [sound.lang]: e.target.value } })}
                />
              </label>
            </div>
          ))}
          <div className="row">
            <button onClick={addShot}>+ Add shot</button>
            <button className="ghost" onClick={() => setShots(DEFAULT_SHOTS)}>Reset</button>
            <button className="ghost" onClick={() => setShots((list) => list.map((s, i) => ({ ...s, narration: { ...(SAMPLE_SCRIPT[i] || { tl: '', en: '' }) } })))}>
              Sample script
            </button>
          </div>
        </section>

        <section>
          <h2>Narrator & sound</h2>
          <div className="shot-grid">
            <label className="select">
              <span>Language</span>
              <select value={sound.lang} onChange={(e) => setSound({ lang: e.target.value })}>
                {Object.entries(LANGS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Voice</span>
              <select value={sound.voice[sound.lang]} onChange={(e) => setSound({ voice: { ...sound.voice, [sound.lang]: e.target.value } })}>
                {VOICES[sound.lang].map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="shot-grid">
            <label className="select">
              <span>Emotion</span>
              <select value={sound.mood || 'story'} onChange={(e) => setSound({ mood: e.target.value })}>
                {Object.entries(MOODS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Pauses</span>
              <select value={sound.pause || 'normal'} onChange={(e) => setSound({ pause: e.target.value })}>
                {Object.entries(PAUSES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={sound.narrator} onChange={(e) => setSound({ narrator: e.target.checked })} />
            Narrator
          </label>
          <label className="check">
            <input type="checkbox" checked={sound.effects} onChange={(e) => setSound({ effects: e.target.checked })} />
            Sound effects (footsteps{look.backdrop === 'filipino night' ? ', night insects, frogs, owl, tuko, breeze' : ''})
          </label>
          {voiceReady === false && (
            <p className="error">
              The narrator voices are not ready. Start the studio with npm run studio, then try again.
            </p>
          )}
          <small className="sound-status">
            {soundState.state === 'building' && 'Preparing sound…'}
            {soundState.state === 'ready' && 'Sound ready. Click Play if you hear nothing (browsers need a click first).'}
            {soundState.state === 'warn' && soundState.message}
            {soundState.state === 'error' && `Sound failed: ${soundState.message}`}
          </small>
        </section>

        <section>
          <h2>Character</h2>
          <div className="shot-grid">
            <label className="select">
              <span>Hat</span>
              <select value={look.character.hat || 'none'} onChange={(e) => setChar({ hat: e.target.value })}>
                {HAT_STYLES.map((c) => (
                  <option key={c} value={c}>{HAT_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Clothes</span>
              <select value={look.character.topStyle || 'sweater'} onChange={(e) => setChar({ topStyle: e.target.value })}>
                {TOP_STYLES.map((c) => (
                  <option key={c} value={c}>{TOP_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Hair style</span>
              <select value={look.character.hairCut || 'messy'} onChange={(e) => setChar({ hairCut: e.target.value })}>
                {HAIR_CUTS.map((c) => (
                  <option key={c} value={c}>{HAIR_CUT_LABELS[c]}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="hair-colors">
            <span>Hair color</span>
            {Object.entries(HAIR_COLORS).map(([name, c]) => (
              <button
                key={name}
                className={look.character.hair === c ? 'chip on' : 'chip'}
                style={{ '--c': c }}
                title={name}
                aria-label={`Hair color ${name}`}
                onClick={() => setChar({ hair: c })}
              >
                <i />
                {name}
              </button>
            ))}
          </div>
          <div className="swatches">
            {[['skin', 'Skin'], ['hair', 'Hair'], ['eyes', 'Eyes'], ['hatColor', 'Cap'], ['top', 'Top'], ['bottom', 'Bottom'], ['shoes', 'Shoes']].map(([k, label]) => (
              <label key={k} className="swatch">
                <input type="color" value={look.character[k]} onChange={(e) => setChar({ [k]: e.target.value })} />
                {label}
              </label>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={!!look.character.glasses} onChange={(e) => setChar({ glasses: e.target.checked })} />
            Glasses
          </label>
        </section>

        <section>
          <h2>Look</h2>
          <div className="shot-grid">
            <Select label="Backdrop" value={look.backdrop} options={Object.keys(BACKDROPS)} onChange={(v) => setLook((l) => ({ ...l, backdrop: v }))} />
          </div>
          <label className="check">
            <input type="checkbox" checked={look.ao} onChange={(e) => setLook((l) => ({ ...l, ao: e.target.checked }))} />
            Soft contact shadows (AO)
          </label>
          <label className="slider">
            Background blur
            <input type="range" min={0} max={1} step={0.05} value={look.dof} onChange={(e) => setLook((l) => ({ ...l, dof: Number(e.target.value) }))} />
            <span className="slider-value">{look.dof > 0 ? Math.round(look.dof * 100) + '%' : 'off'}</span>
          </label>
          <label className="slider">
            Outline
            <input type="range" min={0} max={0.04} step={0.002} value={outline} onChange={(e) => setOutline(Number(e.target.value))} />
          </label>
          <label className="check">
            <input type="checkbox" checked={freeCam} onChange={(e) => setFreeCam(e.target.checked)} />
            Free camera (drag to orbit; preview only, renders use the shot cameras)
          </label>
        </section>

        <section>
          <h2>Render</h2>
          <div className="shot-grid">
            <Select label="Size" value={size} options={Object.keys(SIZES)} onChange={setSize} />
            <Select label="FPS" value={String(fps)} options={['24', '30', '60']} onChange={(v) => setFps(Number(v))} />
          </div>
          <button className="primary" onClick={renderVideo} disabled={rendering}>
            {rendering ? `Rendering ${Math.round(render.progress * 100)}%` : `Render MP4 (${total.toFixed(1)}s)`}
          </button>
          {rendering && <progress value={render.progress} max={1} />}
          {render.state === 'error' && <p className="error">{render.error}</p>}
          {render.state === 'done' && (
            <div className="result">
              <video src={render.url} controls loop />
              <a href={render.url} download={render.file}>Download {render.file}</a>
              <small>Saved in video-threejs/renders/</small>
            </div>
          )}
        </section>
      </aside>
      <Notes />
    </div>
  )
}

function Select({ label, value, options, onChange }) {
  return (
    <label className="select">
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  )
}
