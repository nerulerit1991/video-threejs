import { useEffect, useRef, useState } from 'react'
import { createStage, BACKDROPS } from './chibi/stage.js'
import { SUN_CITY_CREDIT } from './chibi/modelCity.js'
import { planShots } from './planShots.js'
import { PRESETS, DEFAULT_PRESET, HAT_STYLES, HAT_LABELS, TOP_STYLES, TOP_LABELS, HAIR_CUTS, HAIR_CUT_LABELS, HAIR_COLORS } from './chibi/presets.js'
import { ACTIONS, CAMERAS, CAMERA_MOVES, FACINGS, LIGHTS, GRADES, DEFAULT_GRADE, totalSeconds } from './chibi/animate.js'
import { EXPRESSIONS } from './chibi/face.js'
import { buildSoundtrack, encodeWav, LivePlayer, shotStarts, musicTracks, loadMusic, loadSteps } from './audio/soundtrack.js'
import { LANGS, VOICES, MOODS, PAUSES, SAMPLE_SCRIPT, LINE_DELAY, speakLine, narrationStatus, defaultVoice, isVoice } from './audio/narration.js'
import Notes from './Notes.jsx'
import { drawOverlay, spokenLine, captionsFor, DEFAULT_NAME } from './overlay.js'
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
  subtitles: true,
  effects: true,
}

const SIZES = {
  '720p': [1280, 720],
  '1080p': [1920, 1080],
  'Vertical 1080×1920': [1080, 1920],
  'Square 1080': [1080, 1080],
}

// What the stage shows while the shot list is empty.
const EMPTY_VIEW = [{ action: 'idle', expression: 'neutral', facing: 'front', camera: 'full', seconds: 1 }]
const NEW_SHOT = { action: 'idle', expression: 'neutral', facing: 'front', camera: 'full', grade: DEFAULT_GRADE, talk: false, seconds: 3, narration: { tl: '', en: '' } }

const STORAGE_KEY = 'chibi-shots-v1'
const EPISODE_KEY = 'chibi-episode-prompt'
const LOOK_KEY = 'chibi-look-v11'

const EDITABLE = ['hat', 'hatColor', 'topStyle', 'hairCut', 'glasses', 'skin', 'hair', 'eyes', 'top', 'bottom', 'shoes']
const pick = (c) => Object.fromEntries(EDITABLE.filter((k) => k in c).map((k) => [k, c[k]]))

// Old saves may name a voice this app no longer has (an offline or Azure voice).
// The camera's side round the character (a shot's orbit, in degrees).
const ORBIT_NAMES = { usual: 0, '45° left': 45, '45° right': -45, 'his left': 90, 'his right': -90, 'behind left': 135, 'behind right': -135, behind: 180 }
const orbitName = (deg) => Object.keys(ORBIT_NAMES).find((k) => ORBIT_NAMES[k] === (Number(deg) || 0)) || 'usual'

// 0:07 style time for the player bar
const clock = (t) => {
  const s = Math.max(0, Math.floor(t + 1e-6))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
// which shot is on at time t
function shotAt(shots, t) {
  const { starts } = shotStarts(shots)
  let i = 0
  while (i + 1 < starts.length && starts[i + 1] <= t) i++
  return i
}

// What each backdrop's floor sounds like under his feet (recordings in sound/).
// The plain colour backdrops are a studio floor: wood.
const SURFACES = {
  'filipino night': 'grass',
  'school classroom': 'wood',
  'school corridor': 'concrete',
  'school campus': 'grass',
  street: 'concrete',
  neighbourhood: 'concrete',
  'sun city strip': 'concrete',
}
const surfaceOf = (backdrop) => SURFACES[backdrop] || 'wood'

// What the overlay needs from the look: language, subtitles on/off, his name.
const overlayOptions = (look) => ({
  lang: look.sound?.lang || 'tl',
  subtitles: look.sound?.subtitles !== false,
  name: look.name || DEFAULT_NAME,
  gender: look.gender || 'male',
})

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
    if (Array.isArray(saved)) return saved.map((s, i) => (s.narration ? s : { ...s, narration: { ...(SAMPLE_SCRIPT[i] || { tl: '', en: '' }) } }))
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
  const barShownRef = useRef(true) // subtitles move up while the player bar is on screen
  const [picBox, setPicBox] = useState(null) // where the picture sits in the stage
  playerRef.current ??= new LivePlayer()
  const soundtrackRef = useRef(null) // { key, promise }
  const captionsRef = useRef(null) // subtitle pieces timed to the narrator voice
  const [soundState, setSoundState] = useState({ state: 'idle', message: '' })
  const [voiceReady, setVoiceReady] = useState(null)
  // Episode prompt: describe the episode, Claude writes the whole shot list.
  const [episodePrompt, setEpisodePrompt] = useState(() => localStorage.getItem(EPISODE_KEY) || '')
  const [episode, setEpisode] = useState({ state: 'idle', message: '', title: '' })
  const [undoShots, setUndoShots] = useState(null) // the shot list before the last generate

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
  // a model backdrop (the cities) takes a few seconds to load: say so on the picture
  const [backdropLoading, setBackdropLoading] = useState(false)
  useEffect(() => {
    const stage = stageRef.current
    if (!stage) return
    let live = true
    let shown = false
    const id = setTimeout(() => {
      shown = true
      if (live) setBackdropLoading(true)
    }, 150)
    stage.backdropReady().finally(() => {
      clearTimeout(id)
      if (live && shown) setBackdropLoading(false)
    })
    return () => {
      live = false
      clearTimeout(id)
      setBackdropLoading(false)
    }
  }, [look.backdrop])

  useEffect(() => {
    stageRef.current?.setFreeCamera(freeCam)
  }, [freeCam])

  const [tracks, setTracks] = useState([])
  useEffect(() => {
    musicTracks().then(setTracks)
  }, [])
  useEffect(() => {
    narrationStatus().then((st) => setVoiceReady(st ? Boolean(st.tl && st.en) : null))
  }, [])

  // Narrator lines + sound effects, mixed into one soundtrack (rebuilt when the shots or settings change).
  const sound = look.sound || DEFAULT_SOUND
  const soundKey = JSON.stringify([shots, sound, look.backdrop, look.name, look.gender])
  function getSoundtrack() {
    if (soundtrackRef.current?.key === soundKey) return soundtrackRef.current.promise
    const snapShots = shots
    const snapSound = sound
    const snapWho = { name: look.name || DEFAULT_NAME, gender: look.gender || 'male' }
    const night = look.backdrop === 'filipino night'
    const surface = surfaceOf(look.backdrop)
    const promise = (async () => {
      const { starts } = shotStarts(snapShots)
      const lines = []
      const problems = []
      if (snapSound.narrator) {
        const lang = snapSound.lang
        const voice = snapSound.voice[lang]
        await Promise.all(snapShots.map(async (s, i) => {
          const text = spokenLine(snapShots, i, lang, snapWho) // "… Kiko said." / "he asked." / none, as fits
          if (!text) return
          const room = Math.max(0.5, (Number(s.seconds) || 0) - LINE_DELAY - 0.15)
          try {
            const buffer = await speakLine(lang, voice, text, room, snapSound.mood, snapSound.pause)
            lines.push({ t: starts[i] + LINE_DELAY, buffer, text })
            if (buffer.duration > room + 0.3) problems.push(`Shot ${i + 1}: the line is ${buffer.duration.toFixed(1)}s, longer than the shot.`)
          } catch (error) {
            problems.push(error.message)
          }
        }))
      }
      let music = null
      if (snapSound.music) {
        try {
          music = await loadMusic(snapSound.music)
        } catch (error) {
          problems.push(error.message)
        }
      }
      // footsteps: recorded steps for the floor, placed where he really walks (so the
      // backdrop's walls must be loaded: he stops at them)
      let steps = null
      if (snapSound.effects) {
        await stageRef.current?.backdropReady().catch(() => {})
        steps = await loadSteps(surface).catch(() => null)
      }
      const buffer = await buildSoundtrack(snapShots, lines, { night, effects: snapSound.effects, music, steps })
      // subtitles follow the voice: when each piece of each line is actually said
      const captions = snapSound.narrator ? lines.flatMap((l) => captionsFor(l.text, l.t, l.buffer)).sort((a, b) => a.t0 - b.t0) : null
      return { buffer, captions, problems: [...new Set(problems)] }
    })()
    soundtrackRef.current = { key: soundKey, promise }
    return promise
  }
  useEffect(() => {
    let cancelled = false
    setSoundState({ state: 'building', message: '' })
    captionsRef.current = null // until the new voice is ready, subtitles follow the shots
    const id = setTimeout(() => {
      getSoundtrack()
        .then(({ buffer, captions, problems }) => {
          if (cancelled) return
          playerRef.current.setBuffer(buffer)
          captionsRef.current = captions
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

    const overlay = document.createElement('canvas')
    overlay.className = 'stage-overlay'
    mount.appendChild(overlay)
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
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      stage.setSize(cw, ch, dpr)
      // the overlay sits exactly on the picture
      overlay.width = Math.round(cw * dpr)
      overlay.height = Math.round(ch * dpr)
      Object.assign(overlay.style, { width: cw + 'px', height: ch + 'px', left: (box.width - cw) / 2 + 'px', top: (box.height - ch) / 2 + 'px' })
      setPicBox({ left: (box.width - cw) / 2, top: (box.height - ch) / 2, width: cw, height: ch })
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
      if (playingRef.current && length > 0) timeRef.current = (timeRef.current + dt) % length
      if (!length) timeRef.current = 0
      // while placing, show that shot as it starts (as a cut, so nothing blends in)
      const pi = placingRef.current
      const list = !shotsRef.current.length ? EMPTY_VIEW : pi == null ? shotsRef.current : shotsRef.current.map((s, k) => (k === pi ? { ...s, cut: true } : s))
      stage.setTime(list, timeRef.current)
      stage.render()
      // text cards and subtitles, drawn over the picture
      const og = overlay.getContext('2d')
      og.clearRect(0, 0, overlay.width, overlay.height)
      if (shotsRef.current.length && pi == null) drawOverlay(og, overlay.width, overlay.height, shotsRef.current, timeRef.current, { ...overlayOptions(lookRef.current), captions: captionsRef.current, lift: barShownRef.current ? 46 * (overlay.width / overlay.clientWidth || 1) : 0 })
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
      overlay.remove()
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
  const removeShot = (i) => setShots((list) => list.filter((_, k) => k !== i))
  const moveShot = (i, d) =>
    setShots((list) => {
      const j = i + d
      if (j < 0 || j >= list.length) return list
      const next = [...list]
      ;[next[i], next[j]] = [next[j], next[i]]
      return next
    })
  const setChar = (patch) => setLook((l) => ({ ...l, character: { ...l.character, ...patch } }))
  const addShot = () => setShots((list) => [...list, list.length ? { ...list[list.length - 1], card: false } : { ...NEW_SHOT }])
  // A text card: a shot of just words on black, between scenes. It keeps the
  // last shot's settings underneath, so the story carries on after it.
  const addCard = () =>
    setShots((list) => [...list, { ...(list[list.length - 1] || NEW_SHOT), card: true, action: 'idle', talk: false, seconds: 3, text: { tl: '', en: '' }, narration: { tl: '', en: '' } }])
  const [clearedShots, setClearedShots] = useState(null)
  // the shot planner's last report: { changes: [text], undo: shots before | null }
  const [planNote, setPlanNote] = useState(null)
  const [checking, setChecking] = useState(false)
  const checkShots = async () => {
    finishPlacing()
    setChecking(true)
    try {
      const before = shots
      const plan = await planShots(stageRef.current, before)
      if (!plan.checked) {
        setPlanNote({ changes: ['Only the city backdrops (street, neighbourhood, sun city strip) can be checked; the others look right from every camera.'], undo: null })
        return
      }
      const changed = plan.changes.some((c) => !c.includes('left as it is'))
      if (changed) setShots(plan.shots)
      setPlanNote({ changes: plan.changes, undo: changed ? before : null })
    } finally {
      setChecking(false)
    }
  }
  const clearShots = () => {
    if (!shots.length) return
    finishPlacing()
    setClearedShots(shots)
    setShots([])
    seek(0)
  }

  async function generateEpisode() {
    const prompt = episodePrompt.trim()
    if (!prompt || episode.state === 'working') return
    finishPlacing()
    setEpisode({ state: 'working', message: '', title: '' })
    try {
      const res = await fetch('/api/episode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          backdrop: look.backdrop,
          name: look.name || DEFAULT_NAME,
          // the choices the shot editor offers, so the answer always fits it
          options: {
            actions: ACTIONS,
            expressions: Object.keys(EXPRESSIONS),
            facings: Object.keys(FACINGS),
            // not 'still': that camera needs a hand-placed view and start, which the AI cannot do
            cameras: CAMERAS.filter((c) => c !== 'still'),
            moves: CAMERA_MOVES,
            lights: Object.keys(LIGHTS),
            grades: GRADES,
          },
        }),
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || `The episode could not be written (${res.status}).`)
      setUndoShots(shots)
      // check every shot's view on the map, and fix the ones that look at nothing
      const plan = await planShots(stageRef.current, data.shots)
      setShots(plan.shots)
      seek(0)
      setPlaying(true)
      setEpisode({ state: 'done', title: data.title, message: `${data.shots.length} shots, ${totalSeconds(data.shots).toFixed(1)}s` })
      setPlanNote(plan.checked ? { changes: plan.changes, undo: null } : null)
    } catch (error) {
      setEpisode({ state: 'error', message: error.message, title: '' })
    }
  }
  function undoEpisode() {
    if (!undoShots) return
    setShots(undoShots)
    setUndoShots(null)
    seek(0)
    setEpisode({ state: 'idle', message: '', title: '' })
  }

  const seek = (t) => {
    timeRef.current = t
    setTime(t)
  }
  const togglePlay = () => {
    if (rendering || !shots.length) return
    if (finishPlacing({ play: true })) return
    playerRef.current.ensure()
    setPlaying((p) => !p)
  }
  const [muted, setMuted] = useState(false)
  useEffect(() => playerRef.current.setMuted(muted), [muted])
  // the player bar shows while paused, or for a moment after the mouse moves
  const [barAwake, setBarAwake] = useState(true)
  const barTimer = useRef(0)
  const wakeBar = () => {
    setBarAwake(true)
    clearTimeout(barTimer.current)
    barTimer.current = setTimeout(() => setBarAwake(false), 2500)
  }
  const barShown = !playing || barAwake
  const toggleFullscreen = () => {
    if (document.fullscreenElement) document.exitFullscreen()
    else mountRef.current?.requestFullscreen?.()
  }
  // keys like a video player: Space / K play-pause, ← → 5 s, J / L 10 s, M mute, F fullscreen
  useEffect(() => {
    const onKey = (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return
      if (placingRef.current != null) return // arrows move things while placing
      const len = totalSeconds(shotsRef.current)
      const jump = (d) => seek(Math.min(Math.max(0, timeRef.current + d), Math.max(0, len - 0.01)))
      const k = e.key.toLowerCase()
      if (k === ' ' || k === 'k') togglePlay()
      else if (k === 'arrowleft') jump(-5)
      else if (k === 'arrowright') jump(5)
      else if (k === 'j') jump(-10)
      else if (k === 'l') jump(10)
      else if (k === 'm') setMuted((m) => !m)
      else if (k === 'f') toggleFullscreen()
      else return
      e.preventDefault()
      wakeBar()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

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
    setRender({ state: 'rendering', phase: 'Getting ready…', progress: 0, url: '', error: '' })
    const phase = (text, progress) => setRender((r) => ({ ...r, phase: text, ...(progress != null ? { progress } : {}) }))

    // Render at 2× and let ffmpeg scale down: smoother edges than MSAA alone.
    const ss = width * height > 1920 * 1080 ? 1 : 2
    stage.setSize(width * ss, height * ss, 1)

    try {
      phase('Loading the character…')
      await stage.chibi.ready // the sculpted head builds in the background
      phase('Loading the backdrop…')
      await stage.backdropReady() // a model backdrop (street) loads in the background
      // look at every shot on the map first; fix views of blank walls or nothing, then render
      phase('Checking every shot…', 0)
      const plan = await planShots(stage, shotsRef.current, { onProgress: (i, n) => phase('Checking every shot…', n ? i / n : 1) })
      if (plan.changes.some((c) => !c.includes('left as it is'))) {
        setPlanNote({ changes: plan.changes, undo: shotsRef.current })
        shotsRef.current = plan.shots
        setShots(plan.shots)
      } else if (plan.checked) setPlanNote({ changes: plan.changes, undo: null })
      const start = await fetch('/api/render/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ width, height, fps, frames }),
      })
      const info = await start.json()
      if (!start.ok) throw new Error(info.message || 'Could not start the render.')

      const gl = stage.renderer.domElement
      // every frame = the 3D picture + text cards and subtitles on top
      const canvas = document.createElement('canvas')
      canvas.width = gl.width
      canvas.height = gl.height
      const g = canvas.getContext('2d')
      phase('Preparing sound…')
      const track = await getSoundtrack() // the voice, so subtitles match it in the video too
      phase('Rendering video…', 0)
      const opts = { ...overlayOptions(lookRef.current), captions: track.captions }
      let pending = null
      for (let i = 0; i < frames; i++) {
        stage.setTime(shotsRef.current, i / fps, { moveCamera: 'force' })
        stage.render()
        g.drawImage(gl, 0, 0)
        drawOverlay(g, canvas.width, canvas.height, shotsRef.current, i / fps, opts)
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'))
        // Send the previous frame while this one is encoded; keep order.
        if (pending) await pending
        pending = sendFrame(info.id, i, blob)
        if (i % 5 === 0) setRender((r) => ({ ...r, progress: i / frames }))
      }
      if (pending) await pending

      const { buffer } = await getSoundtrack()
      if (buffer && (sound.narrator || sound.effects || sound.music)) {
        phase('Adding the sound…', 1)
        const up = await fetch(`/api/render/${info.id}/audio`, { method: 'POST', body: encodeWav(buffer) })
        if (!up.ok) throw new Error((await up.json().catch(() => ({}))).message || 'Could not add the sound.')
      }

      phase('Finishing the MP4…', 1)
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
  barShownRef.current = barShown && !rendering && placingIdx == null

  return (
    <div className="studio">
      <main className={'stage' + (barShown ? '' : ' bar-hidden')} ref={mountRef} onMouseMove={wakeBar}>
        {picBox && !rendering && placingIdx == null && (
          <div className="player" style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}>
            <div className="player-hit" onClick={togglePlay} onDoubleClick={toggleFullscreen} />
            <div className={'player-bar' + (barShown ? ' on' : '')}>
              <div className="player-seek">
                {shotStarts(shots).starts.slice(1).map((t, i) => (
                  <span key={i} className="player-mark" style={{ left: (t / (total || 1)) * 100 + '%' }} />
                ))}
                <div className="player-fill" style={{ width: (Math.min(time, total) / (total || 1)) * 100 + '%' }} />
                <input
                  type="range"
                  min={0}
                  max={total}
                  step={0.01}
                  value={Math.min(time, total)}
                  onChange={(e) => seek(Number(e.target.value))}
                  disabled={!shots.length}
                  aria-label="Seek"
                />
              </div>
              <div className="player-row">
                <button className="player-btn" onClick={togglePlay} disabled={!shots.length} title={playing ? 'Pause (Space)' : 'Play (Space)'}>
                  {playing ? (
                    <svg viewBox="0 0 24 24"><rect x="6" y="5" width="4" height="14" rx="1" /><rect x="14" y="5" width="4" height="14" rx="1" /></svg>
                  ) : (
                    <svg viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l10.2-6.5a1 1 0 0 0 0-1.72L9.5 4.64A1 1 0 0 0 8 5.5z" /></svg>
                  )}
                </button>
                <button className="player-btn" onClick={() => setMuted((m) => !m)} title={muted ? 'Unmute (M)' : 'Mute (M)'}>
                  {muted ? (
                    <svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 9l5 6M21 9l-5 6" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
                  ) : (
                    <svg viewBox="0 0 24 24"><path d="M4 9h4l5-4v14l-5-4H4z" /><path d="M16 8.5a5 5 0 0 1 0 7M18.5 6a8.5 8.5 0 0 1 0 12" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>
                  )}
                </button>
                <span className="player-time">
                  {clock(time)} / {clock(total)}
                </span>
                <span className="player-shot">{shots.length ? `Shot ${shotAt(shots, time) + 1} of ${shots.length}` : 'No shots'}</span>
                <span className="spacer" />
                <button className="player-btn" onClick={toggleFullscreen} title="Fullscreen (F)">
                  <svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                </button>
              </div>
            </div>
          </div>
        )}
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
        {picBox && (rendering || backdropLoading || soundState.state === 'building') && (
          <div className="status-overlay" style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}>
            <div className={'status-card' + (rendering ? ' big' : '')}>
              <span className="status-spin" />
              <div>
                <b>
                  {rendering
                    ? render.phase === 'Rendering video…'
                      ? `Rendering video… ${Math.round(render.progress * 100)}%`
                      : render.phase
                    : backdropLoading
                      ? 'Loading the backdrop…'
                      : 'Preparing sound…'}
                </b>
                {rendering && (
                  <div className="status-bar">
                    <div style={{ width: Math.round(render.progress * 100) + '%' }} />
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </main>

      <aside className="panel">
        <header>
          <h1>Chibi Studio</h1>
          <p>Free, local 3D. Build shots, then render an MP4 on this PC.</p>
        </header>

        <section className="episode">
          <h2>Episode prompt</h2>
          <label className="line">
            <span>Describe the episode. Claude writes all the shots (seconds, action, face, facing, camera, effect, light, grade, talk, narrator lines), builds suspense, adds a text card or two, and ends on a cliffhanger.</span>
            <textarea
              rows={4}
              value={episodePrompt}
              maxLength={4000}
              placeholder="e.g. Kiko is late for class. He runs down the corridor, slides to a stop at the door, then gets scared when the lights go out…"
              onChange={(e) => {
                setEpisodePrompt(e.target.value)
                localStorage.setItem(EPISODE_KEY, e.target.value)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) generateEpisode()
              }}
              disabled={episode.state === 'working' || rendering}
            />
          </label>
          <div className="episode-buttons">
            <button className="primary" onClick={generateEpisode} disabled={!episodePrompt.trim() || episode.state === 'working' || rendering}>
              {episode.state === 'working' ? 'Writing the episode…' : '✨ Generate shots'}
            </button>
            {undoShots && episode.state !== 'working' && (
              <button className="ghost" onClick={undoEpisode} disabled={rendering} title="Bring back the shots from before">
                Undo
              </button>
            )}
          </div>
          {episode.state === 'done' && (
            <p className="episode-note">
              {episode.title ? <b>{episode.title}</b> : null} {episode.message}. Replaces the shot list; edit any shot below.
            </p>
          )}
          {episode.state === 'error' && <p className="episode-note error">{episode.message}</p>}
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
                <label className="check" title="A shot of just words on black, between scenes">
                  <input
                    type="checkbox"
                    checked={!!s.card}
                    onChange={(e) => updateShot(i, e.target.checked ? { card: true, action: 'idle', talk: false, text: s.text || { tl: '', en: '' } } : { card: false })}
                  />
                  text
                </label>
                {!s.card && (
                  <label className="check" title={`${look.name || DEFAULT_NAME} says the line; the narrator adds who said it only when needed`}>
                    <input type="checkbox" checked={!!s.talk} onChange={(e) => updateShot(i, { talk: e.target.checked })} />
                    talk
                  </label>
                )}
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
              {s.card ? (
                <label className="line">
                  <span>Text card ({LANGS[sound.lang]}): words on black, no picture</span>
                  <textarea
                    rows={2}
                    value={s.text?.[sound.lang] || ''}
                    placeholder="e.g. Ano ang narinig niya?"
                    onChange={(e) => updateShot(i, { text: { ...s.text, [sound.lang]: e.target.value } })}
                  />
                </label>
              ) : (
              <>
              <div className="shot-grid">
                <Select label="Action" value={s.action} options={ACTIONS} onChange={(v) => updateShot(i, { action: v })} />
                <Select label="Face" value={s.expression} options={Object.keys(EXPRESSIONS)} onChange={(v) => updateShot(i, { expression: v })} />
                <Select label="Facing" value={s.facing} options={Object.keys(FACINGS)} onChange={(v) => updateShot(i, { facing: v })} />
                <Select label="Camera" value={s.camera} options={CAMERAS} onChange={(v) => updateShot(i, { camera: v })} />
                <Select
                  label="Camera effect"
                  value={s.camera === 'pov' ? 'none' : s.move || 'none'}
                  options={CAMERA_MOVES}
                  disabled={s.camera === 'pov'}
                  title={s.camera === 'pov' ? 'POV moves with the eyes: no camera effects' : undefined}
                  onChange={(v) => updateShot(i, { move: v })}
                />
                <Select
                  label="Camera side"
                  value={s.camera === 'pov' || s.camera === 'still' ? 'usual' : orbitName(s.orbit)}
                  options={Object.keys(ORBIT_NAMES)}
                  disabled={s.camera === 'pov' || s.camera === 'still'}
                  title="Swing the camera round him, e.g. to film down the street instead of at a wall"
                  onChange={(v) => updateShot(i, { orbit: ORBIT_NAMES[v] })}
                />
                <Select label="Light" value={s.light || 'normal'} options={Object.keys(LIGHTS)} onChange={(v) => updateShot(i, { light: v })} />
                <Select label="Grade" value={s.grade || DEFAULT_GRADE} options={GRADES} onChange={(v) => updateShot(i, { grade: v })} />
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
                {s.talk && s.narration?.[sound.lang]?.trim() && <small className="said">Heard as: {spokenLine(shots, i, sound.lang, { name: look.name || DEFAULT_NAME, gender: look.gender || 'male' })}</small>}
              </label>
              </>
              )}
            </div>
          ))}
          {planNote && (
            <div className="plan-note">
              {planNote.changes.length ? (
                <ul>
                  {planNote.changes.map((c, k) => (
                    <li key={k}>{c}</li>
                  ))}
                </ul>
              ) : (
                <span>Every shot has a good view.</span>
              )}
              <div className="plan-buttons">
                {planNote.undo && (
                  <button className="ghost" onClick={() => { setShots(planNote.undo); setPlanNote(null) }}>Undo these changes</button>
                )}
                <button className="ghost" onClick={() => setPlanNote(null)}>OK</button>
              </div>
            </div>
          )}
          {!shots.length && <p className="empty-shots">No shots. Add one, or describe an episode above and generate it.</p>}
          <div className="row">
            <button onClick={addShot}>+ Add shot</button>
            <button onClick={addCard} title="A shot of just words on black">+ Text card</button>
            <button className="ghost" onClick={checkShots} disabled={!shots.length || rendering || checking} title="Look at every shot on the map and fix views of blank walls or nothing">
              {checking ? 'Checking…' : '🔍 Check views'}
            </button>
            <button className="ghost" onClick={clearShots} disabled={!shots.length || rendering}>Clear all</button>
            {clearedShots && !shots.length && (
              <button className="ghost" onClick={() => { setShots(clearedShots); setClearedShots(null) }}>Undo clear</button>
            )}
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
            <input type="checkbox" checked={sound.subtitles !== false} onChange={(e) => setSound({ subtitles: e.target.checked })} />
            Subtitles (the narrator line on screen, also in the video)
          </label>
          <label className="select">
            <span>Background music (5 % volume, fades in and out)</span>
            <select value={sound.music || ''} onChange={(e) => setSound({ music: e.target.value || null })}>
              <option value="">None</option>
              {tracks.map((t) => (
                <option key={t.file} value={t.file}>{t.name}</option>
              ))}
              {sound.music && !tracks.some((t) => t.file === sound.music) && <option value={sound.music}>{sound.music} (not found)</option>}
            </select>
          </label>
          <label className="check">
            <input type="checkbox" checked={sound.effects} onChange={(e) => setSound({ effects: e.target.checked })} />
            Sound effects (footsteps on {surfaceOf(look.backdrop)}{look.backdrop === 'filipino night' ? ', night insects, frogs, owl, tuko, breeze' : ''})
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
          <div className="name-row">
            <label className="line name-field">
              <span>Name</span>
              <input type="text" maxLength={30} value={look.name ?? DEFAULT_NAME} onChange={(e) => setLook((l) => ({ ...l, name: e.target.value }))} />
            </label>
            <label className="select">
              <span>Is a</span>
              <select value={look.gender || 'male'} onChange={(e) => setLook((l) => ({ ...l, gender: e.target.value }))}>
                <option value="male">he (boy)</option>
                <option value="female">she (girl)</option>
              </select>
            </label>
          </div>
          <small className="said">
            When {look.gender === 'female' ? 'she' : 'he'} speaks, the narrator says who: "{look.name || DEFAULT_NAME} said" the first time, "
            {look.gender === 'female' ? 'she' : 'he'} said" after that, and nothing when the lines follow each other.
          </small>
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
          {look.backdrop === 'sun city strip' && (
            <p className="credit">
              Credit needed (CC BY 4.0): put this in the video description: <b>{SUN_CITY_CREDIT}</b>
            </p>
          )}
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
          <button className="primary" onClick={renderVideo} disabled={rendering || !shots.length}>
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

function Select({ label, value, options, onChange, disabled = false, title }) {
  return (
    <label className="select" title={title}>
      <span>{label}</span>
      <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </label>
  )
}
