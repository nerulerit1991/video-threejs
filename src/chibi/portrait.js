import * as THREE from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { createCharacter } from './character.js'
import { applyPose, poseFor } from './animate.js'
import { EXPRESSIONS, FACE_DEFAULTS } from './face.js'

// Small 3D portraits of the cast for the Characters panel. One offscreen
// renderer draws them one at a time; each look is drawn once (by its config).
const W = 220
const H = 300
let kit = null
function setup() {
  if (kit) return kit
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
  renderer.setPixelRatio(1)
  renderer.setSize(W, H, false)
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 0.85
  const scene = new THREE.Scene()
  const pmrem = new THREE.PMREMGenerator(renderer)
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
  scene.environmentIntensity = 0.6
  scene.add(new THREE.HemisphereLight(0xfff4ea, 0x6a6070, 0.45))
  const key = new THREE.DirectionalLight(0xffffff, 1.7)
  key.position.set(2.5, 4, 5)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0xbfd6ff, 1.4)
  rim.position.set(-3, 3, -4)
  scene.add(rim)
  const camera = new THREE.PerspectiveCamera(24, W / H, 0.1, 100)
  kit = { renderer, scene, camera }
  return kit
}

const cache = new Map() // config key → data URL
let queue = Promise.resolve()

export function portraitOf(config) {
  const key = JSON.stringify(config)
  if (cache.has(key)) return cache.get(key)
  const job = (queue = queue.then(() => draw(config)).catch(() => null))
  cache.set(key, job)
  job.then((url) => !url && cache.delete(key))
  return job
}

async function draw(config) {
  const { renderer, scene, camera } = setup()
  const c = createCharacter(config)
  try {
    await c.ready
    applyPose(c.joints, poseFor('idle', 1.2, false))
    c.updateFace({ expr: { ...FACE_DEFAULTS, ...EXPRESSIONS.neutral }, blink: 0, talk: 0, lookX: 0, lookY: 0, t: 0 })
    c.root.rotation.y = 0.38 // a three-quarter view
    scene.add(c.root)
    // frame the whole body, the chair left out
    const chair = c.joints.chair
    if (chair) c.root.remove(chair)
    c.root.updateMatrixWorld(true)
    const box = new THREE.Box3().setFromObject(c.root)
    if (chair) c.root.add(chair)
    const size = box.getSize(new THREE.Vector3())
    const mid = box.getCenter(new THREE.Vector3())
    const dist = (size.y * 0.56) / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
    camera.position.set(mid.x, mid.y + size.y * 0.08, mid.z + dist)
    camera.lookAt(mid.x, mid.y + size.y * 0.02, mid.z)
    renderer.render(scene, camera)
    return renderer.domElement.toDataURL('image/png')
  } finally {
    scene.remove(c.root)
    c.dispose()
  }
}
