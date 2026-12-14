// Anime look for any three.js object: flat light/shade bands (toon shading) and a
// dark ink outline around every part ("inverted hull": a slightly inflated
// back-face copy drawn in solid ink).
import * as THREE from 'three'

let gradient = null
function gradientMap() {
  if (gradient) return gradient
  // three bands: shade, mid, lit — hard steps, like cel animation
  const data = new Uint8Array([105, 105, 105, 255, 190, 190, 190, 255, 255, 255, 255, 255])
  gradient = new THREE.DataTexture(data, 3, 1, THREE.RGBAFormat)
  gradient.minFilter = THREE.NearestFilter
  gradient.magFilter = THREE.NearestFilter
  gradient.generateMipmaps = false
  gradient.needsUpdate = true
  return gradient
}

export function toonMaterial(params) {
  return new THREE.MeshToonMaterial({ gradientMap: gradientMap(), ...params })
}

const outlines = new Map()
export function outlineMaterial(width, color = '#1b1416') {
  const key = `${width}|${color}`
  if (outlines.has(key)) return outlines.get(key)
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide })
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>\ntransformed += normalize(normal) * ${width.toFixed(4)};`)
  }
  m.customProgramCacheKey = () => `ink-${width}`
  m.userData.isInk = true
  outlines.set(key, m)
  return m
}

const isInk = (m) => m?.userData?.isInk || (m?.isMeshBasicMaterial && m.side === THREE.BackSide)

// Convert every lit material under `root` to toon shading and give each mesh an
// ink outline. Meshes flagged userData.noToon keep their material; userData.noInk
// skips the outline. Returns a function that frees the materials it made.
export function toonify(root, { outline = 0.02 } = {}) {
  const made = new Map()
  const meshes = []
  root.traverse((o) => {
    if (o.isMesh && !o.userData.inked && !isInk(o.material)) meshes.push(o)
  })
  for (const o of meshes) {
    o.userData.inked = true
    const m = o.material
    if (!o.userData.noToon && m && (m.isMeshStandardMaterial || m.isMeshPhongMaterial || m.isMeshLambertMaterial)) {
      let t = made.get(m)
      if (!t) {
        t = toonMaterial({
          color: m.color, map: m.map, vertexColors: m.vertexColors, side: m.side,
          transparent: m.transparent, opacity: m.opacity, depthWrite: m.depthWrite,
          polygonOffset: m.polygonOffset, polygonOffsetFactor: m.polygonOffsetFactor,
        })
        made.set(m, t)
      }
      o.material = t
    }
    if (!o.userData.noInk && outline > 0 && !(o.material?.transparent)) {
      const ink = new THREE.Mesh(o.geometry, outlineMaterial(outline))
      ink.userData.inked = true
      ink.castShadow = false
      ink.receiveShadow = false
      ink.raycast = () => {}
      o.add(ink)
    }
  }
  return () => {
    for (const t of made.values()) t.dispose()
  }
}
