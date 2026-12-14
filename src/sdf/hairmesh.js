// Hair that comes as a 3D model instead of the signed-distance sculpt.
// scripts/bake-hair.py and scripts/bake-hair-glb.py take the hair from
// reference/, fit it to the chibi head and write it to public/hair/. The mesh is
// already in the head's own space, so it only needs a colour and a place under
// the head group.
import * as THREE from 'three'
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js'
import { MESH_HAIR_CUTS } from './haircuts.js'

// Hair cut name -> file (see src/sdf/haircuts.js).
export const MESH_HAIR_FILES = Object.fromEntries(MESH_HAIR_CUTS.map((cut) => [cut, `/hair/${cut}.obj`]))

const loaded = new Map()

function load(file) {
  if (!loaded.has(file)) {
    loaded.set(
      file,
      new Promise((resolve, reject) => new OBJLoader().load(file, resolve, undefined, () => reject(new Error(`Could not load ${file}.`)))),
    )
  }
  return loaded.get(file)
}

/** The hair as a group in the head's space, plus a way to free its material. */
export async function loadMeshHair(cut, color) {
  const file = MESH_HAIR_FILES[cut]
  if (!file) return null
  const src = await load(file)
  const base = new THREE.Color(color)
  const material = new THREE.MeshPhysicalMaterial({
    color: base,
    roughness: 0.45,
    metalness: 0,
    sheen: 1,
    sheenRoughness: 0.35,
    sheenColor: base.clone().lerp(new THREE.Color('#ffffff'), 0.4),
    side: THREE.DoubleSide,
  })
  const group = new THREE.Group()
  group.name = `hair-${cut}`
  src.traverse((o) => {
    if (!o.isMesh) return
    const m = new THREE.Mesh(o.geometry, material)
    m.castShadow = true
    m.receiveShadow = true
    group.add(m)
  })
  return { group, dispose: () => material.dispose() }
}
