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
import { applyPose, evaluate, setObstacles, STRIDE } from './animate.js'
import { createFilipinoNight, nightSkyTexture } from './scenery.js'
import { createSchool, daySkyTexture, SCHOOL_LIGHT } from './school.js'
import { STREET_LIGHT } from './street.js'
import { createSunCity, createNeighbourhood, createStreetCity, SUN_CITY_LIGHT, NEIGHBOURHOOD_LIGHT } from './modelCity.js'

// Full 3D scenes (built on first use): the scene, its sky and its light.
const NIGHT_LIGHT = {
  hemi: ['#5b74b8', '#1f2e24', 1.1], key: ['#c8d6ff', 1.9], fill: ['#ffb070', 0.55], rim: ['#dfe8ff', 2.4, [4, 7, -8]],
  env: 0.25, fog: ['#1b2a4c', 14, 58],
}
const SCENES = {
  'filipino night': { create: createFilipinoNight, sky: nightSkyTexture, light: NIGHT_LIGHT },
  'school classroom': { create: () => createSchool('classroom'), sky: daySkyTexture, light: SCHOOL_LIGHT.classroom },
  'school corridor': { create: () => createSchool('corridor'), sky: daySkyTexture, light: SCHOOL_LIGHT.corridor },
  'school campus': { create: () => createSchool('campus'), sky: daySkyTexture, light: SCHOOL_LIGHT.campus },
  street: { create: createStreetCity, sky: daySkyTexture, light: STREET_LIGHT },
  'sun city strip': { create: createSunCity, sky: daySkyTexture, light: SUN_CITY_LIGHT },
  neighbourhood: { create: createNeighbourhood, sky: daySkyTexture, light: NEIGHBOURHOOD_LIGHT },
}

// Studio backdrops: [top of the sky, horizon, floor]; null = a full scene (SCENES)
export const BACKDROPS = {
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
  close: [new THREE.Vector3(0, 2.6, 4.6), new THREE.Vector3(0, 2.5, 0)],
  wide: [new THREE.Vector3(3.4, 3.0, 12.5), new THREE.Vector3(0, 1.45, 0)],
  low: [new THREE.Vector3(1.5, 0.6, 6), new THREE.Vector3(0, 1.95, 0)],
  // the reverse of low: above the head looking down on the character
  high: [new THREE.Vector3(1.5, 6.2, 5.2), new THREE.Vector3(0, 1.4, 0)],
  // super wide, almost straight down from high above: the character small in the scene
  'birds eye': [new THREE.Vector3(0, 36, 7), new THREE.Vector3(0, 0.5, 0)],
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
      if (!built[name]) {
        built[name] = spec.create()
        scene.add(built[name].group)
      }
      scenery = built[name]
      scenery.group.visible = true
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
      scene.environmentIntensity = L.env
      scene.fog = new THREE.Fog(...L.fog)
      farWanted = L.far || 100
      return
    }
    farWanted = 100
    scenery = null
    setObstacles(null)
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

  let chibi = createCharacter()
  scene.add(chibi.root)
  function setCharacter(config) {
    scene.remove(chibi.root)
    chibi.dispose()
    chibi = createCharacter(config)
    scene.add(chibi.root)
    api.chibi = chibi
  }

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
      pos.lerp(target, 0.5 * e)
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
  function setTime(shots, t, { moveCamera = true } = {}) {
    const state = evaluate(shots, t)
    applyPose(chibi.joints, state.pose)
    chibi.updateFace(state.face)
    const st = state.stage
    charPos.set(st.char.x, 0, st.char.z)
    chibi.joints.root.position.x += charPos.x
    chibi.joints.root.position.z += charPos.z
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
    } else if (moveCamera) {
      const c = state.camera
      if (c.from === 'pov' || c.to === 'pov') updatePov(state.pose.yaw, t, state.gait)
      // looking out through the eyes, the character's own hat brim would cover the view
      const inPov = c.w < 0.5 ? c.from === 'pov' : c.to === 'pov'
      povBlend = THREE.MathUtils.lerp(c.from === 'pov' ? 1 : 0, c.to === 'pov' ? 1 : 0, c.w)
      chibi.root.traverse((o) => {
        if (o.name === 'hat') o.visible = !inPov
      })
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
      const orbit = o0 + Math.atan2(Math.sin(o1 - o0), Math.cos(o1 - o0)) * c.w
      if (orbit) {
        for (const v of [camPos, camTarget]) {
          const x = v.x - charPos.x
          const z = v.z - charPos.z
          v.x = charPos.x + x * Math.cos(orbit) + z * Math.sin(orbit)
          v.z = charPos.z - x * Math.sin(orbit) + z * Math.cos(orbit)
        }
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

  function setSize(width, height, pixelRatio) {
    if (pixelRatio) renderer.setPixelRatio(pixelRatio)
    renderer.setSize(width, height, false)
    composer.setPixelRatio(renderer.getPixelRatio())
    composer.setSize(width, height)
    camera.aspect = width / height
    camera.updateProjectionMatrix()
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
    chibi.dispose()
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

  const api = {
    backdropReady,
    get scenery() {
      return scenery // the backdrop's scene object (for checks)
    },
    renderer, scene, camera, chibi, controls,
    setTime, setSize, render, dispose, setOutline, setFreeCamera, setCharacter, setBackdrop, setAO, setDOF,
    startPlacing, stopPlacing, setPlaceMode, setPlaceStart,
  }
  return api
}
