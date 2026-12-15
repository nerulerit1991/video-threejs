import { Fragment as Group, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createStage, BACKDROPS } from './chibi/stage.js'
import { SUN_CITY_CREDIT } from './chibi/modelCity.js'
import { planShots } from './planShots.js'
import { HAT_STYLES, HAT_LABELS, TOP_STYLES, TOP_LABELS, HAIR_CUT_LABELS, HAIR_COLORS, hairCutsFor, lookFor, FACE_SHAPES, FACE_SHAPE_LABELS } from './chibi/presets.js'
import { portraitOf } from './chibi/portrait.js'
import { ACTIONS, EYES, CAMERAS, CAMERA_MOVES, FACINGS, LIGHTS, GRADES, DEFAULT_GRADE, totalSeconds, whoOf } from './chibi/animate.js'
import { EXPRESSIONS } from './chibi/face.js'
import { buildSoundtrack, encodeWav, LivePlayer, shotStarts, musicTracks, loadMusic, loadSteps, WATER_FILE, buildAmbience, ExploreSound } from './audio/soundtrack.js'
import { effectsOf, matchEffect, matchAll, sfxFiles, loadEffect, searchLinks, slugOf, isAmbience } from './audio/sfx.js'
import { SFX_GROUPS, SFX_LIBRARY, isLasting } from './audio/sfxLibrary.js'
import { liveQuiet } from './deadAir.js'
import { LANGS, VOICES, MOODS, PAUSES, TONES, SAMPLE_SCRIPT, LINE_DELAY, speakLine, narrationStatus, defaultVoice, isVoice, toneFor, directionFor } from './audio/narration.js'
import Notes from './Notes.jsx'
import { drawOverlay, spokenLine, spokenParts, captionsFor, DEFAULT_NAME } from './overlay.js'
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
  mood: 'story', // steady storyteller voice (auto = each line its own emotion)
  pause: 'normal',
  narrator: true,
  subtitles: true,
  narratorVersion: 2,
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

const EDITABLE = ['hat', 'hatColor', 'topStyle', 'hairCut', 'glasses', 'faceShape', 'beard', 'mustache', 'skin', 'hair', 'eyes', 'top', 'bottom', 'shoes']

// ---------- the cast ----------
// Each character (a tab) keeps one name, he/she, look and voice, so they look
// and sound the same in every shot. A shot is about one of them (shot.who) and
// may show others (shot.with); the narrator keeps its own voice.
const MAX_CAST = 4
const VOICE_FOR = {
  male: { tl: 'fil-PH-AngeloNeural', en: 'en-US-AndrewMultilingualNeural' },
  female: { tl: 'fil-PH-BlessicaNeural', en: 'en-US-AvaMultilingualNeural' },
}
const PITCHES = { '-10': 'Deeper', 0: 'As the voice is', 10: 'A little higher', 20: 'Higher (young)', 30: 'Much higher (small child)' }
const clampPitch = (v) => {
  const n = Math.round((Number(v) || 0) / 10) * 10
  return Math.min(30, Math.max(-10, n))
}
function validMember(m = {}, i = 0) {
  const gender = m.gender === 'female' ? 'female' : 'male'
  const voice = {}
  for (const lang of Object.keys(VOICES)) voice[lang] = isVoice(lang, m.voice?.[lang]) ? m.voice[lang] : VOICE_FOR[gender][lang]
  return {
    id: String(m.id || `c${i + 1}`),
    name: m.name ?? DEFAULT_NAME,
    gender,
    character: { ...lookFor(gender), ...pick(m.character || {}), gender },
    voice,
    pitch: clampPitch(m.pitch),
  }
}
// older saves had one character: name, gender and character at the top
function castFrom(saved) {
  if (Array.isArray(saved?.cast) && saved.cast.length) return saved.cast.slice(0, MAX_CAST).map(validMember)
  return [validMember({ id: 'c1', name: saved?.name || DEFAULT_NAME, gender: saved?.gender, character: saved?.character, pitch: 10 })]
}
const castInfo = (cast) => cast.map((m) => ({ id: m.id, name: String(m.name || '').trim() || DEFAULT_NAME, gender: m.gender }))
// the backdrops that are whole towns (model maps): stories move between places in them
const BIG_MAPS = new Set(['street', 'neighbourhood', 'sun city strip'])
const MOVING_ACTIONS = new Set(['walk', 'run', 'slide', 'run to walk'])
const memberOf = (cast, shot) => cast.find((m) => m.id === whoOf(shot, cast)) || cast[0]
const nameOf = (m) => String(m?.name || '').trim() || DEFAULT_NAME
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
  'filipino day': 'grass',
  'filipino golden hour': 'grass',
  'filipino night': 'grass',
  'school classroom': 'wood',
  'school corridor': 'concrete',
  'school campus': 'grass',
  street: 'concrete',
  neighbourhood: 'concrete',
  'sun city strip': 'concrete',
}
// Before version 2 the English narrator was a "Conversation" voice (Andrew,
// Brian) or Chatterbox: casual and quick, not a storyteller.
const CHATTY = ['en-US-AndrewMultilingualNeural', 'en-US-BrianNeural']
const surfaceOf = (backdrop) => SURFACES[backdrop] || 'wood'
// the barrio backdrops (one place, three times of day)
const BARRIO_TIME = { 'filipino day': 'day', 'filipino golden hour': 'golden', 'filipino night': 'night' }

// What the overlay needs from the look: language, subtitles on/off, his name.
const overlayOptions = (look) => ({
  lang: look.sound?.lang || 'tl',
  subtitles: look.sound?.subtitles !== false,
  cast: castInfo(look.cast),
})

function validSound(sound) {
  const voice = { ...sound.voice }
  for (const lang of Object.keys(VOICES)) if (!isVoice(lang, voice[lang])) voice[lang] = defaultVoice(lang)
  if ((sound.narratorVersion || 1) < 2 && CHATTY.includes(voice.en)) voice.en = defaultVoice('en')
  return {
    ...sound,
    voice,
    narratorVersion: 2,
    // old saves used "auto" or "story": start them on the steady narrator voice
    mood: sound.mood in MOODS && sound.mood !== 'auto' && sound.mood !== 'story' ? sound.mood : DEFAULT_SOUND.mood,
    pause: sound.pause in PAUSES ? sound.pause : DEFAULT_SOUND.pause,
  }
}

function loadLook() {
  try {
    const saved = JSON.parse(localStorage.getItem(LOOK_KEY))
    // only colors and accessories can change; the character itself is fixed
    if (saved?.character || saved?.cast) {
      const { name: _n, gender: _g, character: _c, ...rest } = saved
      return {
        dof: 0.5,
        ...rest,
        sound: validSound({ ...DEFAULT_SOUND, ...saved.sound }),
        cast: castFrom(saved),
      }
    }
  } catch {
    // Ignore bad saved data.
  }
  return { cast: castFrom(null), backdrop: 'filipino night', ao: true, dof: 0.5, sound: { ...DEFAULT_SOUND } }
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
  const coverRef = useRef(false) // something still rendering: hold the video at its place, silent
  const playingRef = useRef(true)
  const timeRef = useRef(0)
  // the playback time lives outside React's state: only the seek bar and the
  // clock show it, so they alone redraw while a video plays (not the whole studio)
  const [playTime] = useState(timeStore)
  const setTime = playTime.set
  // the shot card selected in the panel (follows the video timeline)
  const [selected, setSelected] = useState(0)
  // index of the still shot whose camera and character start are being placed
  const [placingIdx, setPlacingIdx] = useState(null)
  const placingRef = useRef(null)
  const [placeMode, setPlaceMode] = useState('character') // what a drag or the arrow keys move
  const [outline, setOutline] = useState(0.014) // ink line, like a sticker
  const [look, setLook] = useState(loadLook)
  const lookRef = useRef(look)
  const [freeCam, setFreeCam] = useState(false)
  // explore: drive the character round the backdrop yourself (preview only)
  const [exploring, setExploring] = useState(false)
  const exploreRef = useRef(false)
  const keysRef = useRef({})
  const exploreElRef = useRef(null)
  const exploreSoundRef = useRef(null)
  const [size, setSize] = useState('720p')
  const [fps, setFps] = useState(30)
  const [render, setRender] = useState({ state: 'idle', progress: 0, url: '', error: '' })
  const renderingRef = useRef(false)
  const total = totalSeconds(shots)
  const sel = shots.length ? Math.min(selected, shots.length - 1) : 0
  const playerRef = useRef(null)
  const barShownRef = useRef(true) // subtitles move up while the player bar is on screen
  const [picBox, setPicBox] = useState(null) // where the picture sits in the stage
  playerRef.current ??= new LivePlayer()
  const soundtrackRef = useRef(null) // { key, promise }
  const captionsRef = useRef(null) // subtitle pieces timed to the narrator voice
  const [soundState, setSoundState] = useState({ state: 'idle', message: '', progress: 0 })
  const soundProgress = (k) => setSoundState((st) => (st.state === 'building' ? { ...st, progress: Math.max(st.progress || 0, k) } : st))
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
    const key = JSON.stringify(look.cast.map((m) => [m.id, m.character]))
    if (builtRef.current !== key) {
      builtRef.current = key
      stage.setCast(look.cast.map((m) => ({ id: m.id, config: m.character })))
      watchCast(stage)
    }
    stage.setBackdrop(look.backdrop)
    stage.setAO(look.ao)
    stage.setDOF(look.dof)
  }, [look])
  // a model backdrop (the cities) takes a few seconds to load: say so on the picture
  const [backdropLoading, setBackdropLoading] = useState(false)
  // the characters' heads and hair build in the background: covered until they are done
  const [castLoading, setCastLoading] = useState(true)
  const castTurn = useRef(0)
  function watchCast(stage) {
    if (!stage) return
    const turn = ++castTurn.current
    setCastLoading(true)
    stage
      .castReady()
      .catch(() => {})
      .then(() => turn === castTurn.current && setCastLoading(false))
  }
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
  // explore's sound: the place's ambience and the river looping live, his footsteps
  const exploreFx = (look.sound || DEFAULT_SOUND).effects
  useEffect(() => {
    if (!exploring || !exploreFx) return
    const player = playerRef.current
    player.ensure() // right after the click, so the browser lets it play
    const live = (exploreSoundRef.current ??= new ExploreSound(player))
    let cancelled = false
    const night = look.backdrop === 'filipino night'
    const barrio = BARRIO_TIME[look.backdrop]
    ;(async () => {
      const water = barrio ? await loadEffect(WATER_FILE).then((w) => w.buffer).catch(() => null) : null
      const steps = await loadSteps(surfaceOf(look.backdrop)).catch(() => null)
      const { bed, water: river } = await buildAmbience({ night, daytime: Boolean(barrio) && !night, water })
      if (!cancelled) live.start({ bed, water: river, steps })
    })()
    return () => {
      cancelled = true
      live.stop()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exploring, look.backdrop, exploreFx])
  // who the keys move in Explore (everyone else waits where they stood)
  const [driving, setDriving] = useState(null)
  const drive = (id) => {
    stageRef.current?.setExploreActor(id)
    setDriving(stageRef.current?.exploreActor() ?? id)
  }
  useEffect(() => {
    exploreRef.current = exploring
    stageRef.current?.setExplore(exploring)
    setDriving(exploring ? stageRef.current?.exploreActor() ?? null : null)
    keysRef.current = {}
    if (!exploring) return
    setPlaying(false)
    setFreeCam(false)
    // arrows / WASD move, Shift runs, Q / E turn the camera, Esc leaves
    const MAP = { arrowup: 'up', w: 'up', arrowdown: 'down', s: 'down', arrowleft: 'left', a: 'left', arrowright: 'right', d: 'right', q: 'turnL', e: 'turnR', '=': 'zoomIn', '+': 'zoomIn', '-': 'zoomOut', _: 'zoomOut', r: 'tiltUp', f: 'tiltDown' }
    const onKey = (down) => (e) => {
      if (e.target.closest?.('input, textarea, select, [contenteditable]') || e.ctrlKey || e.metaKey || e.altKey) return
      const k = e.key.toLowerCase()
      if (down && k === 'escape') return setExploring(false)
      if (down && (k === 'tab' || /^[1-4]$/.test(k))) {
        // Tab: the next character; 1-4: that one
        e.preventDefault()
        const ids = lookRef.current.cast.map((m) => m.id)
        if (ids.length < 2) return
        const cur = ids.indexOf(stageRef.current?.exploreActor())
        const next = k === 'tab' ? ids[(cur + (e.shiftKey ? ids.length - 1 : 1)) % ids.length] : ids[Number(k) - 1]
        if (next) drive(next)
        return
      }
      if (down) playerRef.current?.ensure() // wake the sound if the browser held it
      keysRef.current.run = e.shiftKey
      const name = MAP[k]
      if (!name) return
      keysRef.current[name] = down
      e.preventDefault()
    }
    const kd = onKey(true)
    const ku = onKey(false)
    const blur = () => (keysRef.current = {}) // let go of everything if the window loses focus
    window.addEventListener('keydown', kd)
    window.addEventListener('keyup', ku)
    window.addEventListener('blur', blur)
    // mouse wheel zooms (a native listener: React's wheel handler can't stop the page scrolling)
    const el = exploreElRef.current
    const wheel = (e) => {
      e.preventDefault()
      stageRef.current?.zoomExplore(Math.exp(e.deltaY * 0.0012))
    }
    el?.addEventListener('wheel', wheel, { passive: false })
    return () => {
      el?.removeEventListener('wheel', wheel)
      window.removeEventListener('keydown', kd)
      window.removeEventListener('keyup', ku)
      window.removeEventListener('blur', blur)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exploring])

  const [tracks, setTracks] = useState([])
  useEffect(() => {
    musicTracks().then(setTracks)
  }, [])
  // the sound effects the user downloaded into sound/sfx/ (checked again on request)
  const [sfxLib, setSfxLib] = useState({ dir: '', files: [] })
  const checkSfx = () => sfxFiles().then(setSfxLib)
  useEffect(() => {
    checkSfx()
  }, [])
  useEffect(() => {
    narrationStatus().then((st) => setVoiceReady(st ? Boolean(st.tl && st.en) : null))
  }, [])

  // Narrator lines + sound effects, mixed into one soundtrack (rebuilt when the shots or settings change).
  const sound = look.sound || DEFAULT_SOUND
  // Only what the sound depends on: changing the picture alone (light, grade,
  // eyes, the others' faces, a camera move, card text, the framing) keeps the
  // mix. The camera still counts when it moves people: a still shot stops the
  // walk, pov and close place the cast (and so where footsteps stop at walls).
  const PICTURE_ONLY = ['light', 'grade', 'eyes', 'otherFace', 'move', 'text']
  const forSound = (s) => {
    const o = { ...s }
    for (const k of PICTURE_ONLY) delete o[k]
    if (!['still', 'pov', 'close'].includes(o.camera)) o.camera = 'framed'
    return o
  }
  const keyOf = (list) => JSON.stringify([list.map(forSound), sound, look.backdrop, look.cast.map((m) => [m.id, m.name, m.gender, m.voice, m.pitch]), sfxLib.files.map((f) => f.file)])
  const soundKey = keyOf(shots)
  // list: the shots to make it for (the render passes the shots it just planned)
  function getSoundtrack(list = shots) {
    const key = keyOf(list)
    if (soundtrackRef.current?.key === key) return soundtrackRef.current.promise
    const snapShots = list
    const snapSound = sound
    const snapCast = look.cast
    const snapWho = { cast: castInfo(snapCast) }
    const night = look.backdrop === 'filipino night'
    const barrio = BARRIO_TIME[look.backdrop] // the barrio at any time of day: the river is heard
    const surface = surfaceOf(look.backdrop)
    const snapLib = sfxLib.files
    const promise = (async () => {
      const { starts } = shotStarts(snapShots)
      const lines = []
      const problems = []
      if (snapSound.narrator) {
        const lang = snapSound.lang
        const voice = snapSound.voice[lang]
        const GAP = 0.12 // between a character's line and the narrator's "Kiko said."
        const toSay = snapShots.filter((s, i) => spokenParts(snapShots, i, lang, snapWho).line).length || 1
        let said = 0
        await Promise.all(snapShots.map(async (s, i) => {
          // a character's line is said in their own voice; the narrator adds who said it
          const { line, tag, raw, talk } = spokenParts(snapShots, i, lang, snapWho)
          if (!line) return
          const room = Math.max(0.5, (Number(s.seconds) || 0) - LINE_DELAY - 0.15)
          try {
            // the emotion of this line (the narrator's "sabi niya" stays plain storytelling)
            const tone = toneFor(s, talk, snapSound.mood)
            const tagBuf = tag ? await speakLine(lang, voice, tag, room, 'story', snapSound.pause) : null
            const who = talk ? memberOf(snapCast, s) : null
            const lineRoom = Math.max(0.5, room - (tagBuf ? tagBuf.duration + GAP : 0))
            const buffer = who
              ? await speakLine(lang, who.voice[lang], line, lineRoom, tone, snapSound.pause, who.pitch)
              : await speakLine(lang, voice, line, lineRoom, tone, snapSound.pause, 0, directionFor(s, lang, voice, line))
            const t = starts[i] + LINE_DELAY
            const said = { t, buffer, text: line }
            lines.push(said)
            // the narrator's "tanong niya" is heard after the line; on screen it stays with it
            if (tagBuf) {
              const tagT = t + buffer.duration + GAP
              lines.push({ t: tagT, buffer: tagBuf, text: tag, tag: true })
              said.tail = { text: `${/[.!?…"'”]$/.test(line) ? ' ' : ', '}${raw}.`, end: tagT + tagBuf.duration }
            }
            const total = buffer.duration + (tagBuf ? tagBuf.duration + GAP : 0)
            if (total > room + 0.3) problems.push(`Shot ${i + 1}: the line is ${total.toFixed(1)}s, longer than the shot.`)
          } catch (error) {
            problems.push(error.message)
          }
          soundProgress((++said / toSay) * 0.8) // the voices are most of the wait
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
      // the script's sound effects that the user has a file for (the rest are listed as missing)
      let sfx = null
      if (snapSound.effects) {
        sfx = new Map()
        for (const fx of effectsOf(snapShots)) {
          // up to 4 of the user's files for it, so a sound heard twice is not the same clip
          const loaded = []
          for (const file of matchAll(fx.name, snapLib).slice(0, 4)) {
            try {
              loaded.push(await loadEffect(file))
            } catch (error) {
              problems.push(error.message)
            }
          }
          if (loaded.length) sfx.set(fx.name, loaded)
        }
      }
      // the river and waterfall behind the barrio (a recording in sound/sfx/)
      let water = null
      if (snapSound.effects && barrio) {
        water = await loadEffect(WATER_FILE).then((w) => w.buffer).catch(() => {
          problems.push(`The river sound (sound/sfx/${WATER_FILE}) could not be loaded; the night plays without it.`)
          return null
        })
      }
      soundProgress(0.9)
      const buffer = await buildSoundtrack(snapShots, lines, { night, effects: snapSound.effects, music, steps, scriptFx: sfx, water, daytime: Boolean(barrio) && !night })
      // subtitles follow the voice: when each piece of each line is actually said
      const captions = snapSound.narrator
        ? lines
            .filter((l) => !l.tag)
            .flatMap((l) => {
              const caps = captionsFor(l.text, l.t, l.buffer)
              const last = caps[caps.length - 1]
              if (l.tail && last) {
                last.text += l.tail.text
                last.t1 = Math.max(last.t1, l.tail.end)
              }
              return caps
            })
            .sort((a, b) => a.t0 - b.t0)
        : null
      return { buffer, captions, problems: [...new Set(problems)] }
    })()
    soundtrackRef.current = { key, promise }
    return promise
  }
  useEffect(() => {
    let cancelled = false
    captionsRef.current = null // until the new voice is ready, subtitles follow the shots
    const id = setTimeout(() => {
      setSoundState({ state: 'building', message: '', progress: 0 })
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
    builtRef.current = JSON.stringify(l.cast.map((m) => [m.id, m.character]))
    stage.setCast(l.cast.map((m) => ({ id: m.id, config: m.character })))
    watchCast(stage)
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
      if (exploreRef.current) {
        const st = stage.exploreFrame(dt, keysRef.current)
        if (st) exploreSoundRef.current?.update(dt, st)
        stage.render()
        overlay.getContext('2d').clearRect(0, 0, overlay.width, overlay.height)
        playerRef.current.sync(timeRef.current, false)
        return
      }
      const length = totalSeconds(shotsRef.current)
      const hold = coverRef.current
      if (playingRef.current && !hold && length > 0) timeRef.current = (timeRef.current + dt) % length
      if (!length) timeRef.current = 0
      // while placing, show that shot as it starts (as a cut, so nothing blends in)
      const pi = placingRef.current
      const list = !shotsRef.current.length ? EMPTY_VIEW : pi == null ? shotsRef.current : shotsRef.current.map((s, k) => (k === pi ? { ...s, blend: false } : s))
      stage.setTime(list, timeRef.current)
      stage.render()
      // text cards and subtitles, drawn over the picture
      const og = overlay.getContext('2d')
      og.clearRect(0, 0, overlay.width, overlay.height)
      if (shotsRef.current.length && pi == null) drawOverlay(og, overlay.width, overlay.height, shotsRef.current, timeRef.current, { ...overlayOptions(lookRef.current), captions: captionsRef.current, lift: barShownRef.current ? 46 * (overlay.width / overlay.clientWidth || 1) : 0 })
      playerRef.current.sync(timeRef.current, playingRef.current && !hold)
      if (now - lastUi > 100) {
        lastUi = now
        setTime(timeRef.current)
        // the shot selected in the panel follows the timeline
        const list = shotsRef.current
        const cur = list.length ? shotAt(list, timeRef.current) : 0
        setSelected((prev) => (prev === cur ? prev : cur))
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
  // the character tab being edited
  const [tab, setTab] = useState(0)
  const castTab = Math.min(tab, look.cast.length - 1)
  const member = look.cast[castTab]
  const setMember = (patch) => setLook((l) => ({ ...l, cast: l.cast.map((m, k) => (k === castTab ? { ...m, ...patch } : m)) }))
  const setChar = (patch) => setMember({ character: { ...member.character, ...patch } })
  // 3D portraits of the cast for the Characters panel (redrawn when a look changes)
  const [portraits, setPortraits] = useState({})
  const looksKey = JSON.stringify(look.cast.map((m) => [m.id, m.character]))
  useEffect(() => {
    let live = true
    for (const m of look.cast) {
      const key = JSON.stringify(m.character)
      portraitOf(m.character).then((url) => {
        if (live && url) setPortraits((p) => (p[m.id]?.key === key ? p : { ...p, [m.id]: { key, url } }))
      })
    }
    return () => {
      live = false
    }
  }, [looksKey]) // eslint-disable-line react-hooks/exhaustive-deps
  function setGender(gender) {
    // a new gender: its own face, hair list and voices; the colours they picked stay
    const keep = Object.fromEntries(['skin', 'eyes', 'hair'].map((k) => [k, member.character[k]]))
    const base = lookFor(gender)
    setMember({ gender, character: { ...base, ...keep, hairCut: base.hairCut, gender }, voice: { ...VOICE_FOR[gender] } })
  }
  function addMember() {
    if (look.cast.length >= MAX_CAST) return
    const used = new Set(look.cast.map((m) => m.id))
    let n = look.cast.length + 1
    while (used.has(`c${n}`)) n++
    const gender = look.cast.some((m) => m.gender === 'female') ? 'male' : 'female'
    const m = validMember({ id: `c${n}`, name: gender === 'female' ? 'Sarah' : 'Ben', gender, pitch: 10 })
    setLook((l) => ({ ...l, cast: [...l.cast, m] }))
    setTab(look.cast.length)
  }
  function removeMember(k) {
    if (look.cast.length < 2) return
    const id = look.cast[k].id
    setLook((l) => ({ ...l, cast: l.cast.filter((_, j) => j !== k) }))
    // their shots go to the first character; they leave the others
    setShots((list) => list.map((s) => ({ ...s, who: s.who === id ? undefined : s.who, with: Array.isArray(s.with) ? s.with.filter((w) => w !== id) : s.with })))
    setTab(0)
  }
  const addShot = () => setShots((list) => [...list, list.length ? { ...list[list.length - 1], card: false } : { ...NEW_SHOT }])
  // A text card: a shot of just words on black, between scenes. It keeps the
  // last shot's settings underneath, so the story carries on after it.
  const addCard = () =>
    setShots((list) => [...list, { ...(list[list.length - 1] || NEW_SHOT), card: true, action: 'idle', talk: false, seconds: 3, text: { tl: '', en: '' }, narration: { tl: '', en: '' } }])
  const [clearedShots, setClearedShots] = useState(null)
  // the shot planner's last report: { changes: [text], undo: shots before | null }
  const [planNote, setPlanNote] = useState(null)
  const [checking, setChecking] = useState(false)
  const [directing, setDirecting] = useState(false)
  const [directNote, setDirectNote] = useState(null)

  // The narration director: Claude directs every English narrator line for
  // Chatterbox (emotion, speed, pauses per segment). A line it rewords for the
  // ear is changed in the shot too, so the subtitles say what is heard.
  const directNarration = async () => {
    const lines = shots
      .map((s, i) => ({ s, i }))
      .filter(({ s }) => !s.card && !s.talk && s.narration?.en?.trim())
      .map(({ s, i }) => ({ shot: i + 1, line: s.narration.en.trim(), part: s.part || '', scene: s.scene || '', beat: s.beat || '', tone: toneFor(s, false, 'auto') }))
    if (!lines.length) return setDirectNote('There are no English narrator lines to direct.')
    setDirecting(true)
    setDirectNote(null)
    try {
      const res = await fetch('/api/narrate/direct', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines }) })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(data.message || `The director failed (${res.status}).`)
      const byShot = new Map(data.lines.map((l) => [l.shot - 1, l]))
      const reworded = data.lines.filter((l) => l.text !== lines.find((x) => x.shot === l.shot)?.line).length
      setShots((list) => list.map((s, k) => (byShot.has(k) ? { ...s, narration: { ...s.narration, en: byShot.get(k).text }, direction: { text: byShot.get(k).text, segments: byShot.get(k).segments } } : s)))
      setDirectNote(`Directed ${data.lines.length} of ${lines.length} lines${reworded ? ` (${reworded} reworded for the ear)` : ''}. Chatterbox now reads them with their own emotion, speed and pauses.`)
    } catch (error) {
      setDirectNote(error.message)
    } finally {
      setDirecting(false)
    }
  }

  // Each spoken shot as long as its line really is, plus a short beat. The
  // writer can only guess how long a line takes; the voices speak faster than
  // its guess, which left seconds of silence after most lines. The voices made
  // here are kept for the soundtrack. Only shortens (a line too long for its
  // shot is sped up when it is spoken). Returns { shots, note }.
  async function fitToVoice(list, castList = look.cast) {
    const snd = look.sound || DEFAULT_SOUND
    if (!snd.narrator) return { shots: list, note: null }
    const lang = snd.lang
    const who = { cast: castInfo(castList) }
    const out = list.slice()
    const cut = []
    // seconds of silence left in each shot (a silent shot is all silence)
    const quiet = list.map((s) => (s.card ? 0 : Number(s.seconds) || 0))
    await Promise.all(
      list.map(async (s, i) => {
        if (s.card) return
        const { line, tag, talk } = spokenParts(list, i, lang, who)
        if (!line) return
        try {
          const tone = toneFor(s, talk, snd.mood)
          const m = talk ? memberOf(castList, s) : null
          const buf = m ? await speakLine(lang, m.voice[lang], line, 30, tone, snd.pause, m.pitch) : await speakLine(lang, snd.voice[lang], line, 30, tone, snd.pause, 0, directionFor(s, lang, snd.voice[lang], line))
          const tagBuf = tag ? await speakLine(lang, snd.voice[lang], tag, 30, 'story', snd.pause) : null
          const said = LINE_DELAY + buf.duration + (tagBuf ? 0.12 + tagBuf.duration : 0)
          // a beat after the line: longer on the cliffhanger, and while walking (the picture moves on its own)
          const hold = s.part === 'cliffhanger' ? 1.5 : MOVING_ACTIONS.has(s.action) ? 1 : 0.6
          const want = Math.max(1.5, Math.ceil((said + hold) * 4) / 4)
          if (want < (Number(s.seconds) || 0) - 0.4) {
            out[i] = { ...s, seconds: want }
            cut.push(i + 1)
          }
          quiet[i] = (Number(out[i].seconds) || 0) - said
        } catch {
          // the line is tried again when the soundtrack is made (and reported there)
        }
      }),
    )
    cut.sort((a, b) => a - b)
    // the quiet that stays is not dead: the scene's sound carries on, the camera pushes in
    const have = new Set(SFX_LIBRARY.filter((it) => matchEffect(it.name, sfxLib.files)).map((it) => it.name))
    const live = liveQuiet(out, quiet, have, isLasting)
    const notes = []
    if (cut.length) notes.push(`Narrator: shot${cut.length > 1 ? 's' : ''} ${cut.join(', ')} now end${cut.length > 1 ? '' : 's'} a beat after the line is said (no long silence after it).`)
    if (live.changed.length) notes.push(`Quiet moments: shot${live.changed.length > 1 ? 's' : ''} ${live.changed.join(', ')} keep${live.changed.length > 1 ? '' : 's'} the scene's sound going and the camera slowly pushing in, so the silence is not dead.`)
    return { shots: live.shots, note: notes.join(' ') || null }
  }

  const checkShots = async () => {
    finishPlacing()
    setChecking(true)
    try {
      const before = shots
      const fit = await fitToVoice(before)
      const plan = await planShots(stageRef.current, fit.shots, { review: reviewShots, nameOf: castName })
      if (fit.note) plan.changes.unshift(fit.note)
      if (!plan.checked) {
        if (fit.note) {
          setShots(fit.shots)
          setPlanNote({ changes: [fit.note], undo: before })
          return
        }
        setPlanNote({ changes: ['Only the city backdrops (street, neighbourhood, sun city strip) can be checked; the others look right from every camera.'], undo: null })
        return
      }
      const changed = JSON.stringify(plan.shots) !== JSON.stringify(before)
      if (changed) setShots(plan.shots)
      setPlanNote({ changes: changed || plan.changes.length ? plan.changes : ['Every shot already looks right and uses the map well.'], undo: changed ? before : null })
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
    playerRef.current?.stop() // the picture is covered while the AI writes
    try {
      const res = await fetch('/api/episode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt,
          // the library sounds already downloaded: the writer prefers these
          sfxHave: SFX_LIBRARY.filter((it) => matchEffect(it.name, sfxLib.files)).map((it) => it.name),
          backdrop: look.backdrop,
          bigMap: BIG_MAPS.has(look.backdrop), // a whole town: the story uses several places in it
          name: nameOf(look.cast[0]),
          cast: castInfo(look.cast).map(({ name, gender }) => ({ name, gender })),
          // the choices the shot editor offers, so the answer always fits it
          options: {
            actions: ACTIONS,
            eyes: EYES,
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
      // characters the story brings in get their own tab (with the gender the story gives them)
      const cast = [...look.cast]
      const added = []
      for (const c of data.cast || []) {
        if (cast.length >= MAX_CAST || cast.some((m) => nameOf(m).toLowerCase() === String(c.name).toLowerCase())) continue
        const used = new Set(cast.map((m) => m.id))
        let n = cast.length + 1
        while (used.has(`c${n}`)) n++
        const m = validMember({ id: `c${n}`, name: c.name, gender: c.gender, pitch: 10 }, n - 1)
        cast.push(m)
        added.push(`${m.name} (${m.gender === 'female' ? 'she' : 'he'})`)
      }
      if (added.length) {
        setLook((l) => ({ ...l, cast }))
        // build them now, so the shot planner below already sees everyone
        builtRef.current = JSON.stringify(cast.map((m) => [m.id, m.character]))
        stageRef.current?.setCast(cast.map((m) => ({ id: m.id, config: m.character })))
        watchCast(stageRef.current)
      }
      // the AI names the characters: turn the names into the cast's ids
      const byName = (n) => cast.find((m) => nameOf(m).toLowerCase() === String(n || '').toLowerCase())?.id
      const named = data.shots.map(({ who, with: others, ...s }) => {
        if (cast.length < 2) return s
        const id = byName(who) || cast[0].id
        return { ...s, who: id, with: (others || []).map(byName).filter((w) => w && w !== id) }
      })
      // check every shot's view on the map, and fix the ones that look at nothing
      // (the new cast is not in "look" yet: name them from it)
      const named2 = (id) => {
        const m = cast.find((c) => c.id === id)
        return m ? nameOf(m) : castName(id)
      }
      const fit = await fitToVoice(named, cast)
      const plan = await planShots(stageRef.current, fit.shots, { review: reviewShots, nameOf: named2 })
      if (fit.note) plan.changes.unshift(fit.note)
      setShots(plan.shots)
      seek(0)
      setPlaying(true)
      setEpisode({ state: 'done', title: data.title, message: `${data.shots.length} shots, ${totalSeconds(data.shots).toFixed(1)}s${added.length ? `; new characters: ${added.join(', ')}` : ''}`, setting: data.settingNote || '' })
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
      if (exploreRef.current) return // the keys drive the character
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

  // Click a shot card: pause and move the timeline to where that shot starts.
  const selectShot = (i) => {
    if (!shots[i]) return
    if (placingRef.current != null && placingRef.current !== i) finishPlacing()
    setSelected(i)
    setPlaying(false)
    seek(totalSeconds(shots.slice(0, i)) + 0.001)
  }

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

  // The AI director watches every shot as it will look on the map, compares it
  // with the script, and fixes what does not match or tell the story (and judges
  // the walls the shot planner found: keep, another way, stop short, face the
  // open street, or turn away first).
  async function reviewShots(findings, story) {
    const res = await fetch('/api/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ findings, story, backdrop: look.backdrop }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.message || 'The director could not review the shots.')
    return data
  }

  // a cast member's name by id, for the director
  const castName = (id) => {
    const m = look.cast.find((c) => c.id === id)
    return m ? nameOf(m) : id
  }

  async function renderVideo() {
    const stage = stageRef.current
    if (!stage || renderingRef.current) return
    const [width, height] = SIZES[size]
    let frames = Math.round(total * fps)
    finishPlacing()
    renderingRef.current = true
    playerRef.current.stop()
    setRender({ state: 'rendering', phase: 'Rendering', progress: 0, url: '', error: '' })
    // one bar for the whole render: each phase fills its own stretch of it
    const SPAN = {
      'Rendering characters': [0, 0.03],
      'Rendering backdrop': [0.03, 0.06],
      'Rendering shot plan': [0.06, 0.16],
      'Rendering sound': [0.16, 0.24],
      'Rendering video': [0.24, 0.94],
      'Rendering final mix': [0.94, 0.97],
      'Rendering MP4': [0.97, 1],
    }
    const overall = (text, k = 0) => {
      const [a, b] = SPAN[text] || [0, 0]
      return a + (b - a) * Math.min(1, Math.max(0, k))
    }
    const phase = (text, k) => setRender((r) => ({ ...r, phase: text, part: k ?? 0, progress: Math.max(r.progress, overall(text, k ?? 0)) }))

    // Render at 2× and let ffmpeg scale down: smoother edges than MSAA alone.
    const ss = width * height > 1920 * 1080 ? 1 : 2
    stage.setSize(width * ss, height * ss, 1)

    try {
      phase('Rendering characters')
      await stage.castReady() // the sculpted heads build in the background
      phase('Rendering backdrop')
      await stage.backdropReady() // a model backdrop (street) loads in the background
      // look at every shot on the map first; fix views of blank walls or nothing, then render
      phase('Rendering shot plan', 0)
      const fit = await fitToVoice(shotsRef.current)
      const plan = await planShots(stage, fit.shots, { review: reviewShots, nameOf: castName, onProgress: (i, n) => phase('Rendering shot plan', n ? i / n : 1) })
      // only report what is new (the plan is the same as last time: nothing to say)
      if (fit.note) plan.changes.unshift(fit.note)
      if (JSON.stringify(plan.shots) !== JSON.stringify(shotsRef.current)) {
        setPlanNote({ changes: plan.changes, undo: shotsRef.current })
        shotsRef.current = plan.shots
        setShots(plan.shots)
        frames = Math.round(totalSeconds(plan.shots) * fps) // the plan may have made shots shorter
      } else if (plan.changes.some((c) => c.includes('left as it is'))) setPlanNote({ changes: plan.changes.filter((c) => c.includes('left as it is')), undo: null })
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
      phase('Rendering sound')
      const track = await getSoundtrack(shotsRef.current) // the voice, so subtitles match it in the video too
      phase('Rendering video', 0)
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
        if (i % 5 === 0) phase('Rendering video', i / frames)
      }
      if (pending) await pending

      const { buffer } = await getSoundtrack(shotsRef.current)
      if (buffer && (sound.narrator || sound.effects || sound.music)) {
        phase('Rendering final mix', 0)
        const up = await fetch(`/api/render/${info.id}/audio`, { method: 'POST', body: encodeWav(buffer) })
        if (!up.ok) throw new Error((await up.json().catch(() => ({}))).message || 'Could not add the sound.')
      }

      phase('Rendering MP4', 0)
      const done = await fetch(`/api/render/${info.id}/finish`, { method: 'POST' })
      const result = await done.json()
      if (!done.ok) throw new Error(result.message || 'ffmpeg could not finish the video.')
      setRender({ state: 'done', progress: 1, url: result.url, error: '', file: result.file, show: true })
    } catch (error) {
      setRender({ state: 'error', progress: 0, url: '', error: error.message })
    } finally {
      renderingRef.current = false
      fitRef.current()
    }
  }

  const rendering = render.state === 'rendering'
  const writing = episode.state === 'working' // the AI writing the shots: the picture is covered until they arrive
  // the picture is covered (and the video waits) until the episode, the backdrop and the sound are ready
  coverRef.current = writing || castLoading || backdropLoading || soundState.state === 'building'
  barShownRef.current = barShown && !rendering && placingIdx == null

  return (
    <div className="studio">
      <main className={'stage' + (barShown ? '' : ' bar-hidden')} ref={mountRef} onMouseMove={wakeBar}>
        {picBox && !rendering && exploring && (
          <div
            className="explore"
            ref={exploreElRef}
            style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}
            onPointerDown={(e) => {
              if (e.target.closest('button')) return // the bar's buttons are clicks, not drags
              e.currentTarget.setPointerCapture(e.pointerId)
              e.currentTarget.dataset.x = e.clientX
              e.currentTarget.dataset.y = e.clientY
            }}
            onPointerMove={(e) => {
              if (!e.currentTarget.hasPointerCapture(e.pointerId)) return
              stageRef.current?.dragExplore(e.clientX - Number(e.currentTarget.dataset.x), e.clientY - Number(e.currentTarget.dataset.y))
              e.currentTarget.dataset.x = e.clientX
              e.currentTarget.dataset.y = e.clientY
            }}
          >
            <div className="explore-hint">
              <b>Exploring</b> <span>WASD / arrows walk · Shift run · drag, Q E, R F rotate · wheel, + − zoom{look.cast.length > 1 ? ' · Tab switch' : ''}</span>
              {look.cast.length > 1 && (
                <span className="drive" role="group" aria-label="Who you move">
                  {look.cast.map((m, k) => (
                    <button key={m.id} className={driving === m.id ? 'on' : ''} aria-pressed={driving === m.id} title={`Move ${nameOf(m)} (${k + 1})`} onClick={() => drive(m.id)}>
                      {nameOf(m)}
                    </button>
                  ))}
                </span>
              )}
              <button onClick={() => setExploring(false)}>Done (Esc)</button>
            </div>
          </div>
        )}
        {picBox && !rendering && placingIdx == null && !exploring && (
          <div className="player" style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}>
            <div className="player-hit" onClick={togglePlay} onDoubleClick={toggleFullscreen} />
            <div className={'player-bar' + (barShown ? ' on' : '')}>
              <div className="player-seek">
                {shotStarts(shots).starts.slice(1).map((t, i) => (
                  <span key={i} className="player-mark" style={{ left: (t / (total || 1)) * 100 + '%' }} />
                ))}
                <PlayTime store={playTime}>
                  {(time) => (
                    <>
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
                    </>
                  )}
                </PlayTime>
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
                <PlayTime store={playTime}>
                  {(time) => (
                    <>
                      <span className="player-time">
                        {clock(time)} / {clock(total)}
                      </span>
                      <span className="player-shot">{shots.length ? `Shot ${shotAt(shots, time) + 1} of ${shots.length}` : 'No shots'}</span>
                    </>
                  )}
                </PlayTime>
                <span className="spacer" />
                <button className="player-btn explore-btn" onClick={() => setExploring(true)} title="Explore: walk the character round the place yourself">
                  <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2" fill="none" /><path d="M15.5 8.5l-2 5-5 2 2-5z" fill="currentColor" /></svg>
                </button>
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
        {picBox && render.state === 'done' && render.show && render.url && (
          <div className="result-overlay" style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}>
            <video src={render.url} controls autoPlay />
            <button className="result-close" onClick={() => setRender((r) => ({ ...r, show: false }))} title="Back to the editor">
              ✕ Back to editor
            </button>
          </div>
        )}
        {picBox && (rendering || writing || castLoading || backdropLoading || soundState.state === 'building') && (
          <div className="status-overlay cover" style={{ left: picBox.left, top: picBox.top, width: picBox.width, height: picBox.height }}>
            <div className="status-card big">
              <span className="status-spin" />
              <div>
                <b>
                  {writing
                    ? 'Writing the episode'
                    : rendering
                    ? `${render.phase} · ${Math.round(render.progress * 100)}%`
                    : castLoading
                      ? 'Rendering characters'
                      : backdropLoading
                      ? 'Rendering backdrop'
                      : `Rendering sound · ${Math.round((soundState.progress || 0) * 100)}%`}
                </b>
                {rendering && !writing && (
                  <div className="status-bar">
                    <div style={{ width: Math.round(render.progress * 100) + '%' }} />
                  </div>
                )}
                {!rendering && !writing && !castLoading && !backdropLoading && (
                  <div className="status-bar">
                    <div style={{ width: Math.round((soundState.progress || 0) * 100) + '%' }} />
                  </div>
                )}
                {(writing || ((castLoading || backdropLoading) && !rendering)) && (
                  <div className="status-bar busy">
                    <div />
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
          {episode.state !== 'working' && (
            <p className="episode-note place-note">
              The story is written for the backdrop <b>{look.backdrop}</b>. To set it somewhere else, change the backdrop first.
            </p>
          )}
          {episode.state === 'done' && (
            <p className="episode-note">
              {episode.title ? <b>{episode.title}</b> : null} {episode.message}. Replaces the shot list; edit any shot below.
            </p>
          )}
          {episode.state === 'done' && episode.setting && <p className="episode-note setting-note">Place: {episode.setting}</p>}
          {episode.state === 'error' && <p className="episode-note error">{episode.message}</p>}
        </section>

        <section className="shots">
          <h2>Shots</h2>
          <div className="shot-strip">
            {shots.map((s, i) => (
              <div
                key={i}
                className={'shot-card' + (i === sel ? ' on' : '') + (s.card ? ' text-card' : '')}
                onClick={() => selectShot(i)}
                title="Jump to this shot"
              >
                <div className="shot-card-head">
                  <button className="link" onClick={(e) => { e.stopPropagation(); selectShot(i) }} title="Jump here">
                    {i + 1}
                  </button>
                  <span className="shot-card-sec">{s.seconds}s</span>
                  <span className="spacer" />
                  <button className="icon" onClick={(e) => { e.stopPropagation(); moveShot(i, -1) }} title="Move up">↑</button>
                  <button className="icon" onClick={(e) => { e.stopPropagation(); moveShot(i, 1) }} title="Move down">↓</button>
                  <button className="icon" onClick={(e) => { e.stopPropagation(); removeShot(i) }} title="Delete">×</button>
                </div>
                <div className="shot-card-body">
                  {s.card ? (
                    <b>Text card</b>
                  ) : (
                    <>
                      <b>{s.action}</b>
                      <span>{s.camera} · {s.expression}</span>
                    </>
                  )}
                  {s.part && <span className={'story-part part-' + s.part}>{s.part}</span>}
                  {s.beat && <span className="shot-card-beat">{s.beat}</span>}
                </div>
              </div>
            ))}
          </div>
          {shots.length > 0 && (() => {
            const i = sel
            const s = shots[i]
            if (!s) return null
            return (
          <details className="shot-settings" open>
            <summary>Settings · Shot {i + 1}</summary>
            {!s.card && s.scene && (
              <div className="story-scene">
                Scene: {s.scene}
                {s.plan && <small className="story-plan">{s.plan}</small>}
              </div>
            )}
            {!s.card && s.beat && (
              <div className="story-beat">
                Beat {s.beat}
                {s.part && <span className={'story-part part-' + s.part}>{s.part}</span>}
              </div>
            )}
            <div className="shot">
              <div className="shot-head">
                <button className="link" onClick={() => selectShot(i)} title="Jump here">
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
                  <label className="check" title={`${nameOf(memberOf(look.cast, s))} says the line in their own voice; the narrator adds who said it only when needed`}>
                    <input type="checkbox" checked={!!s.talk} onChange={(e) => updateShot(i, { talk: e.target.checked })} />
                    talk
                  </label>
                )}
                {i > 0 && (
                  <label className="check" title="Glide the camera in from the last shot instead of cutting (shots cut by default)">
                    <input type="checkbox" checked={!!s.blend} onChange={(e) => updateShot(i, { blend: e.target.checked || undefined })} />
                    blend
                  </label>
                )}
                <span className="spacer" />
                <button className="icon" onClick={() => moveShot(i, -1)} title="Move up">↑</button>
                <button className="icon" onClick={() => moveShot(i, 1)} title="Move down">↓</button>
                <button className="icon" onClick={() => removeShot(i)} title="Delete">×</button>
              </div>
              {s.card ? (
                <label className="line">
                  <span>
                    Text card ({LANGS[sound.lang]}): words on black, no picture ·{' '}
                    <select value={s.kind || 'curiosity'} onChange={(e) => updateShot(i, { kind: e.target.value })} title="Why the card is there">
                      <option value="cliffhanger">cliffhanger</option>
                      <option value="curiosity">curiosity</option>
                      <option value="plan">plan (a list: one item per line)</option>
                      <option value="time">time</option>
                    </select>
                  </span>
                  <textarea
                    rows={s.kind === 'plan' ? 5 : 2}
                    value={s.text?.[sound.lang] || ''}
                    placeholder="e.g. Ano ang narinig niya?"
                    onChange={(e) => updateShot(i, { text: { ...s.text, [sound.lang]: e.target.value } })}
                  />
                </label>
              ) : (
              <>
              {look.cast.length > 1 && (
                <div className="cast-row">
                  <label className="select">
                    <span>About</span>
                    <select value={whoOf(s, look.cast)} onChange={(e) => updateShot(i, { who: e.target.value, with: (s.with || []).filter((w) => w !== e.target.value) })}>
                      {look.cast.map((m) => (
                        <option key={m.id} value={m.id}>{nameOf(m)}</option>
                      ))}
                    </select>
                  </label>
                  <span className="cast-with" title="Who else is in the shot: they stand beside, or walk along">
                    with
                    {look.cast.filter((m) => m.id !== whoOf(s, look.cast)).map((m) => (
                      <label key={m.id} className="check">
                        <input
                          type="checkbox"
                          checked={(s.with || []).includes(m.id)}
                          onChange={(e) => updateShot(i, { with: e.target.checked ? [...(s.with || []), m.id] : (s.with || []).filter((w) => w !== m.id) })}
                        />
                        {nameOf(m)}
                      </label>
                    ))}
                  </span>
                  {(s.with || []).length > 0 && (
                    <label className="select" title="Together side by side, or they see each other from a distance (across the street, or far away at the end of it) and look at each other">
                      <select value={s.apart === 'far' ? 'far' : s.apart ? 'apart' : ''} onChange={(e) => updateShot(i, { apart: e.target.value === 'far' ? 'far' : !!e.target.value })}>
                        <option value="">together</option>
                        <option value="apart">apart (~6 m)</option>
                        <option value="far">far (~20 m)</option>
                      </select>
                    </label>
                  )}
                  {(s.with || []).length > 0 && (
                    <Select label="Their face" value={s.otherFace || 'neutral'} options={Object.keys(EXPRESSIONS)} onChange={(v) => updateShot(i, { otherFace: v })} />
                  )}
                </div>
              )}
              <div className="shot-grid">
                <label className="select" title="The story beat this shot films: one small story event (one beat can take several shots)">
                  <span>Beat</span>
                  <input value={s.beat || ''} placeholder="e.g. He notices a silhouette" onChange={(e) => updateShot(i, { beat: e.target.value || undefined })} />
                </label>
                <Select label="Part" value={s.part || 'setup'} options={PARTS} title={PART_HELP} onChange={(v) => updateShot(i, { part: v })} />
                <label className="select" title="Sound effects for this shot, comma-separated (e.g. long wind, door creak). Lasting sounds like wind or rain play under the shot; others play once. The files come from sound/sfx (see Narrator & sound).">
                  <span>Sound effects</span>
                  <input
                    key={`sfx-${i}-${(s.sfx || []).join('|')}`}
                    defaultValue={(s.sfx || []).join(', ')}
                    placeholder="e.g. long wind"
                    onBlur={(e) => {
                      const list = [...new Set(e.target.value.split(',').map((n) => n.toLowerCase().replace(/\s+/g, ' ').trim()).filter((n) => n.length >= 2))].slice(0, 3)
                      if (list.join('|') !== (s.sfx || []).join('|')) updateShot(i, { sfx: list.length ? list : undefined })
                    }}
                    onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
                  />
                </label>
                {BIG_MAPS.has(look.backdrop) && (
                  <label className="select" title="Where on the map this happens. Shots with the same name are in the same place; a new name cuts to another part of the town.">
                    <span>Place</span>
                    <input type="text" maxLength={40} value={s.place || ''} placeholder="e.g. plaza" onChange={(e) => updateShot(i, { place: e.target.value })} />
                  </label>
                )}
                <Select label="Light" value={s.light || 'normal'} options={Object.keys(LIGHTS)} onChange={(v) => updateShot(i, { light: v })} />
                <Select label="Grade" value={s.grade || DEFAULT_GRADE} options={GRADES} onChange={(v) => updateShot(i, { grade: v })} />
              </div>
              <details className="shot-group" open>
                <summary>Character</summary>
                <div className="shot-grid">
                    <Select label="Action" value={s.action} options={ACTIONS} onChange={(v) => updateShot(i, { action: v })} />
                    <Select label="Character facing" value={s.facing} options={Object.keys(FACINGS)} onChange={(v) => updateShot(i, { facing: v })} />
                    <Select label="Eyes" value={s.eyes || 'normal'} options={EYES} title="Slowly open (waking up, coming to) or close (falling asleep, fainting) over the shot" onChange={(v) => updateShot(i, v === 'normal' ? { eyes: undefined } : { eyes: v })} />
                    <Select label="Expression" value={s.expression} options={Object.keys(EXPRESSIONS)} onChange={(v) => updateShot(i, { expression: v })} />
                </div>
              </details>
              <details className="shot-group" open>
                <summary>Camera</summary>
                <div className="shot-grid">
                    <Select label="Camera shot" value={s.camera} options={CAMERAS} title={CAMERA_HELP} onChange={(v) => updateShot(i, { camera: v })} />
                    <Select
                      label="Camera position"
                      value={s.camera === 'pov' || s.camera === 'still' ? 'usual' : orbitName(s.orbit)}
                      options={Object.keys(ORBIT_NAMES)}
                      disabled={s.camera === 'pov' || s.camera === 'still'}
                      title="Swing the camera round him, e.g. to film down the street instead of at a wall"
                      onChange={(v) => updateShot(i, { orbit: ORBIT_NAMES[v] })}
                    />
                    <Select
                      label="Camera effect"
                      value={s.camera === 'pov' ? 'none' : s.move || 'none'}
                      options={CAMERA_MOVES}
                      disabled={s.camera === 'pov'}
                      title={s.camera === 'pov' ? 'POV moves with the eyes: no camera effects' : undefined}
                      onChange={(v) => updateShot(i, { move: v })}
                    />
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
              </details>
              <label className="line">
                <span>
                  {s.talk ? `${nameOf(memberOf(look.cast, s))}'s line` : 'Narrator'} ({LANGS[sound.lang]}) ·{' '}
                  <select
                    value={TONES.includes(s.tone) ? s.tone : ''}
                    disabled={sound.mood !== 'auto'}
                    title={sound.mood !== 'auto' ? 'The narrator emotion is set to one for all lines (Narrator & sound)' : 'How this line is said'}
                    onChange={(e) => updateShot(i, { tone: e.target.value || undefined })}
                  >
                    <option value="">emotion: auto ({toneFor({ ...s, tone: undefined }, s.talk, 'auto')})</option>
                    {TONES.map((k) => (
                      <option key={k} value={k}>{MOODS[k]}</option>
                    ))}
                  </select>
                </span>
                <textarea
                  rows={2}
                  value={s.narration?.[sound.lang] || ''}
                  placeholder="(no line)"
                  onChange={(e) => updateShot(i, { narration: { ...s.narration, [sound.lang]: e.target.value } })}
                />
                {s.talk && s.narration?.[sound.lang]?.trim() && <small className="said">Heard as: {spokenLine(shots, i, sound.lang, { cast: castInfo(look.cast) })}</small>}
              </label>
              </>
              )}
            </div>
          </details>
            )
          })()}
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

        <Panel id="sound" title="Narrator & sound">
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
              <span>Narrator voice</span>
              <select value={sound.voice[sound.lang]} onChange={(e) => setSound({ voice: { ...sound.voice, [sound.lang]: e.target.value } })}>
                {VOICES[sound.lang].map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          {sound.lang === 'en' && sound.voice.en === 'chatterbox' && (
            <div className="direct-row">
              <button onClick={directNarration} disabled={directing || rendering} title="Claude directs every narrator line like a voice director: emotion, speed and pauses for each part of the line">
                {directing ? 'Directing…' : '🎬 Direct narration'}
              </button>
              <small>
                {directNote ||
                  `${shots.filter((s) => directionFor(s, 'en', 'chatterbox', s.narration?.en?.trim())).length} of ${shots.filter((s) => !s.card && !s.talk && s.narration?.en?.trim()).length} narrator lines directed`}
              </small>
            </div>
          )}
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
            Sound effects (footsteps on {surfaceOf(look.backdrop)}{look.backdrop === 'filipino night' ? ', night insects, frogs, owl, tuko, breeze, river and waterfall' : BARRIO_TIME[look.backdrop] ? ', cicadas, breeze, river and waterfall' : ''}, and the script's effects below)
          </label>
          <ScriptEffects shots={shots} lib={sfxLib} onCheck={checkSfx} />
          <SfxLibrary lib={sfxLib} onCheck={checkSfx} />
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
        </Panel>

        <Panel id="cast" title="Characters">
          <div className="cast-cards" role="tablist">
            {look.cast.map((m, k) => {
              const pic = portraits[m.id]
              const stale = pic && pic.key !== JSON.stringify(m.character)
              return (
                <button key={m.id} role="tab" aria-selected={k === castTab} className={k === castTab ? 'cast-card on' : 'cast-card'} onClick={() => setTab(k)} title={`Edit ${nameOf(m)}`}>
                  <span className={stale ? 'pic stale' : 'pic'}>{pic ? <img src={pic.url} alt="" /> : <em>Drawing…</em>}</span>
                  <b>{nameOf(m)}</b>
                  <small>{m.gender === 'female' ? 'she' : 'he'}</small>
                </button>
              )
            })}
            {look.cast.length < MAX_CAST && (
              <button className="cast-card add" onClick={addMember} title="Add a character">
                <span className="pic"><em>+</em></span>
                <b>Add character</b>
                <small>{MAX_CAST - look.cast.length} more</small>
              </button>
            )}
          </div>
          <div className="editing">Editing <b>{nameOf(member)}</b></div>
          <div className="name-row">
            <label className="line name-field">
              <span>Name</span>
              <input type="text" maxLength={30} value={member.name ?? DEFAULT_NAME} onChange={(e) => setMember({ name: e.target.value })} />
            </label>
            <label className="select">
              <span>Is a</span>
              <select value={member.gender} onChange={(e) => setGender(e.target.value)}>
                <option value="male">he (boy)</option>
                <option value="female">she (girl)</option>
              </select>
            </label>
          </div>
          <div className="shot-grid">
            <label className="select">
              <span>Voice ({LANGS[sound.lang]})</span>
              <select value={member.voice[sound.lang]} onChange={(e) => setMember({ voice: { ...member.voice, [sound.lang]: e.target.value } })}>
                {VOICES[sound.lang].map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Voice pitch</span>
              <select value={String(member.pitch)} onChange={(e) => setMember({ pitch: clampPitch(e.target.value) })}>
                {Object.entries(PITCHES).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
          </div>
          <small className="said">
            {nameOf(member)} says the shots marked "talk" in this voice, in every shot. The narrator says who spoke: "{nameOf(member)} said" the first time
            or when someone else spoke last, "{member.gender === 'female' ? 'she' : 'he'} said" after that.
          </small>
          <div className="shot-grid">
            <label className="select">
              <span>Hat</span>
              <select value={member.character.hat || 'none'} onChange={(e) => setChar({ hat: e.target.value })}>
                {HAT_STYLES.map((c) => (
                  <option key={c} value={c}>{HAT_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Clothes</span>
              <select value={member.character.topStyle || 'sweater'} onChange={(e) => setChar({ topStyle: e.target.value })}>
                {TOP_STYLES.map((c) => (
                  <option key={c} value={c}>{TOP_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Hair style</span>
              <select value={member.character.hairCut || 'messy'} onChange={(e) => setChar({ hairCut: e.target.value })}>
                {hairCutsFor(member.gender, member.character.hairCut).map((c) => (
                  <option key={c} value={c}>{HAIR_CUT_LABELS[c]}</option>
                ))}
              </select>
            </label>
          </div>
          <div className="shot-grid">
            <label className="select">
              <span>Face shape</span>
              <select value={member.character.faceShape || 'default'} onChange={(e) => setChar({ faceShape: e.target.value })}>
                {FACE_SHAPES.map((c) => (
                  <option key={c} value={c}>{FACE_SHAPE_LABELS[c]}</option>
                ))}
              </select>
            </label>
            <label className="check">
              <input type="checkbox" checked={!!member.character.beard} onChange={(e) => setChar({ beard: e.target.checked })} />
              Beard
            </label>
            <label className="check">
              <input type="checkbox" checked={!!member.character.mustache} onChange={(e) => setChar({ mustache: e.target.checked })} />
              Mustache
            </label>
          </div>
          <div className="hair-colors">
            <span>Hair color</span>
            {Object.entries(HAIR_COLORS).map(([name, c]) => (
              <button
                key={name}
                className={member.character.hair === c ? 'chip on' : 'chip'}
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
                <input type="color" value={member.character[k]} onChange={(e) => setChar({ [k]: e.target.value })} />
                {label}
              </label>
            ))}
          </div>
          <label className="check">
            <input type="checkbox" checked={!!member.character.glasses} onChange={(e) => setChar({ glasses: e.target.checked })} />
            Glasses
          </label>
          {look.cast.length > 1 && (
            <button className="link danger" onClick={() => removeMember(castTab)}>
              Remove {nameOf(member)}
            </button>
          )}
        </Panel>

        <Panel id="location" title="Location">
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
          <label className="check">
            <input type="checkbox" checked={exploring} onChange={(e) => setExploring(e.target.checked)} />
            Explore (walk the character round the place with the arrow keys / WASD; preview only)
          </label>
        </Panel>

        <Panel id="render" title="Render">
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
              {!render.show && (
                <button className="ghost" onClick={() => setRender((r) => ({ ...r, show: true }))}>
                  ▶ Watch the video
                </button>
              )}
              <a href={render.url} download={render.file}>Download {render.file}</a>
              <small>Saved in video-threejs/renders/</small>
            </div>
          )}
        </Panel>
      </aside>
      <Notes />
    </div>
  )
}

const PARTS = ['setup', 'curiosity', 'rising', 'climax', 'cliffhanger']
const PART_HELP = [
  'Where this beat sits in the episode; it sets the pacing:',
  'setup: calm, long shots, wide then full, no cuts.',
  'curiosity: something is off; a cut to a close-up, then what he sees.',
  'rising: shorter shots, tighter, darker, shakier.',
  'climax: the fastest; short shots, hard cuts, shaky.',
  'cliffhanger: the sudden stop; a held close-up or POV, then the card.',
].join('\n')
// the scene and beat in force at shot i (cards keep the ones before them)
function storyOf(shots, i) {
  for (let k = i; k >= 0; k--) if (!shots[k].card) return { scene: shots[k].scene, beat: shots[k].beat }
  return {}
}
// beats are numbered within their scene
function beatNumber(shots, i) {
  let n = 0
  let beat = null
  const scene = shots[i].scene
  for (let k = 0; k <= i; k++) {
    const s = shots[k]
    if (s.card || s.scene !== scene) continue
    if (s.beat !== beat) (n++, (beat = s.beat))
  }
  return n
}

const CAMERA_HELP = [
  'full: head to toe. Starting to walk or run, two characters meeting, a fall, a fight, an escape, introducing a character.',
  'close: the face. Fear, noticing something, crying, smiling, anger, a line that matters.',
  'wide: the place. Opening a scene or a new place, walking alone, an isolated spot, several characters.',
  'low: looking up. A villain, monster or mysterious figure, a threat coming closer, standing triumphant.',
  'high: looking down. Hurt or lying down, chased, trapped, helpless.',
  'birds eye: from high above, slightly tilted. Lost, a big place from above, the distance to the danger.',
  'pov: through his eyes. Discovering something, looking into the dark, searching, running away.',
].join('\n')

// The playback time, for the few things that show it (see playTime above).
function timeStore() {
  let t = 0
  const subs = new Set()
  return {
    get: () => t,
    set: (v) => {
      if (v === t) return
      t = v
      subs.forEach((f) => f())
    },
    subscribe: (f) => {
      subs.add(f)
      return () => subs.delete(f)
    },
  }
}
function PlayTime({ store, children }) {
  return children(useSyncExternalStore(store.subscribe, store.get))
}

// A folding panel; it remembers whether it was open.
function Panel({ id, title, children }) {
  const store = `chibi-panel-${id}`
  const [open, setOpen] = useState(() => {
    try {
      return localStorage.getItem(store) !== '0'
    } catch {
      return true
    }
  })
  const toggle = () =>
    setOpen((o) => {
      try {
        localStorage.setItem(store, o ? '0' : '1')
      } catch {}
      return !o
    })
  return (
    <section className={open ? 'fold open' : 'fold'}>
      <h2>
        <button type="button" className="fold-head" aria-expanded={open} onClick={toggle}>
          {title}
          <i aria-hidden="true" />
        </button>
      </h2>
      <div className="fold-body" hidden={!open}>
        {children}
      </div>
    </section>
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

// The studio's sound library as a download checklist: what each sound is for,
// ✓ when a file for it is in sound/sfx, else the name to save it as and where to
// look. The script writer uses these names (the downloaded ones first).
function SfxLibrary({ lib, onCheck }) {
  const have = SFX_LIBRARY.filter((it) => matchEffect(it.name, lib.files)).length
  return (
    <details className="sfx-list sfx-library">
      <summary>
        Sound library: {have} of {SFX_LIBRARY.length} downloaded
      </summary>
      <small className="said">
        Download any of these into <code>{lib.dir || 'sound/sfx'}</code>, saved under the name shown (or any name with its words, e.g.
        wind-howling.mp3 for "long wind"). The AI writer uses the ones you have. Pixabay sounds and Freesound CC0 sounds need no credit.
      </small>
      <div className="sfx-head">
        <span />
        <button type="button" className="ghost" onClick={onCheck} title="Look in the sound effects folder again (after you add files)">
          Check again
        </button>
      </div>
      {SFX_GROUPS.map((g) => (
        <div key={g.group}>
          <b className="sfx-group">{g.group}</b>
          <ul>
            {g.items.map((it) => {
              const file = matchEffect(it.name, lib.files)
              return (
                <li key={it.name} className={file ? 'found' : 'missing'}>
                  {file ? '✓ ' : ''}
                  <b>{it.name}</b> <small>{it.use}</small>
                  {file ? (
                    <div className="sfx-file">
                      {file}
                      {matchAll(it.name, lib.files).length > 1 ? ` (+${matchAll(it.name, lib.files).length - 1} more, taken in turn)` : ''}
                    </div>
                  ) : (
                    <div className="sfx-missing">
                      <code>{slugOf(it.name)}.mp3</code> ·{' '}
                      {searchLinks(it.name, it.search).map((l, k) => (
                        <Group key={l.site}>
                          {k ? ' · ' : ''}
                          <a href={l.url} target="_blank" rel="noopener noreferrer">
                            {l.site}
                          </a>
                        </Group>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      ))}
    </details>
  )
}

// The sound effects the script asks for: the file each one uses, or, when there
// is none in sound/sfx yet, what to save and where to look for it. Nothing is
// downloaded by the studio: the user picks the sound and checks its licence.
function ScriptEffects({ shots, lib, onCheck }) {
  const list = effectsOf(shots)
  if (!list.length) return null
  const missing = list.filter((fx) => !matchEffect(fx.name, lib.files)).length
  return (
    <div className="sfx-list">
      <div className="sfx-head">
        <span>
          Sound effects in the script{missing ? ` (${missing} missing)` : ''}
        </span>
        <button type="button" className="ghost" onClick={onCheck} title="Look in the sound effects folder again (after you add a file)">
          Check again
        </button>
      </div>
      <ul>
        {list.map((fx) => {
          const file = matchEffect(fx.name, lib.files)
          return (
            <li key={fx.name} className={file ? 'found' : 'missing'}>
              <b>{fx.name}</b>
              <small>
                {' '}
                shot{fx.shots.length > 1 ? 's' : ''} {fx.shots.map((i) => i + 1).join(', ')} · {isAmbience(fx.name) ? 'plays under the shot' : 'plays once'}
              </small>
              {file ? (
                <div className="sfx-file">✓ {file}</div>
              ) : (
                <div className="sfx-missing">
                  Missing: save it as <code>{slugOf(fx.name)}.mp3</code> in <code>{lib.dir || 'sound/sfx'}</code>. Find one on{' '}
                  {searchLinks(fx.name, SFX_LIBRARY.find((it) => it.name === fx.name)?.search).map((l, k) => (
                    <Group key={l.site}>
                      {k ? ' or ' : ''}
                      <a href={l.url} target="_blank" rel="noopener noreferrer">
                        {l.site}
                      </a>
                    </Group>
                  ))}
                  .
                </div>
              )}
            </li>
          )
        })}
      </ul>
      {missing > 0 && (
        <small className="said">
          Check the licence before you download: the Pixabay content licence, or Freesound sounds marked CC0, need no credit. Freesound
          "Attribution" (CC BY) sounds need the author credited in the video description, and "NonCommercial" ones may not be used in
          paid or client work. A file named with the effect's words (e.g. wind-howling.mp3) is found too.
        </small>
      )}
    </div>
  )
}
