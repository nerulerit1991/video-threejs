// "street" backdrop: a daytime city block from a 3D model, scaled up around
// the chibi so he can walk anywhere in it.
//
// Model: "street city buildings (8)" by dasy444,
// https://sketchfab.com/3d-models/street-city-buildings-8-873c5f14ec464966a11a4d772d187270
// Sketchfab Standard licence: fine to show in rendered videos, but the .glb
// itself must not be redistributed, so public/scenes/ is git-ignored.
//
// Unlike the other backdrops the city does not repeat: it is one place to
// explore. Every building's footprint is solid (boxes), so walking and running
// go along the streets and around corners; a fence of solids at the edge of
// the pavement keeps the character inside the city.
import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'

const URL = '/scenes/street_city_buildings_8.glb'
export const STREET_SCALE = 5 // model units → studio units (model buildings are ~2.5 tall; the chibi is ~2.7)
// Where the character stands at the start, in model units: in the open street
// that runs front to back through the square, clear of every building
// (picked from the model's layout seen from above).
const START = { x: -0.8, z: 1.3 }
const MARGIN = 0.4 // how far past the model's edge (model units) the paved ground goes before the edge fence

function pavementTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 256
  const g = c.getContext('2d')
  g.fillStyle = '#8d8a84'
  g.fillRect(0, 0, 256, 256)
  let s = 7
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 4000; i++) {
    g.fillStyle = `rgba(${r() > 0.5 ? 255 : 30},${r() > 0.5 ? 255 : 30},${r() > 0.5 ? 250 : 30},${r() * 0.1})`
    g.fillRect(r() * 256, r() * 256, 1 + r() * 2, 1 + r() * 2)
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.anisotropy = 8
  return t
}

export function createStreet() {
  const group = new THREE.Group()
  group.name = 'street'
  const city = new THREE.Group() // scrolls by -travel (the character stays at the origin)
  group.add(city)

  // Ground under and around the model, so its edges never show the sky.
  const pave = pavementTexture()
  pave.repeat.set(60, 60)
  const groundMat = new THREE.MeshStandardMaterial({ map: pave, roughness: 0.95 })
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), groundMat)
  ground.rotation.x = -Math.PI / 2
  ground.position.y = -0.03
  ground.receiveShadow = true
  city.add(ground)

  // Obstacles in world units relative to the start: boxes [minX, minZ, maxX, maxZ].
  const obstacles = { period: null, offsetX: 0, list: [], boxes: [] }
  const toWorld = (x, z) => [(x - START.x) * STREET_SCALE, (z - START.z) * STREET_SCALE]

  let model = null
  const ready = new GLTFLoader()
    .loadAsync(URL)
    .then((gltf) => {
      model = gltf.scene
      model.scale.setScalar(STREET_SCALE)
      model.position.set(-START.x * STREET_SCALE, 0, -START.z * STREET_SCALE)
      model.updateMatrixWorld(true)
      // Each building = a parent node of a few meshes (one per material).
      const parts = new Map()
      model.traverse((o) => {
        if (!o.isMesh) return
        o.castShadow = true
        o.receiveShadow = true
        if (o.material) {
          o.material.side = THREE.FrontSide
          if (o.material.map) o.material.map.anisotropy = 8
        }
        const key = o.parent
        const box = new THREE.Box3().setFromObject(o)
        if (parts.has(key)) parts.get(key).union(box)
        else parts.set(key, box)
      })
      const all = new THREE.Box3().setFromObject(model)
      for (const box of parts.values()) {
        const size = box.getSize(new THREE.Vector3())
        // flat pieces (the street / pavement plane) are ground, not walls;
        // pieces floating above head height (upper floors, signs) are not in the way
        if (size.y < 0.5 || box.min.y > 2.5) continue
        obstacles.boxes.push([box.min.x, box.min.z, box.max.x, box.max.z])
      }
      // the edge of the city: a fence the character cannot pass
      const m = MARGIN * STREET_SCALE
      const [x0, z0, x1, z1] = [all.min.x - m, all.min.z - m, all.max.x + m, all.max.z + m]
      const t = 2
      obstacles.boxes.push([x0 - t, z0 - t, x1 + t, z0], [x0 - t, z1, x1 + t, z1 + t], [x0 - t, z0, x0, z1], [x1, z0, x1 + t, z1])
      obstacles.bounds = [x0, z0, x1, z1]
      city.add(model)
    })
    .catch((error) => {
      console.error('Street model could not load:', error)
      throw new Error(`The street model is missing (${URL}). Copy reference/street_city_buildings_8.glb to public/scenes/.`)
    })

  return {
    group,
    obstacles,
    ready,
    toWorld,
    setDarkness() {},
    update(travel) {
      city.position.set(-travel.x, 0, -travel.z)
    },
    dispose() {
      ground.geometry.dispose()
      groundMat.dispose()
      pave.dispose()
      model?.traverse((o) => {
        if (!o.isMesh) return
        o.geometry.dispose()
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) o.material[k]?.dispose()
        o.material.dispose()
      })
    },
  }
}

export const STREET_LIGHT = {
  hemi: ['#d6e8ff', '#8a8478', 1.1], key: ['#fff1d8', 2.6], fill: ['#bcd6ff', 0.55], rim: ['#fff4e0', 1.4, [-3, 6, -8]],
  env: 0.6, fog: ['#cfe0f2', 70, 240],
  far: 300, // see the tower blocks at the far end of the city
}
