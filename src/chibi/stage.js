import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import { BokehDOFPass } from './bokeh.js'
import { GradePass } from './grade.js'
import { createCharacter, setOutline } from './character.js'
import { riverZ, riverHalf, RIVER } from './forest.js'
import { applyPose, evaluate, setObstacles, STRIDE, inShot, shotsFor, whoOf, turnOf, poseFor, faceFor, stepAround, locate, SPEED, GRADES, DEFAULT_GRADE } from './animate.js'
import { createFilipinoNight, nightSkyTexture, goldenSkyTexture } from './scenery.js'
import { createSchool, daySkyTexture, SCHOOL_LIGHT } from './school.js'
import { STREET_LIGHT } from './street.js'
import { createSunCity, createNeighbourhood, createStreetCity, SUN_CITY_LIGHT, NEIGHBOURHOOD_LIGHT } from './modelCity.js'

// Full 3D scenes (built on first use): the scene, its sky and its light.
const NIGHT_LIGHT = {
  hemi: ['#5b74b8', '#1f2e24', 1.1], key: ['#c8d6ff', 1.9], fill: ['#ffb070', 0.55], rim: ['#dfe8ff', 2.4, [4, 7, -8]],
  env: 0.25, fog: ['#1b2a4c', 14, 58],
}
// The barrio by day: high sun, blue sky, soft blue fill from the sky.
const DAY_LIGHT = {
  hemi: ['#d4e8ff', '#5f7a3c', 1.15], key: ['#fff2dc', 2.7], fill: ['#bcd6ff', 0.5], rim: ['#fff4e0', 1.4, [-3, 6, -8]],
  env: 0.6, fog: ['#c4d8ea', 40, 125], keyPos: [3.5, 8, 5.5],
}
// Golden hour: a low warm sun from the right, long shadows, a cool violet sky fill.
const GOLDEN_LIGHT = {
  hemi: ['#ffcf9e', '#4a3a28', 0.9], key: ['#ffb366', 3.1], fill: ['#8a9ed8', 0.5], rim: ['#ffc27a', 2.6, [-6, 3, -8]],
  env: 0.4, fog: ['#e6a67e', 30, 110], keyPos: [7.5, 3.4, 2.5],
}
// The three barrio backdrops share one built scene (shared), set to their time of day.
const SCENES = {
  'filipino day': { create: createFilipinoNight, shared: 'filipino', time: 'day', sky: daySkyTexture, light: DAY_LIGHT },
  'filipino golden hour': { create: createFilipinoNight, shared: 'filipino', time: 'golden', sky: goldenSkyTexture, light: GOLDEN_LIGHT },
  'filipino night': { create: createFilipinoNight, shared: 'filipino', time: 'night', sky: nightSkyTexture, light: NIGHT_LIGHT },
  'school classroom': { create: () => createSchool('classroom'), sky: daySkyTexture, light: SCHOOL_LIGHT.classroom },
  'school corridor': { create: () => createSchool('corridor'), sky: daySkyTexture, light: SCHOOL_LIGHT.corridor },
  'school campus': { create: () => createSchool('campus'), sky: daySkyTexture, light: SCHOOL_LIGHT.campus },
  street: { create: createStreetCity, sky: daySkyTexture, light: STREET_LIGHT },
  'sun city strip': { create: createSunCity, sky: daySkyTexture, light: SUN_CITY_LIGHT },
  neighbourhood: { create: createNeighbourhood, sky: daySkyTexture, light: NEIGHBOURHOOD_LIGHT },
}

// Studio backdrops: [top of the sky, horizon, floor]; null = a full scene (SCENES)
export const BACKDROPS = {
  'filipino day': null,
  'filipino golden hour': null,
  'filipino night': null,
  'school classroom': null,
  'school corridor': null,
  'school campus': null,
  street: null,
  'sun city strip': null,
  neighbourhood: null,
  coral: ['#d9634f', '#ec8a72', '#e57a63'],
  peach: ['#f3c9ad', '#f8dcc8', '#f2d0b7'],
  mint: ['#7fcfb5', '#bfe8d8', '#a9dfca'],
  lilac: ['#a690e0', '#d4c6f2', '#c3b2ea'],
  sky: ['#6fa8e8', '#cfe3f7', '#bcd6f0'],
}

// Camera presets: [position, look-at target], world space.
const CAMERA_PRESETS = {
  full: [new THREE.Vector3(0, 2.0, 8.4), new THREE.Vector3(0, 1.75, 0)],
  // head and shoulders: far enough that a turned head is still a face, not an ear
  close: [new THREE.Vector3(0, 2.6, 5.8), new THREE.Vector3(0, 2.35, 0)],
  wide: [new THREE.Vector3(3.4, 3.0, 12.5), new THREE.Vector3(0, 1.45, 0)],
  low: [new THREE.Vector3(1.5, 0.6, 6), new THREE.Vector3(0, 1.95, 0)],
  // the reverse of low: above the head looking down on the character
  high: [new THREE.Vector3(1.5, 6.2, 5.2), new THREE.Vector3(0, 1.4, 0)],
  // super wide from high above, tilted about 30° off straight down (not a flat
  // map view): the character small in the scene, the place around him in depth
  'birds eye': [new THREE.Vector3(0, 30, 17), new THREE.Vector3(0, 0.5, 0)],
}

const TILE = 4 // world units of one floor texture repeat

function skyTexture([top, mid]) {
  const c = document.createElement('canvas')
  c.width = 4
  c.height = 512
  const g = c.getContext('2d')
  const grad = g.createLinearGradient(0, 0, 0, 512)
  grad.addColorStop(0, top)
  grad.addColorStop(0.62, mid)
  grad.addColorStop(1, mid)
  g.fillStyle = grad
  g.fillRect(0, 0, 4, 512)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function floorTexture() {
  // Very soft, low-contrast blotches: enough to see walking, not busy.
  const c = document.createElement('canvas')
  c.width = c.height = 512
  const g = c.getContext('2d')
  g.fillStyle = '#ffffff'
  g.fillRect(0, 0, 512, 512)
  let s = 11
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 26; i++) {
    const x = r() * 512
    const y = r() * 512
    const rad = 10 + r() * 26
    for (const [dx, dy] of [[0, 0], [512, 0], [-512, 0], [0, 512], [0, -512]]) {
      const grad = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad)
      grad.addColorStop(0, 'rgba(0,0,0,0.07)')
      grad.addColorStop(1, 'rgba(0,0,0,0)')
      g.fillStyle = grad
      g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2)
    }
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

export function createStage(canvasParent) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.NeutralToneMapping
  renderer.toneMappingExposure = 1.0
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  canvasParent.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.5

  // Soft studio light: warm key, fill, and a rim from behind.
  const hemi = new THREE.HemisphereLight(0xfff6ee, 0xd99c86, 1.0)
  scene.add(hemi)
  const key = new THREE.DirectionalLight(0xfff1e4, 2.2)
  key.position.set(3.5, 7, 5.5)
  key.castShadow = true
  key.shadow.mapSize.set(2048, 2048)
  Object.assign(key.shadow.camera, { left: -3, right: 3, top: 4.5, bottom: -2, near: 1, far: 22 })
  key.shadow.radius = 8
  key.shadow.bias = -0.0003
  key.shadow.normalBias = 0.02
  scene.add(key, key.target)
  const keyBase = key.position.clone() // the key light (and its shadow) follow the character
  const keyDefault = keyBase.clone() // a scene's light may move it (a low sun)
  const fill = new THREE.DirectionalLight(0xffe6dc, 0.6)
  fill.position.set(-5, 2, 4)
  scene.add(fill)
  const rim = new THREE.DirectionalLight(0xfff0e6, 1.6)
  rim.position.set(-3, 5, -6)
  scene.add(rim)

  const floorTex = floorTexture()
  floorTex.repeat.set(80 / TILE, 80 / TILE)
  const floorMat = new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.95 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), floorMat)
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  // Studio lighting, remembered so a plain backdrop can restore it after the night scene.
  const dayLight = [hemi, key, fill, rim].map((l) => ({ l, color: l.color.clone(), intensity: l.intensity, pos: l.position.clone() }))
  const dayHemiGround = hemi.groundColor.clone()

  let skyTex = null
  let farWanted = 100 // how far the camera sees (the street city is big)
  const built = {} // scenes made so far, by backdrop name
  let scenery = null // the one showing, if any
  function setBackdrop(name) {
    skyTex?.dispose()
    for (const s of Object.values(built)) s.group.visible = false
    const spec = SCENES[name]
    if (spec) {
      const id = spec.shared || name
      if (!built[id]) {
        built[id] = spec.create()
        scene.add(built[id].group)
      }
      scenery = built[id]
      scenery.group.visible = true
      if (spec.time) scenery.setTimeOfDay?.(spec.time)
      setObstacles(scenery.obstacles) // its walls, desks, trunks are solid
      ground.visible = false // each scene has its own ground
      skyTex = spec.sky()
      scene.background = skyTex
      const L = spec.light
      hemi.color.set(L.hemi[0])
      hemi.groundColor.set(L.hemi[1])
      hemi.intensity = L.hemi[2]
      key.color.set(L.key[0])
      key.intensity = L.key[1]
      fill.color.set(L.fill[0])
      fill.intensity = L.fill[1]
      fill.position.copy(dayLight[2].pos)
      rim.color.set(L.rim[0])
      rim.intensity = L.rim[1]
      rim.position.set(...L.rim[2])
      keyBase.copy(L.keyPos ? new THREE.Vector3(...L.keyPos) : keyDefault)
      scene.environmentIntensity = L.env
      scene.fog = new THREE.Fog(...L.fog)
      farWanted = L.far || 100
      return
    }
    farWanted = 100
    scenery = null
    setObstacles(null)
    keyBase.copy(keyDefault)
    ground.visible = true
    for (const d of dayLight) {
      d.l.color.copy(d.color)
      d.l.intensity = d.intensity
      d.l.position.copy(d.pos)
    }
    hemi.groundColor.copy(dayHemiGround)
    scene.environmentIntensity = 0.5
    const b = BACKDROPS[name] || BACKDROPS.coral
    skyTex = skyTexture(b)
    scene.background = skyTex
    floorMat.color.set(b[2])
    scene.fog = new THREE.Fog(b[1], 10, 32)
    hemi.groundColor.set(b[2])
  }
  setBackdrop('filipino night')

  // Darkness per shot: scale the backdrop's lights from what setBackdrop chose.
  // Rim and fill fall off slower, so the character keeps a faint outline in the dark.
  const lightBase = new Map()
  let lightFor = null
  let lightLevel = -1
  function applyLight(k) {
    if (lightFor !== skyTex) {
      // backdrop changed: remember its full-light values
      lightFor = skyTex
      lightLevel = -1
      lightBase.clear()
      for (const l of [hemi, key, fill, rim]) lightBase.set(l, l.intensity)
      lightBase.set('env', scene.environmentIntensity)
      lightBase.set('fog', scene.fog.color.clone())
    }
    if (k === lightLevel) return
    lightLevel = k
    const soft = Math.sqrt(k)
    hemi.intensity = lightBase.get(hemi) * k
    key.intensity = lightBase.get(key) * k
    fill.intensity = lightBase.get(fill) * soft
    rim.intensity = lightBase.get(rim) * soft
    scene.environmentIntensity = lightBase.get('env') * k
    scene.backgroundIntensity = 0.15 + 0.85 * k
    scene.fog.color.copy(lightBase.get('fog')).multiplyScalar(0.2 + 0.8 * k)
    scenery?.setDarkness(k)
  }

  // The cast: one or more characters, in a fixed order (the order of the tabs).
  // members = [{ id, chibi, key }]; `chibi` is the one the shot is about (POV
  // looks through its eyes); api.chibi stays the first one.
  let members = [{ id: 'c1', chibi: createCharacter(), key: '' }]
  scene.add(members[0].chibi.root)
  let chibi = members[0].chibi
  function setCast(list) {
    const keep = new Map(members.map((m) => [m.id, m]))
    const next = list.map(({ id, config }) => {
      const key = JSON.stringify(config)
      const old = keep.get(id)
      if (old && old.key === key) {
        keep.delete(id)
        return old
      }
      const m = { id, chibi: createCharacter(config), key }
      scene.add(m.chibi.root)
      return m
    })
    for (const m of keep.values()) {
      scene.remove(m.chibi.root)
      m.chibi.dispose()
    }
    members = next.length ? next : members
    chibi = members[0].chibi
    api.chibi = chibi
  }
  // one character only (older callers)
  function setCharacter(config) {
    setCast([{ id: members[0]?.id || 'c1', config }])
  }
  const castReady = () => Promise.all(members.map((m) => m.chibi.ready))

  const camera = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100)
  const camPos = new THREE.Vector3()
  const camTarget = new THREE.Vector3()
  const charPos = new THREE.Vector3() // where the character is drawn (it moves in still shots)
  const focusPoint = new THREE.Vector3()

  // Free camera for looking around in the preview. Renders always use the shot camera.
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enabled = false
  controls.enableDamping = true
  let freeOn = false
  function setFreeCamera(on) {
    freeOn = on
    if (placing) return
    controls.enabled = on
    if (on) controls.target.copy(camTarget)
  }

  // ---------- placing a still camera ----------
  // Two modes, so a drag does one thing only:
  //   'character': drag anywhere to slide the character along the ground (at
  //                DRAG_GAIN of the cursor's speed, for fine placing)
  //   'view':      the orbit controls (left turns, right slides, wheel zooms)
  // Arrow keys nudge whichever is selected: left/right sideways on screen,
  // up/down away/toward the camera; Shift for bigger steps.
  // onStart([x, z]) reports each new character start.
  const DRAG_GAIN = 0.35
  const NUDGE = 0.05
  const NUDGE_BIG = 0.4
  let placing = null
  const ray = new THREE.Raycaster()
  const ndc = new THREE.Vector2()
  const hit = new THREE.Vector3()
  const dragPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.8) // about hip height
  const r2 = (v) => Math.round(v * 100) / 100
  function groundAt(e, out) {
    const r = renderer.domElement.getBoundingClientRect()
    ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1)
    ray.setFromCamera(ndc, camera)
    return ray.ray.intersectPlane(dragPlane, out)
  }
  function moveStart(dx, dz) {
    placing.start = [r2(placing.start[0] + dx), r2(placing.start[1] + dz)]
    placing.onStart(placing.start)
  }
  function onPlaceDown(e) {
    if (!placing || placing.mode !== 'character' || e.button !== 0) return
    e.stopImmediatePropagation()
    e.preventDefault()
    if (!groundAt(e, hit)) return
    placing.last = hit.clone()
    try {
      renderer.domElement.setPointerCapture(e.pointerId) // keep the drag even off the canvas
    } catch {
      /* pointer already gone: the drag still ends on pointerup */
    }
    renderer.domElement.style.cursor = 'grabbing'
  }
  function onPlaceMove(e) {
    if (!placing?.last || !groundAt(e, hit)) return
    moveStart((hit.x - placing.last.x) * DRAG_GAIN, (hit.z - placing.last.z) * DRAG_GAIN)
    placing.last.copy(hit)
  }
  function onPlaceUp() {
    if (!placing?.last) return
    placing.last = null
    renderer.domElement.style.cursor = placing.mode === 'character' ? 'grab' : ''
  }
  const _fwd = new THREE.Vector3()
  const _side = new THREE.Vector3()
  function onPlaceKey(e) {
    if (!placing) return
    const tag = document.activeElement?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
    const keys = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] }
    const k = keys[e.key]
    if (!k) return
    e.preventDefault()
    const step = e.shiftKey ? NUDGE_BIG : NUDGE
    // screen directions on the ground: forward = away from the camera
    camera.getWorldDirection(_fwd).setY(0)
    if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1) // looking straight down
    _fwd.normalize()
    _side.crossVectors(_fwd, THREE.Object3D.DEFAULT_UP).normalize()
    const dx = (_side.x * k[0] + _fwd.x * k[1]) * step
    const dz = (_side.z * k[0] + _fwd.z * k[1]) * step
    if (placing.mode === 'character') moveStart(dx, dz)
    else {
      camera.position.x += dx
      camera.position.z += dz
      controls.target.x += dx
      controls.target.z += dz
    }
  }
  renderer.domElement.addEventListener('pointerdown', onPlaceDown, { capture: true })
  renderer.domElement.addEventListener('pointermove', onPlaceMove)
  renderer.domElement.addEventListener('pointerup', onPlaceUp)
  renderer.domElement.addEventListener('pointercancel', onPlaceUp)
  window.addEventListener('keydown', onPlaceKey)

  function setPlaceMode(mode) {
    if (!placing) return
    placing.mode = mode
    placing.last = null
    controls.enabled = mode === 'view'
    renderer.domElement.style.cursor = mode === 'character' ? 'grab' : ''
  }

  // view: { pos, target } or none yet (starts framed on the character like 'full')
  function startPlacing({ view, start, onStart, mode = 'character' }) {
    placing = { onStart, start: [start?.[0] || 0, start?.[1] || 0] }
    const [pos, target] = stillView(view, start)
    camera.position.copy(pos)
    controls.target.copy(target)
    controls.update()
    setPlaceMode(mode)
  }
  function setPlaceStart(start) {
    if (placing) placing.start = [start?.[0] || 0, start?.[1] || 0]
  }
  function stopPlacing() {
    const view = { pos: camera.position.toArray().map(r2), target: controls.target.toArray().map(r2) }
    placing = null
    controls.enabled = freeOn
    renderer.domElement.style.cursor = ''
    return view
  }
  function stillView(view, start) {
    if (view) return [new THREE.Vector3().fromArray(view.pos), new THREE.Vector3().fromArray(view.target)]
    const o = new THREE.Vector3(start?.[0] || 0, 0, start?.[1] || 0)
    return [CAMERA_PRESETS.full[0].clone().add(o), CAMERA_PRESETS.full[1].clone().add(o)]
  }

  // Post: multisampled HDR target → ambient occlusion → depth of field → tone mapping/sRGB.
  const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 })
  const composer = new EffectComposer(renderer, target)
  composer.addPass(new RenderPass(scene, camera))
  const gtao = new GTAOPass(scene, camera, 1, 1)
  gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.2, thickness: 1.2, scale: 1.1, samples: 16 })
  gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 })
  gtao.blendIntensity = 0.85
  // The AO pass draws the scene's depth and normals with every surface solid, so
  // glow sprites, light pools and window spills (see-through, no depth) would
  // become dark squares of fake shadow. Leave them out of it, as three already
  // does for points and lines.
  gtao._overrideVisibility = function () {
    const cache = this._visibilityCache
    this.scene.traverse((o) => {
      if (!o.visible) return
      const m = o.material
      const glow = o.isSprite || (m && !Array.isArray(m) && m.transparent && (m.depthWrite === false || m.blending === THREE.AdditiveBlending))
      if (o.isPoints || o.isLine || o.isLine2 || glow) {
        o.visible = false
        cache.push(o)
      }
    })
  }
  composer.addPass(gtao)
  const dof = new BokehDOFPass(scene, camera)
  composer.addPass(dof)
  composer.addPass(new OutputPass())
  const grade = new GradePass()
  grade.enabled = false
  composer.addPass(grade)
  let useAO = true
  let dofStrength = 0

  // A camera move at progress u (0..1) of its shot, applied to an angle's [position, target].
  //   pan:        glides sideways past the character, left to right
  //   zoom:       pushes in toward the character
  //   rotate 360: a slow, steady orbit around the character, one full turn every ORBIT_SECONDS
  //               (a shot that long shows the whole 360; shorter shots show part of it)
  const _right = new THREE.Vector3()
  const ORBIT_SECONDS = 30
  function applyCameraMove(pos, target, move, u, sec = 0) {
    const e = u * u * (3 - 2 * u) // ease in and out
    if (move === 'pan') {
      _right.subVectors(target, pos).cross(THREE.Object3D.DEFAULT_UP).setY(0)
      if (_right.lengthSq() < 1e-6) _right.set(1, 0, 0) // looking straight down
      _right.normalize()
      pos.addScaledVector(_right, (e - 0.5) * 4)
      target.addScaledVector(_right, (e - 0.5) * 1.2)
    } else if (move === 'zoom') {
      // push in, but never closer than a head-and-shoulders close-up
      const d = pos.distanceTo(target)
      const to = Math.max(d * 0.5, Math.min(d, 4.8))
      pos.lerp(target, ((d - to) / d) * e)
    } else if (move === 'rotate 360') {
      // ease in over the first second, then a constant slow turn
      const ramp = Math.min(sec, 1)
      const a = ((sec - ramp + (ramp * ramp) / 2) / ORBIT_SECONDS) * Math.PI * 2
      const dx = pos.x - target.x
      const dz = pos.z - target.z
      pos.x = target.x + dx * Math.cos(a) + dz * Math.sin(a)
      pos.z = target.z - dx * Math.sin(a) + dz * Math.cos(a)
    }
  }
  const _p = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()]
  const _lieHead = new THREE.Vector3()
  const _lieDir = new THREE.Vector3()
  const _lieCam = new THREE.Vector3()
  const _lieUp = new THREE.Vector3()
  let povBlend = 0 // 1 while the shot camera looks through the eyes

  // POV: just in front of the eyes, looking the way the body faces. It does not
  // follow the head's own bounce (a quick jolt on every footfall); instead it
  // sways slowly on a diagonal, the way a running head moves: up and to the
  // right, down through the middle, up and to the left. One full side-to-side
  // swing takes two strides, so it rises and dips at a quarter of the footfall
  // rate (POV_RATE) and the view rocks gently instead of jolting.
  // A slight tilt rides with the swing. Walking sways less than running.
  // Pure function of t (renders are exact). POV has no camera effects, drift or blur.
  const POV_SWAY = { walk: [0.035, 0.018, 0.006], run: [0.07, 0.04, 0.012] } // [side, up, tilt in radians]
  const POV_RATE = 1 // swing speed: 2 = one swing per stride (as fast as the body), 1 = half that
  const HEAD_REST_Y = 1.6 // the head joint's height standing still
  const povPos = new THREE.Vector3()
  const povTarget = new THREE.Vector3()
  let povRoll = 0
  const _q = new THREE.Quaternion()
  const _root = new THREE.Vector3()
  const _povSide = new THREE.Vector3()
  function updatePov(yaw, t, gait) {
    chibi.joints.root.getWorldPosition(_root)
    _q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, yaw)
    let side = 0
    let up = 0
    povRoll = 0
    for (const kind of ['walk', 'run']) {
      const w = gait?.[kind] || 0
      if (w < 0.001) continue
      const [a, b, r] = POV_SWAY[kind]
      const ph = t * STRIDE[kind] * Math.PI * POV_RATE // slower than the feet: the view rocks, not jolts
      const s = Math.sin(ph)
      side += w * a * s
      up += w * b * (s * s - 0.5) // highest out at each side, lowest passing the middle
      povRoll += w * r * s
    }
    _povSide.set(1, 0, 0).applyQuaternion(_q)
    povPos.set(_root.x, HEAD_REST_Y + up, _root.z)
    povPos.add(new THREE.Vector3(0, 0.72, 1.12).applyQuaternion(_q)) // eye height, past the face
    povPos.addScaledVector(_povSide, side)
    povTarget.copy(povPos).add(new THREE.Vector3(0, -0.4, 8).applyQuaternion(_q))
    povTarget.addScaledVector(_povSide, side * 0.5) // the gaze swings a little with the head
    povTarget.y += up * 0.5
  }

  // Handheld shake: a few smooth wobbles at unrelated speeds, so it never repeats
  // visibly; a function of t only, so renders are exact.
  function shake(t, seed) {
    return Math.sin(t * 2.1 + seed) * 0.5 + Math.sin(t * 3.7 + seed * 2.3) * 0.3 + Math.sin(t * 7.9 + seed * 4.1) * 0.15 + Math.sin(t * 13.3 + seed * 1.7) * 0.05
  }

  // Pose everything for time t. Pure: the same t always gives the same frame.
  // Where each character of a shot stands, as an offset from the group's place:
  // side by side in cast order, along the camera's left-right (standing) or
  // across the way they walk (moving), centred on the group.
  const GAP = 2.5 // the big chibi heads need room
  const MOVING = new Set(['walk', 'run', 'slide', 'run to walk'])
  function layoutOf(shot, yaw) {
    const out = new Map()
    if (!shot) return out
    const ids = members.map((m) => m.id)
    const here = members.filter((m) => inShot(shot, m.id, ids.map((id) => ({ id })))).map((m) => m.id)
    const o = ((Number(shot.orbit) || 0) * Math.PI) / 180 + turnOf(shot)
    let ax = Math.cos(o)
    let az = -Math.sin(o)
    if (MOVING.has(shot.action)) {
      // side by side across the way they go, still left to right on screen
      let px = Math.cos(yaw)
      let pz = -Math.sin(yaw)
      if (px * ax + pz * az < 0) (px = -px), (pz = -pz)
      // walking across the picture, side by side would hide one behind the
      // other: stagger them (one a little ahead) so the camera sees both
      const mx = px * 0.6 + ax * 0.8
      const mz = pz * 0.6 + az * 0.8
      const len = Math.hypot(mx, mz) || 1
      ax = mx / len
      az = mz / len
    }
    if (shot.apart && here.length > 1) return apartOf(shot, yaw, here, out)
    // mirror (set by the shot planner): the other way round, so everyone keeps
    // their side of the screen from the shot before (the 180° rule)
    const flip = shot.mirror ? -1 : 1
    here.forEach((id, k) => {
      const d = (k - (here.length - 1) / 2) * GAP * flip
      out.set(id, { x: ax * d, z: az * d })
    })
    return out
  }

  // "apart": they see each other from a distance (he spots her across the
  // street). The shot's character stays put; standing, each other one is
  // APART m away, further into the scene and to one side (left if they come
  // before in the cast, right if after), so the camera sees both and they
  // face each other. Moving, the others follow some way behind.
  const APART = 6
  const APART_FAR = 20
  let groupAt = { x: 0, z: 0 } // the group's place on the map (travel), for the wall check
  function blockedAt(x, z) {
    const o = scenery?.obstacles
    if (!o) return false
    const wx = groupAt.x + x
    const wz = groupAt.z + z
    if (o.walkable && !o.walkable(wx, wz)) return true
    for (const [x0, z0, x1, z1] of o.boxes || []) if (wx > x0 - 0.4 && wx < x1 + 0.4 && wz > z0 - 0.4 && wz < z1 + 0.4) return true
    return false
  }
  function apartOf(shot, yaw, here, out) {
    const cast = members.map((m) => ({ id: m.id }))
    const who = whoOf(shot, cast)
    const order = members.map((m) => m.id)
    out.set(who, { x: 0, z: 0 })
    const D = shot.apart === 'far' ? APART_FAR : APART // "far": seen from far away (the end of the street)
    const o = ((Number(shot.orbit) || 0) * Math.PI) / 180 + turnOf(shot)
    const fx = -Math.sin(o) // into the scene, away from the camera
    const fz = -Math.cos(o)
    const rx = Math.cos(o) // the camera's right
    const rz = -Math.sin(o)
    let k = 0
    for (const id of here) {
      if (id === who) continue
      k++
      let spot
      if (MOVING.has(shot.action)) {
        // following: behind on the way they go, a little to the side
        const hx = Math.sin(yaw)
        const hz = Math.cos(yaw)
        spot = (side) => ({ x: -hx * D * 0.8 * k + rx * side * 2.2, z: -hz * D * 0.8 * k + rz * side * 2.2 })
      } else if (shot.camera === 'pov') {
        // through his eyes: the other is out in front, where he looks, a little to the side
        const hx = Math.sin(yaw)
        const hz = Math.cos(yaw)
        spot = (side, d = D) => ({ x: hx * d + rx * side * d * 0.12 * k, z: hz * d + rz * side * d * 0.12 * k })
      } else if (shot.camera === 'close' || shot.talk) {
        // a close-up or a line: the reverse shot. The other is on the camera's
        // side (same screen side as in the wide), so we see his face looking at them
        spot = (side, d = D) => ({ x: -fx * d * 0.8 + rx * side * d * 0.5 * k, z: -fz * d * 0.8 + rz * side * d * 0.5 * k })
      } else {
        // far: deep in the picture, past him (small, at the end of the street);
        // else across from him, to one side
        const [ahead, across] = shot.apart === 'far' ? [0.92, 0.22] : [0.55, 0.75]
        spot = (side, d = D) => ({ x: fx * d * ahead + rx * side * d * across * k, z: fz * d * ahead + rz * side * d * across * k })
      }
      const side = (order.indexOf(id) < order.indexOf(who) ? -1 : 1) * (shot.mirror ? -1 : 1)
      // not inside a wall or off the map: the other side, then nearer
      let p = spot(side)
      for (const [sd, d] of [[-side, D], [side, D * 0.6], [-side, D * 0.6], [side, APART * 0.6]]) {
        if (!blockedAt(p.x, p.z)) break
        p = MOVING.has(shot.action) ? spot(sd) : spot(sd, d)
      }
      out.set(id, p)
    }
    return out
  }
  const _off = { x: 0, z: 0 }
  function offsetAt(l0, l1, id, w) {
    const a = l0.get(id)
    const b = l1.get(id)
    if (a && b) return { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w }
    return b || a || _off
  }
  const CAM_SHIFT = { close: 1, pov: 0, full: 0.6 } // how far the camera follows the speaker off the centre
  let castCamShift = { x: 0, z: 0 }
  let castTurn = 0 // close-ups and lines: the camera follows where the speaker really looks

  // Where everyone stands on the map, shot by shot, in world coordinates (the
  // frame of travel). A character keeps their spot through a scene: a cut to
  // someone else moves nobody, and nobody vanishes from a scene they are in.
  // A new scene (another scene name or place, or a jump) starts afresh. A walk
  // or run moves only the ones walking, from where they stood; the others stay.
  //   entry: { moving, present: Set, fixed: Map id -> world spot (standing, or
  //            the ones not walking), movers: Map id -> spot - formation at the
  //            start (walking), who, look: the speaker's gaze yaw | null, yaw }
  const modeOf = (s) => (s.apart === 'far' ? 'far' : s.apart ? 'apart' : 'together')
  let spotsCache = { key: '', plan: [] }
  function spotsOf(shots) {
    const key = `${members.map((m) => m.id).join(',')}|${scenery ? scenery.name || 'map' : ''}|${JSON.stringify(shots)}`
    if (spotsCache.key === key) return spotsCache.plan
    const cast = members.map((m) => ({ id: m.id }))
    const keepGroup = groupAt
    const world = new Map()
    const plan = []
    let prevPic = null
    let lastGroupMode = null // the distance of the last standing shot with several people
    let t = 0
    shots.forEach((s, i) => {
      const start = t
      const len = Number(s.seconds) || 0
      t += len
      if (s.card) {
        plan.push(plan[i - 1] || { moving: false, present: new Set(), fixed: new Map(), movers: new Map(), look: null })
        return
      }
      const fresh = !prevPic || s.jump || (s.scene || '') !== (prevPic.scene || '') || (s.place || '') !== (prevPic.place || '')
      if (fresh) {
        world.clear()
        lastGroupMode = null
      }
      prevPic = s
      const here = members.filter((m) => inShot(s, m.id, cast)).map((m) => m.id)
      const who = whoOf(s, cast)
      const st0 = evaluate(shots, start + 1e-3)
      if (MOVING.has(s.action)) {
        groupAt = { x: st0.travel.x, z: st0.travel.z }
        const lay0 = layoutOf(s, st0.pose.yaw)
        const movers = new Map()
        for (const id of here) {
          const o = lay0.get(id) || _off
          const was = world.get(id)
          movers.set(id, was ? { x: was.x - (st0.travel.x + o.x), z: was.z - (st0.travel.z + o.z) } : { x: 0, z: 0 })
        }
        const fixed = new Map([...world].filter(([id]) => !movers.has(id)))
        plan.push({ moving: true, present: new Set([...world.keys(), ...here]), fixed, movers, who, look: null })
        // where the walkers end up (the others join the one the shot is about)
        const stE = evaluate(shots, start + len - 1e-3)
        groupAt = { x: stE.travel.x, z: stE.travel.z }
        const layE = layoutOf(s, stE.pose.yaw)
        for (const id of here) {
          const o = layE.get(id) || _off
          const d = id === who ? movers.get(id) : { x: 0, z: 0 }
          world.set(id, { x: stE.travel.x + o.x + d.x, z: stE.travel.z + o.z + d.z })
        }
        return
      }
      groupAt = { x: st0.travel.x, z: st0.travel.z }
      const lay = layoutOf(s, st0.pose.yaw)
      const at = (id) => {
        const o = lay.get(id) || _off
        return { x: st0.travel.x + o.x, z: st0.travel.z + o.z }
      }
      // a new distance between them (together / apart / far) re-places the others round the speaker
      const changed = here.length > 1 && lastGroupMode !== null && lastGroupMode !== modeOf(s)
      if (here.length > 1) lastGroupMode = modeOf(s)
      const ref = [who, ...here].find((id) => world.has(id))
      if (!ref) for (const id of here) world.set(id, at(id))
      else {
        const a = at(ref)
        const w = world.get(ref)
        for (const id of here) {
          if (world.has(id) && !(changed && id !== ref)) continue
          const p = at(id)
          world.set(id, { x: p.x + w.x - a.x, z: p.z + w.z - a.z })
        }
      }
      // apart: the speaker looks at the nearest other one in the shot
      let look = null
      if (s.apart && here.length > 1 && world.has(who)) {
        const me = world.get(who)
        let best = Infinity
        for (const id of here) {
          if (id === who || !world.has(id)) continue
          const p = world.get(id)
          const d = Math.hypot(p.x - me.x, p.z - me.z)
          if (d < best) (best = d), (look = Math.atan2(p.x - me.x, p.z - me.z))
        }
      }
      plan.push({ moving: false, present: new Set(world.keys()), fixed: new Map(world), movers: new Map(), who, look, yaw: st0.pose.yaw })
    })
    groupAt = keepGroup
    spotsCache = { key, plan }
    return plan
  }
  // the shots as seen by someone in the scene but not in a shot: standing there
  const restCache = new Map()
  function restFor(shots, id, cast) {
    const key = id
    const hit = restCache.get(key)
    if (hit && hit.shots === shots) return hit.list
    const list = shots.map((s) => (s.card || inShot(s, id, cast) ? s : { ...s, action: 'idle', expression: s.otherFace || 'neutral', talk: false, eyes: undefined }))
    restCache.set(key, { shots, list })
    return list
  }
  // A plan entry as offsets from where the group is now (travel), at progress
  // u (0..1) through its shot; walkers who join the speaker close the gap.
  function offsetsOf(entry, shot, yaw, travel, u) {
    const out = new Map()
    if (!entry) return out
    for (const [id, w] of entry.fixed) out.set(id, { x: w.x - travel.x, z: w.z - travel.z })
    if (entry.moving) {
      const lay = layoutOf(shot, yaw)
      const join = 1 - THREE.MathUtils.smoothstep(u, 0, 0.6)
      for (const [id, d] of entry.movers) {
        const o = lay.get(id) || _off
        const k = id === entry.who ? 1 : join
        out.set(id, { x: o.x + d.x * k, z: o.z + d.z * k })
      }
    }
    return out
  }

  function poseCast(shots, t, state) {
    const cast = members.map((m) => ({ id: m.id }))
    if (members.length === 1) {
      const m = members[0]
      m.chibi.root.visible = true
      applyPose(m.chibi.joints, state.pose)
      m.chibi.updateFace(state.face)
      m.chibi.joints.root.position.x += charPos.x
      m.chibi.joints.root.position.z += charPos.z
      chibi = m.chibi
      lastSpots = new Map([[m.id, { x: state.travel.x + charPos.x, z: state.travel.z + charPos.z, yaw: m.chibi.joints.root.rotation.y }]])
      lastWho = m.id
      castCamShift = { x: 0, z: 0 }
      castTurn = 0
      return
    }
    const cur = shots[state.index]
    const prev = state.index > 0 ? shots[state.index - 1] : cur
    const w = state.camera.w
    const yaw = state.pose.yaw
    const plan = spotsOf(shots)
    groupAt = { x: state.travel.x, z: state.travel.z } // for the wall check of where they stand
    const pc = plan[state.index]
    const pp = state.index > 0 ? plan[state.index - 1] : pc
    const u = Math.min(1, Math.max(0, Number(state.camera.u ?? 1))) // progress through the shot
    const l0 = offsetsOf(pp, prev, yaw, state.travel, 1)
    const l1 = offsetsOf(pc, cur, yaw, state.travel, u)
    const shown = w < 0.5 ? prev : cur
    const shownPlan = w < 0.5 ? pp : pc
    const speakerId = whoOf(shown, cast)
    const base = scenery?.groundAt ? scenery.groundAt(state.travel.x, state.travel.z) : 0
    lastSpots = new Map()
    lastWho = speakerId
    for (const m of members) {
      // everyone in the scene so far is there, in the shot or not
      const inThis = inShot(shown, m.id, cast)
      const here = inThis || !!shownPlan?.present.has(m.id)
      m.chibi.root.visible = here
      if (!here) continue
      // in the scene but not in this shot: standing still where they are
      const own = inThis ? shotsFor(shots, m.id, cast) : restFor(shots, m.id, cast)
      const st = own === shots ? state : evaluate(own, t)
      applyPose(m.chibi.joints, st.pose)
      m.chibi.updateFace(st.face)
      const off = offsetAt(l0, l1, m.id, w)
      const j = m.chibi.joints.root
      j.position.x += charPos.x + off.x
      j.position.z += charPos.z + off.z
      if (scenery?.groundAt) {
        // stand on the ground where they are (a hill or a kerb in a city)
        const dy = scenery.groundAt(state.travel.x + off.x, state.travel.z + off.z) - base
        j.position.y += THREE.MathUtils.clamp(dy, -0.6, 0.6)
      }
      // apart and standing: they look at each other (the one the shot is about
      // at the nearest other, the others at them)
      const sp = offsetAt(l0, l1, speakerId, w)
      const far = Math.hypot(sp.x - off.x, sp.z - off.z) > 4
      if (shown.apart && !MOVING.has(shown.action) && m.id === speakerId) {
        if (shownPlan?.look != null) j.rotation.y = shownPlan.look
      } else if (m.id !== speakerId && (!inThis || (shown.apart && !MOVING.has(shown.action)) || (far && !MOVING.has(shown.action)))) {
        // apart, or across the street: they look at the one the shot is about
        j.rotation.y = Math.atan2(sp.x - off.x, sp.z - off.z)
      } else if (m.id !== speakerId && !MOVING.has(shown.action)) {
        // standing and not the one the shot is about: turn toward them, half to the camera
        const toward = Math.atan2(sp.x - off.x, sp.z - off.z)
        const camYaw = ((Number(shown.orbit) || 0) * Math.PI) / 180 + turnOf(shown)
        let d = toward - camYaw
        d = Math.atan2(Math.sin(d), Math.cos(d))
        j.rotation.y = camYaw + d * 0.6
      }
      lastSpots.set(m.id, { x: state.travel.x + charPos.x + off.x, z: state.travel.z + charPos.z + off.z, yaw: j.rotation.y })
    }
    chibi = (members.find((m) => m.id === speakerId) || members[0]).chibi
    // the camera favours the one the shot is about
    // (fully on them when they stand away from the group's centre)
    const shiftOf = (shot, l) => {
      const o = l.get(whoOf(shot, cast)) || _off
      const k = Math.hypot(o.x, o.z) > 3.5 ? 1 : CAM_SHIFT[shot?.camera] ?? 0.35
      return { x: o.x * k, z: o.z * k }
    }
    const a = shiftOf(prev, l0)
    const b = shiftOf(cur, l1)
    castCamShift = { x: a.x + (b.x - a.x) * w, z: a.z + (b.z - a.z) * w }
    // a close-up or a line, apart: the camera turns with where the speaker looks,
    // so "front" is still their face (and the one they look at is behind us)
    const turnOfPlan = (shot, e) => (e && e.look != null && (shot.camera === 'close' || shot.talk) ? Math.atan2(Math.sin(e.look - e.yaw), Math.cos(e.look - e.yaw)) : 0)
    const r0 = turnOfPlan(prev, pp)
    const r1 = turnOfPlan(cur, pc)
    castTurn = r0 + Math.atan2(Math.sin(r1 - r0), Math.cos(r1 - r0)) * w
  }

  // Every character of the cast is in the scene: a shot is about one of them,
  // and the others are in it too (standing with the group, or walking along).
  let everyoneCache = { shots: null, ids: '', list: null }
  function withEveryone(shots) {
    const ids = members.map((m) => m.id)
    const key = ids.join(',')
    if (everyoneCache.shots === shots && everyoneCache.ids === key) return everyoneCache.list
    const cast = ids.map((id) => ({ id }))
    const list = ids.length < 2 ? shots : shots.map((sh) => (sh.card ? sh : { ...sh, with: ids.filter((id) => id !== whoOf(sh, cast)) }))
    everyoneCache = { shots, ids: key, list }
    return list
  }

  function setTime(shotsIn, t, { moveCamera = true } = {}) {
    const shots = withEveryone(shotsIn)
    const state = evaluate(shots, t)
    groupAtTravel = { x: state.travel.x, z: state.travel.z }
    const st = state.stage
    charPos.set(st.char.x, 0, st.char.z)
    poseCast(shots, t, state)
    key.position.copy(keyBase).add(charPos)
    key.target.position.copy(charPos)
    // Scroll the floor under the character (treadmill), wrapped to one tile.
    const mod = (v) => ((v % TILE) + TILE) % TILE
    ground.position.x = -mod(state.travel.x)
    ground.position.z = -mod(state.travel.z)
    scenery?.update(state.travel, t)
    applyLight(state.light)
    grade.setWeights(state.grade)

    if ((controls.enabled || placing) && moveCamera !== 'force') {
      if (controls.enabled) controls.update()
      for (const m of members) m.chibi.joints.head.visible = true // free camera: never through the eyes
    } else if (moveCamera) {
      const c = state.camera
      // through the eyes: where they really look (apart, at the other one)
      if (c.from === 'pov' || c.to === 'pov') updatePov(members.length > 1 ? chibi.joints.root.rotation.y : state.pose.yaw, t, state.gait)
      // looking out through the eyes, the character's own head (hair, bangs, hat
      // brim) would sit right at the lens and flicker in and out as it bobs: hidden
      const inPov = c.w < 0.5 ? c.from === 'pov' : c.to === 'pov'
      povBlend = THREE.MathUtils.lerp(c.from === 'pov' ? 1 : 0, c.to === 'pov' ? 1 : 0, c.w)
      for (const m of members) m.chibi.joints.head.visible = !inPov || m.chibi !== chibi
      const presetOf = (name) => (name === 'pov' ? [povPos, povTarget] : CAMERA_PRESETS[name] || CAMERA_PRESETS.full)
      const [a0, b0] = presetOf(c.from)
      const [a1, b1] = presetOf(c.to)
      const [p0, t0, p1, t1] = _p
      if (c.viewFrom) {
        // a still camera, moved to match the picture after the cut back
        const [vp, vt] = stillView(c.viewFrom.view, [c.viewFrom.start.x, c.viewFrom.start.z])
        const sh = st.prevShift || { x: 0, z: 0 }
        p0.set(vp.x - sh.x, vp.y, vp.z - sh.z)
        t0.set(vt.x - sh.x, vt.y, vt.z - sh.z)
      } else {
        p0.copy(a0)
        t0.copy(b0)
      }
      applyCameraMove(p0, t0, c.moveFrom, 1, c.prevSec + c.sec) // the last shot's move, finished
      if (c.viewTo) {
        const [vp, vt] = stillView(c.viewTo.view, [c.viewTo.start.x, c.viewTo.start.z])
        p1.copy(vp)
        t1.copy(vt)
      } else {
        p1.copy(a1)
        t1.copy(b1)
      }
      applyCameraMove(p1, t1, c.moveTo, c.u, c.sec)
      camPos.lerpVectors(p0, p1, c.w)
      camTarget.lerpVectors(t0, t1, c.w)
      // a shot's orbit: the whole camera swung round the character (not for POV or still cameras)
      const orbitOf = (name, view, deg) => (name === 'pov' || view ? 0 : (deg * Math.PI) / 180)
      const o0 = orbitOf(c.from, c.viewFrom, c.orbitFrom)
      const o1 = orbitOf(c.to, c.viewTo, c.orbitTo)
      const orbit = o0 + Math.atan2(Math.sin(o1 - o0), Math.cos(o1 - o0)) * c.w + castTurn * (1 - povBlend)
      if (orbit) {
        for (const v of [camPos, camTarget]) {
          const x = v.x - charPos.x
          const z = v.z - charPos.z
          v.x = charPos.x + x * Math.cos(orbit) + z * Math.sin(orbit)
          v.z = charPos.z - x * Math.sin(orbit) + z * Math.cos(orbit)
        }
      }
      // several characters: aim at the one the shot is about (POV is already at their eyes)
      if (castCamShift.x || castCamShift.z) {
        for (const v of [camPos, camTarget]) {
          v.x += castCamShift.x * (1 - povBlend)
          v.z += castCamShift.z * (1 - povBlend)
        }
      }
      // lying on the ground: the camera finds his head down there and looks down
      // on his face from above, instead of at the empty air where it would be
      if (state.lie > 0.001 && povBlend < 1) {
        const k = state.lie * (1 - povBlend)
        chibi.joints.head.getWorldPosition(_lieHead)
        _lieHead.y += 0.35
        const d = camPos.distanceTo(camTarget)
        _lieDir.subVectors(camPos, camTarget).setY(0)
        if (_lieDir.lengthSq() < 1e-6) _lieDir.set(0, 0, 1)
        _lieDir.normalize()
        _lieCam.copy(_lieHead).addScaledVector(_lieDir, d * 0.5).add(_lieUp.set(0, d * 0.78, 0))
        camPos.lerp(_lieCam, k)
        camTarget.lerp(_lieHead, k)
      }
      // slow drift keeps follow shots alive; a still camera does not drift
      const still = (name, view) => (view || name === 'pov' ? 0 : 1)
      const drift = THREE.MathUtils.lerp(still(c.from, c.viewFrom), still(c.to, c.viewTo), c.w)
      camPos.x += Math.sin(t * 0.25) * 0.25 * drift
      // shaky: handheld wobble of the position and, more, of where it points
      const shaky = THREE.MathUtils.lerp(c.moveFrom === 'shaky' ? 1 : 0, c.moveTo === 'shaky' ? 1 : 0, c.w)
      if (shaky > 0) {
        const k = shaky * 0.07 * Math.max(1, camPos.distanceTo(camTarget) / 8) // a bit more when far away
        camPos.x += shake(t, 1) * k
        camPos.y += shake(t, 2) * k * 0.7
        camTarget.x += shake(t, 3) * k * 2
        camTarget.y += shake(t, 4) * k * 1.6
      }
      // a city model: keep the camera out of walls and above the hills
      if (scenery?.keepCamera && povBlend < 1) scenery.keepCamera(camPos, camTarget, state.travel)
      camera.position.copy(camPos)
      camera.lookAt(camTarget)
      if (povBlend > 0) camera.rotateZ(povRoll * povBlend) // the head's tilt with each swing
    }
    // keep the character sharp: in still shots it is not where the camera looks
    focusPoint.copy(st.still ? charPos : camTarget)
    if (st.still) focusPoint.y = 1.7
    return state
  }

  // How much of the character the shot is about can really be seen (0..1), for
  // the shot planner: a tiny picture of him alone, then one with everything
  // else in front of him (a sign post, a tree, another character), counted.
  // Exact for any shape, and quick (two renders at 160 x 90).
  const VIS_W = 160
  const VIS_H = 90
  let visRT = null
  const visBuf = new Uint8Array(VIS_W * VIS_H * 4)
  const visWhite = new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide })
  const visDepth = new THREE.MeshBasicMaterial({ colorWrite: false, side: THREE.DoubleSide })
  const _clear = new THREE.Color()
  function countWhite() {
    renderer.readRenderTargetPixels(visRT, 0, 0, VIS_W, VIS_H, visBuf)
    let n = 0
    for (let i = 0; i < visBuf.length; i += 4) if (visBuf[i] > 128) n++
    return n
  }
  function visibleShare() {
    visRT ??= new THREE.WebGLRenderTarget(VIS_W, VIS_H)
    const who = chibi.root
    const kids = scene.children.map((o) => [o, o.visible])
    const saved = { bg: scene.background, fog: scene.fog, target: renderer.getRenderTarget(), auto: renderer.autoClear, alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate }
    renderer.getClearColor(_clear)
    scene.background = null
    scene.fog = null
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(visRT)
    renderer.setClearColor(0x000000, 1)
    renderer.autoClear = true
    camera.updateMatrixWorld()
    // him alone
    for (const [o] of kids) o.visible = o === who
    scene.overrideMaterial = visWhite
    renderer.render(scene, camera)
    const alone = countWhite()
    // everything else first (depth only), then him behind it
    for (const [o, v] of kids) o.visible = v && o !== who
    scene.overrideMaterial = visDepth
    renderer.render(scene, camera)
    renderer.autoClear = false
    for (const [o] of kids) o.visible = o === who
    scene.overrideMaterial = visWhite
    renderer.render(scene, camera)
    const seen = countWhite()
    // put it all back
    scene.overrideMaterial = null
    for (const [o, v] of kids) o.visible = v
    scene.background = saved.bg
    scene.fog = saved.fog
    renderer.setRenderTarget(saved.target)
    renderer.setClearColor(_clear, saved.alpha)
    renderer.autoClear = saved.auto
    renderer.shadowMap.autoUpdate = saved.shadows
    return alone ? seen / alone : 1
  }

  // How much of what the shot's character faces is within 2 m (0..1): a small
  // picture from just in front of his face, looking where he looks, with every
  // surface black and white fog from 0 to 4 m, so brightness = distance. Catches
  // a wall, a sign board or a door he stands nose to, thin or not.
  const FB_W = 64
  const FB_H = 36
  let fbRT = null
  const fbBuf = new Uint8Array(FB_W * FB_H * 4)
  const fbCam = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 50)
  const fbMat = new THREE.MeshBasicMaterial({ color: 0x000000, fog: true, side: THREE.DoubleSide })
  const fbFog = new THREE.Fog(0xffffff, 0, 4)
  const fbWhite = new THREE.Color(0xffffff)
  const _fbHead = new THREE.Vector3()
  function faceBlocked() {
    fbRT ??= new THREE.WebGLRenderTarget(FB_W, FB_H)
    const yaw = chibi.joints.root.rotation.y
    chibi.joints.head.getWorldPosition(_fbHead)
    const fx = Math.sin(yaw)
    const fz = Math.cos(yaw)
    fbCam.position.set(_fbHead.x + fx * 1.0, _fbHead.y + 0.5, _fbHead.z + fz * 1.0)
    fbCam.lookAt(fbCam.position.x + fx, fbCam.position.y, fbCam.position.z + fz)
    fbCam.updateMatrixWorld()
    const hidden = members.map((m) => [m.chibi.root, m.chibi.root.visible])
    for (const [o] of hidden) o.visible = false
    const saved = { bg: scene.background, fog: scene.fog, target: renderer.getRenderTarget(), alpha: renderer.getClearAlpha(), shadows: renderer.shadowMap.autoUpdate }
    renderer.getClearColor(_clear)
    scene.background = fbWhite
    scene.fog = fbFog
    scene.overrideMaterial = fbMat
    renderer.shadowMap.autoUpdate = false
    renderer.setRenderTarget(fbRT)
    renderer.setClearColor(0xffffff, 1)
    renderer.render(scene, fbCam)
    renderer.readRenderTargetPixels(fbRT, 0, 0, FB_W, FB_H, fbBuf)
    scene.overrideMaterial = null
    scene.background = saved.bg
    scene.fog = saved.fog
    renderer.setRenderTarget(saved.target)
    renderer.setClearColor(_clear, saved.alpha)
    renderer.shadowMap.autoUpdate = saved.shadows
    for (const [o, v] of hidden) o.visible = v
    // the band at eye level, not the ground at his feet or the sky
    let n = 0
    let near = 0
    for (let y = Math.round(FB_H * 0.3); y < Math.round(FB_H * 0.8); y++)
      for (let x = Math.round(FB_W * 0.2); x < Math.round(FB_W * 0.8); x++) {
        n++
        if (fbBuf[(y * FB_W + x) * 4] < 128) near++ // closer than 2 m
      }
    return n ? near / n : 0
  }

  function setSize(width, height, pixelRatio) {
    if (pixelRatio) renderer.setPixelRatio(pixelRatio)
    renderer.setSize(width, height, false)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
  }

  // ---------- explore: drive the character yourself ----------
  // Arrow keys / WASD move him relative to the screen (up = away from the
  // camera), Shift runs, Q / E (or dragging) swing the camera round him. He
  // stops at trunks, walls and the river like in a shot. The world scrolls under
  // him as in the shots (he stays at the centre), so the scenery works unchanged.
  const IDLE_SHOTS = [{ action: 'idle', seconds: 1e6, expression: 'happy' }]
  const EXPLORE_GRADE = Object.fromEntries(GRADES.slice(1).map((g) => [g, g === DEFAULT_GRADE ? 1 : 0]))
  let explore = null
  // where each character stood in the last frame of the scene (world, travel frame)
  let lastSpots = new Map()
  let lastWho = null
  let groupAtTravel = { x: 0, z: 0 } // the scene's travel (the world under the camera) in the last frame
  function setExplore(on) {
    if (!on) {
      explore = null
      camera.near = 0.1
      camera.updateProjectionMatrix()
      for (const m of members) m.chibi.root.visible = true
      return
    }
    // everyone starts where they stand in the scene; you drive the one the shot is about
    const actors = new Map()
    members.forEach((m, k) => {
      const sp = lastSpots.get(m.id) || { x: (k - (members.length - 1) / 2) * GAP, z: 0, yaw: 0 }
      actors.set(m.id, { x: sp.x, z: sp.z, yaw: sp.yaw, walk: 0, run: 0, seed: k * 3.7 })
    })
    const active = actors.has(lastWho) ? lastWho : members[0].id
    const a = actors.get(active)
    // the camera starts where the scene's camera was, round the one you drive
    const sp = lastSpots.get(active)
    let camYaw = 0
    let camPitch = 0.27
    let camDist = 7.8
    if (sp) {
      const rel = { x: camera.position.x - (sp.x - groupAtTravel.x), y: camera.position.y - 1.4, z: camera.position.z - (sp.z - groupAtTravel.z) }
      const flat = Math.hypot(rel.x, rel.z)
      if (flat > 0.3) {
        camYaw = Math.atan2(rel.x, rel.z)
        camPitch = Math.min(1.45, Math.max(0.02, Math.atan2(rel.y, flat)))
        camDist = Math.min(40, Math.max(2.2, Math.hypot(flat, rel.y)))
      }
    }
    explore = { actors, active, focus: { x: a.x, z: a.z }, t: 0, camYaw, camPitch, camDist, view: null }
  }
  // which character the keys move (the camera glides over to them)
  function setExploreActor(id) {
    if (explore?.actors.has(id)) explore.active = id
  }
  const exploreActor = () => explore?.active ?? null
  // drag: sideways swings round him, up / down tilts the view (from near the
  // ground to looking straight down)
  function dragExplore(dx, dy = 0) {
    if (!explore) return
    explore.camYaw -= dx * 0.008
    explore.camPitch = Math.min(1.45, Math.max(0.02, explore.camPitch + dy * 0.006))
  }
  // zoom: >1 moves out, <1 moves in (wheel, + / - keys)
  function zoomExplore(f) {
    if (explore) explore.camDist = Math.min(40, Math.max(2.2, explore.camDist * f))
  }
  // keys: { up, down, left, right, run, turnL, turnR } booleans
  function exploreFrame(dt, keys) {
    const ex = explore
    if (!ex) return null
    ex.t += dt
    // the cast may have changed while exploring: newcomers start beside the focus
    members.forEach((m, k) => {
      if (!ex.actors.has(m.id)) ex.actors.set(m.id, { x: ex.focus.x + GAP * (k + 1) * 0.6, z: ex.focus.z, yaw: 0, walk: 0, run: 0, seed: k * 3.7 })
    })
    for (const id of [...ex.actors.keys()]) if (!members.some((m) => m.id === id)) ex.actors.delete(id)
    if (!ex.actors.has(ex.active)) ex.active = members[0].id
    const act = ex.actors.get(ex.active)
    if (keys.turnL) ex.camYaw += dt * 1.6
    if (keys.turnR) ex.camYaw -= dt * 1.6
    if (keys.zoomIn) zoomExplore(Math.exp(-dt * 1.5))
    if (keys.zoomOut) zoomExplore(Math.exp(dt * 1.5))
    if (keys.tiltUp) ex.camPitch = Math.min(1.45, ex.camPitch + dt * 0.9)
    if (keys.tiltDown) ex.camPitch = Math.max(0.02, ex.camPitch - dt * 0.9)
    // input in screen space: up = away from the camera
    const ix = (keys.right ? 1 : 0) - (keys.left ? 1 : 0)
    const iz = (keys.down ? 1 : 0) - (keys.up ? 1 : 0)
    const moving = ix !== 0 || iz !== 0
    const c = Math.cos(ex.camYaw)
    const s = Math.sin(ex.camYaw)
    let dx = ix * c + iz * s
    let dz = -ix * s + iz * c
    const n = Math.hypot(dx, dz) || 1
    dx /= n
    dz /= n
    // gait eases in and out, so the legs blend like a shot's walk; the others ease to a stop
    const ease = 1 - Math.exp(-dt * 7)
    for (const [id, a] of ex.actors) {
      const mine = id === ex.active
      a.walk += ((mine && moving && !keys.run ? 1 : 0) - a.walk) * ease
      a.run += ((mine && moving && keys.run ? 1 : 0) - a.run) * ease
    }
    const speed = act.walk * SPEED.walk + act.run * SPEED.run
    if (moving) {
      // turn toward where they are going (yaw 0 faces +z), quickly but not snapping
      const want = Math.atan2(dx, dz)
      let d = want - act.yaw
      while (d > Math.PI) d -= Math.PI * 2
      while (d < -Math.PI) d += Math.PI * 2
      act.yaw += d * (1 - Math.exp(-dt * 10))
      const fx = Math.sin(act.yaw)
      const fz = Math.cos(act.yaw)
      const [nx, nz] = stepAround(act.x, act.z, act.x + fx * speed * dt, act.z + fz * speed * dt, 0, 0)
      // the others are solid too: no walking through them
      let blocked = false
      for (const [id, o] of ex.actors) {
        if (id === ex.active) continue
        const near = Math.hypot(nx - o.x, nz - o.z)
        if (near < 1.4 && near < Math.hypot(act.x - o.x, act.z - o.z)) blocked = true
      }
      if (!blocked) {
        act.x = nx
        act.z = nz
      }
    }
    // the view follows the one you drive (and glides over when you switch)
    const fk = 1 - Math.exp(-dt * 6)
    ex.focus.x += (act.x - ex.focus.x) * fk
    ex.focus.z += (act.z - ex.focus.z) * fk
    const F = ex.focus
    const gBase = scenery?.groundAt ? scenery.groundAt(F.x, F.z) : 0
    for (const m of members) {
      const a = ex.actors.get(m.id)
      const t = ex.t + a.seed
      // pose: idle, walk and run blended by the gait
      const idle = Math.max(0, 1 - a.walk - a.run)
      const pI = poseFor('idle', t, false, t, 1e6)
      const pW = a.walk > 0.001 ? poseFor('walk', t, false, t, 1e6) : pI
      const pR = a.run > 0.001 ? poseFor('run', t, false, t, 1e6) : pI
      const pose = {}
      for (const k in pI) pose[k] = (pI[k] || 0) * idle + (pW[k] || 0) * a.walk + (pR[k] || 0) * a.run
      pose.yaw = a.yaw
      m.chibi.root.visible = true
      applyPose(m.chibi.joints, pose)
      m.chibi.updateFace(faceFor(locate(IDLE_SHOTS, t), t))
      m.chibi.joints.head.visible = true
      const j = m.chibi.joints.root
      j.position.x += a.x - F.x
      j.position.z += a.z - F.z
      if (scenery?.groundAt) j.position.y += THREE.MathUtils.clamp(scenery.groundAt(a.x, a.z) - gBase, -0.6, 0.6)
      if (m.id === ex.active) chibi = m.chibi
    }
    charPos.set(0, 0, 0)
    key.position.copy(keyBase)
    key.target.position.set(0, 0, 0)
    const travel = { x: F.x, z: F.z }
    groupAt = travel
    groupAtTravel = travel
    ground.position.set(-(((F.x % TILE) + TILE) % TILE), 0, -(((F.z % TILE) + TILE) % TILE))
    scenery?.update(travel, ex.t)
    applyLight(1)
    grade.setWeights(EXPLORE_GRADE)
    povBlend = 0
    // camera: round the one you drive, following smoothly; the swing, tilt and
    // zoom ease toward what was asked (round them, not in a straight line through them)
    if (!ex.view) ex.view = { yaw: ex.camYaw, pitch: ex.camPitch, dist: ex.camDist }
    const v = ex.view
    const k = 1 - Math.exp(-dt * 8)
    v.yaw += (ex.camYaw - v.yaw) * k
    v.pitch += (ex.camPitch - v.pitch) * k
    v.dist += (ex.camDist - v.dist) * k
    const lookY = 1.4 + Math.max(0, 2.2 - v.dist) * 0.2 // close up, look at the face
    const ax = act.x - F.x
    const az = act.z - F.z
    camTarget.set(ax, lookY, az)
    camPos.set(ax + Math.sin(v.yaw) * Math.cos(v.pitch) * v.dist, lookY + Math.sin(v.pitch) * v.dist, az + Math.cos(v.yaw) * Math.cos(v.pitch) * v.dist)
    camPos.y = Math.max(0.4, camPos.y)
    // the camera stays where it is put: if a tree or a wall comes between it and
    // them, it blocks them (no pulling in)
    camera.position.copy(camPos)
    camera.lookAt(camTarget)
    focusPoint.set(ax, 1.4, az)
    // how loud the river is where they stand: near the bank, louder still by the falls
    let water = 0
    const o = scenery?.obstacles
    if (o && o.list.length) {
      const P = o.period
      const tx = ((((act.x + (o.offsetX || 0)) % P) + P) % P)
      const bank = Math.max(0, Math.abs(act.z - riverZ(tx, P)) - riverHalf(tx, P))
      let fx = Math.abs(tx - RIVER.fallsX)
      if (fx > P / 2) fx = P - fx
      const falls = Math.hypot(fx, act.z - riverZ(RIVER.fallsX, P))
      water = 1.1 * Math.exp(-bank / 9) + 0.9 * Math.exp(-falls / 12)
    }
    return { x: act.x, z: act.z, moving: moving && speed > 0.3, running: act.run > 0.5, water, active: ex.active }
  }

  function render() {
    if (camera.far !== farWanted) {
      camera.far = farWanted
      camera.updateProjectionMatrix()
    }
    gtao.enabled = useAO
    const shotPov = povBlend > 0.5 && !controls.enabled && !placing
    dof.enabled = dofStrength > 0 && !shotPov // POV sees the way eyes do: no background blur
    if (!useAO && !dof.enabled && !grade.enabled) {
      renderer.render(scene, camera)
      return
    }
    // keep the point the camera looks at (the character) sharp
    dof.focus = camera.position.distanceTo(controls.enabled && !placing ? controls.target : focusPoint)
    dof.strength = dofStrength
    composer.render()
  }

  function setAO(on) {
    useAO = on
  }

  // Background blur: 0 = off, 1 = very shallow focus.
  function setDOF(strength) {
    dofStrength = Math.max(0, Math.min(1, Number(strength) || 0))
  }

  function dispose() {
    controls.dispose()
    renderer.domElement.removeEventListener('pointerdown', onPlaceDown, { capture: true })
    renderer.domElement.removeEventListener('pointermove', onPlaceMove)
    renderer.domElement.removeEventListener('pointerup', onPlaceUp)
    renderer.domElement.removeEventListener('pointercancel', onPlaceUp)
    window.removeEventListener('keydown', onPlaceKey)
    for (const m of members) m.chibi.dispose()
    for (const s of Object.values(built)) s.dispose()
    dof.dispose()
    grade.dispose()
    composer.dispose()
    target.dispose()
    renderer.dispose()
    pmrem.dispose()
    renderer.domElement.remove()
  }

  // Resolves once the current backdrop is fully loaded (the street is a model file).
  function backdropReady() {
    return scenery?.ready || Promise.resolve()
  }

  // How much of a cast member is hidden from the camera by something in front
  // (scenery or another character): rays from the lens to their head, chest
  // and legs; the share that hit something else first.
  const _ray = new THREE.Raycaster()
  const _rayTo = new THREE.Vector3()
  const _rayDir = new THREE.Vector3()
  function shown(o) {
    for (let p = o; p; p = p.parent) if (!p.visible) return false
    return true
  }
  function solidMeshes() {
    const list = []
    scene.traverseVisible((o) => {
      if (o.isMesh && !o.isSprite && !(o.material?.transparent && o.material.opacity < 0.5)) list.push(o)
    })
    return list
  }
  function hiddenShare(m, solids = solidMeshes()) {
    const own = new Set()
    m.chibi.root.traverse((o) => own.add(o))
    const feet = new THREE.Vector3().setFromMatrixPosition(m.chibi.joints.root.matrixWorld)
    const head = new THREE.Vector3().setFromMatrixPosition(m.chibi.joints.head.matrixWorld)
    const points = [head.clone().setY(head.y + 0.3), feet.clone().setY(feet.y + 1.0), feet.clone().setY(feet.y + 0.4)]
    let blocked = 0
    for (const p of points) {
      _rayDir.subVectors(p, camera.position)
      const far = _rayDir.length() - 0.4
      _ray.set(camera.position, _rayDir.normalize())
      _ray.near = camera.near
      _ray.far = far
      const hit = _ray.intersectObjects(solids, false).find((h) => !own.has(h.object) && shown(h.object))
      if (hit) blocked++
    }
    return +(blocked / points.length).toFixed(2)
  }

  const api = {
    backdropReady,
    // the characters on screen, left to right (ids), for keeping their sides
    // from shot to shot; the one looked through in POV is not on screen
    screenOrder() {
      camera.updateMatrixWorld()
      const v = new THREE.Vector3()
      return members
        .filter((m) => m.chibi.root.visible && m.chibi.joints.head.visible)
        .map((m) => {
          m.chibi.joints.root.getWorldPosition(v)
          v.y += 1.6
          v.project(camera)
          return { id: m.id, x: v.x, front: v.z < 1 }
        })
        .filter((p) => p.front)
        .sort((a, b) => a.x - b.x)
        .map((p) => p.id)
    },
    // What the viewer sees of everyone right now, for the director to compare
    // with the script: in the picture or not, how big (share of the picture's
    // height), where (left / middle / right), metres from the shot's character
    // "who", and whether each one looks towards "who" (or who looks at them).
    castFacts(whoId) {
      camera.updateMatrixWorld()
      scene.updateMatrixWorld()
      const main = members.find((m) => m.id === whoId) || members.find((m) => m.chibi === chibi) || members[0]
      const at = (m) => new THREE.Vector3().setFromMatrixPosition(m.chibi.joints.root.matrixWorld)
      const lookDir = (m) => {
        const h = m.chibi.joints.head
        h.updateWorldMatrix(true, false)
        return new THREE.Vector3(0, 0, 1).transformDirection(h.matrixWorld).setY(0).normalize()
      }
      main.chibi.joints.root.updateWorldMatrix(true, false)
      const mainAt = at(main)
      let solids = null
      return members
        .filter((m) => m.chibi.root.visible)
        .map((m) => {
          m.chibi.joints.root.updateWorldMatrix(true, false)
          const feet = at(m)
          const top = feet.clone().setY(feet.y + 2.3).project(camera)
          const low = feet.clone().project(camera)
          const pov = !m.chibi.joints.head.visible
          const inFront = top.z < 1 && low.z < 1
          const onScreen = !pov && inFront && Math.max(top.x, low.x) > -1 && Math.min(top.x, low.x) < 1 && Math.max(top.y, low.y) > -1 && Math.min(top.y, low.y) < 1
          const size = onScreen ? Math.min(1, Math.abs(top.y - low.y) / 2) : 0
          const x = (top.x + low.x) / 2
          const fact = { id: m.id, onScreen, size: +size.toFixed(2), place: !onScreen ? 'not in the picture' : x < -0.33 ? 'left' : x > 0.33 ? 'right' : 'middle' }
          // in the frame, but behind something (a barrier, a tree, someone else)?
          if (onScreen) fact.hidden = hiddenShare(m, (solids ??= solidMeshes()))
          if (pov) fact.pov = true // we look through their eyes
          if (m !== main) {
            fact.metres = +Math.hypot(feet.x - mainAt.x, feet.z - mainAt.z).toFixed(1)
            const to = feet.clone().sub(mainAt).setY(0).normalize()
            fact.seenByWho = THREE.MathUtils.radToDeg(lookDir(main).angleTo(to)) < 45 // "who" looks at them
            fact.looksAtWho = THREE.MathUtils.radToDeg(lookDir(m).angleTo(to.negate())) < 45
          }
          return fact
        })
    },
    // how far the shot's character turns their face from the camera, in degrees
    // (0 = looking into the lens, 90 = profile, 180 = the back of the head)
    faceAway(id) {
      const who = (id && members.find((m) => m.id === id)?.chibi) || chibi
      const h = who.joints.head
      h.updateWorldMatrix(true, false)
      const fwd = new THREE.Vector3(0, 0, 1).transformDirection(h.matrixWorld).setY(0)
      const to = new THREE.Vector3().setFromMatrixPosition(h.matrixWorld)
      to.subVectors(camera.position, to).setY(0)
      if (fwd.lengthSq() < 1e-6 || to.lengthSq() < 1e-6) return 0
      return THREE.MathUtils.radToDeg(fwd.angleTo(to))
    },
    get scenery() {
      return scenery // the backdrop's scene object (for checks)
    },
    renderer, scene, camera, chibi, controls,
    get cast() {
      return members // [{ id, chibi }] in tab order
    },
    castReady,
    visibleShare,
    faceBlocked,
    setTime, setSize, render, dispose, setOutline, setFreeCamera, setCharacter, setCast, setBackdrop, setAO, setDOF, setExplore, setExploreActor, exploreActor, exploreFrame, dragExplore, zoomExplore,
    startPlacing, stopPlacing, setPlaceMode, setPlaceStart,
  }
  return api
}
