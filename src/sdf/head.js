// The sculpted head as an animatable three.js object.
// Geometry comes from the signed-distance model (meshed in web workers, cached),
// and the face moves with:
//   - a set of sculpted mouth shapes, swapped while talking (like visemes),
//   - eyelid caps that swing down to blink,
//   - mirrored brow pivots (raise, angle),
//   - eyeballs that rotate to look around.
import * as THREE from 'three'
import { EYE, LIDS, GLASSES, BROW_CENTER } from './model.js'
import { buildHat } from './hat.js'
import { addDetail } from './detail.js'
import { toonify, toonMaterial, outlineMaterial } from './toon.js'
import { buildCollar } from './hat.js'
import { createDrawnFace, addFaceDecal } from './face2d.js'

export const SCULPT_DETAIL = { Draft: 0.03, Normal: 0.02, Final: 0.013 }
const PARTS = ['hair', 'brows', 'teeth', 'tongue', 'glasses']
const FACIAL_HAIR = ['beard', 'mustache']
// Mouth openings the skin is sculpted at. Talking picks the nearest one each frame:
// every shape is a real sculpt, so there is no stretching or smearing in between.
export const MOUTH_LEVELS = [0, 0.18, 0.36, 0.58, 0.8, 1]
const clamp = (x, a, b) => Math.min(b, Math.max(a, x))

// ---------- geometry cache (each part is meshed once per detail level per page load) ----------
const cache = new Map()

export function loadPart(part, step, open, style = 'memoji', cut = 'messy', shape = 'default') {
  // only the hair depends on the cut; only the skin and facial hair on the face shape
  if (!part.startsWith('hair')) cut = 'messy'
  if (!['skin', 'beard', 'mustache'].includes(part)) shape = 'default'
  const key = `${part}|${step}|${open ?? ''}|${style}|${cut}|${shape}`
  if (cache.has(key)) return cache.get(key)
  const job = new Promise((resolve, reject) => {
    const w = new Worker(new URL('./worker.js', import.meta.url), { type: 'module' })
    w.onmessage = (e) => {
      w.terminate()
      resolve(e.data)
    }
    w.onerror = (err) => {
      w.terminate()
      reject(new Error(`Sculpting ${part} failed: ${err.message}`))
    }
    w.postMessage({ part, step, glassesOn: false, open, style, cut, shape })
  })
  job.catch(() => cache.delete(key))
  cache.set(key, job)
  return job
}

// Everything the head needs; `hat` (the hat's kind) swaps the hair for the version pressed under it.
export async function loadHeadData(step = SCULPT_DETAIL.Normal, { hat = false, style = 'memoji', cut = 'messy', shape = 'default', beard = false, mustache = false } = {}) {
  // the drawn face needs one smooth skin and no 3D brows, teeth or tongue
  const drawn = style === 'drawn'
  const names = [...(drawn ? ['hair', 'glasses'] : PARTS), ...(beard ? ['beard'] : []), ...(mustache ? ['mustache'] : [])]
  const parts = names.map((p) => (p === 'hair' && hat ? (hat === 'cap' ? 'hairUnderCap' : 'hairUnderHat') : p))
  const [skins, rest] = await Promise.all([
    Promise.all((drawn ? [0] : MOUTH_LEVELS).map((open) => loadPart('skin', step, open, style, 'messy', shape))),
    Promise.all(parts.map((p) => loadPart(p, step, undefined, style, cut, shape))),
  ])
  const data = { skins }
  rest.forEach((d, i) => (data[names[i]] = d))
  return data
}

function toGeometry(d) {
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.BufferAttribute(d.positions, 3))
  g.setAttribute('normal', new THREE.BufferAttribute(d.normals, 3))
  g.setAttribute('color', new THREE.BufferAttribute(d.colors, 3))
  g.setAttribute('thin', new THREE.BufferAttribute(d.thin, 1))
  g.setIndex(new THREE.BufferAttribute(d.index, 1))
  if (d.flow) g.setAttribute('flow', new THREE.BufferAttribute(d.flow, 3))
  g.computeBoundingSphere()
  return g
}

// A stubble shadow on the skin round the beard (and moustache): the same
// outline as the sculpted beard in model.js, fading out past its edge with a
// fine grain, so the beard grows out of the skin instead of ending in a step.
function addStubble(material, { hair, beard, mustache, mouthY }) {
  const prev = material.onBeforeCompile
  const prevKey = material.customProgramCacheKey?.() || ''
  const col = new THREE.Color(hair).lerp(new THREE.Color('#2a211d'), 0.35)
  material.onBeforeCompile = (sh, renderer) => {
    prev?.call(material, sh, renderer)
    sh.uniforms.stubbleColor = { value: col }
    sh.vertexShader = 'varying vec3 vStubPos;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvStubPos = position;')
    sh.fragmentShader =
      'uniform vec3 stubbleColor;\nvarying vec3 vStubPos;\n' +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  {
    vec3 p = vStubPos;
    float my = ${mouthY.toFixed(3)};
    float stub = 0.0;
    ${beard ? `{
      float side = min(1.0, abs(p.x) / 0.86);
      float top = min(0.0, my - 0.12 + 0.6 * pow(side, 4.0)) + 0.018 * sin(p.x * 19.0 + 1.3) + 0.01 * sin(p.x * 47.0);
      float back = -0.08 + 0.3 * smoothstep(-0.55, -0.05, p.y);
      float m = max(p.y - top, back - p.z);
      m = max(m, -0.98 - p.y);
      float hole = (length(vec2(p.x / 0.16, (p.y - my) / 0.07)) - 1.0) * 0.07;
      m = max(m, -hole);
      stub = max(stub, 1.0 - smoothstep(-0.03, 0.09, m));
    }` : ''}
    ${mustache ? `{
      float d = (length(vec2(p.x / 0.25, (p.y - my - 0.07) / 0.055)) - 1.0) * 0.055;
      stub = max(stub, (1.0 - smoothstep(-0.02, 0.035, d)) * step(0.35, p.z));
    }` : ''}
    float grain = fract(sin(dot(floor(p * 190.0), vec3(12.9898, 78.233, 37.719))) * 43758.5453);
    diffuseColor.rgb = mix(diffuseColor.rgb, stubbleColor, stub * (0.3 + 0.28 * grain));
  }`,
      )
  }
  material.customProgramCacheKey = () => `${prevKey}|stubble${beard ? 'b' : ''}${mustache ? 'm' : ''}${mouthY}`
  material.needsUpdate = true
  return material
}

// ---------- materials ----------
function irisTexture(color) {
  // Polar strip: x = angle around the iris, y = center (top) to rim (bottom).
  const c = document.createElement('canvas')
  c.width = 512
  c.height = 256
  const g = c.getContext('2d')
  const base = new THREE.Color(color)
  const hsl = {}
  base.getHSL(hsl)
  const tone = (l) => '#' + new THREE.Color().setHSL(hsl.h, Math.min(0.75, hsl.s * 1.2), l).getHexString()
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#070505')
  grad.addColorStop(0.36, '#070505')
  grad.addColorStop(0.4, tone(0.12))
  grad.addColorStop(0.62, tone(Math.max(0.32, hsl.l + 0.12)))
  grad.addColorStop(0.82, tone(Math.max(0.24, hsl.l)))
  grad.addColorStop(0.93, tone(0.09))
  grad.addColorStop(1, tone(0.06))
  g.fillStyle = grad
  g.fillRect(0, 0, 512, 256)
  let s = 7
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < 260; i++) {
    const x = r() * 512
    g.strokeStyle = r() > 0.5 ? 'rgba(255,230,200,0.16)' : 'rgba(20,10,4,0.25)'
    g.lineWidth = 1 + r() * 2
    g.beginPath()
    g.moveTo(x, 100 + r() * 20)
    g.lineTo(x + (r() - 0.5) * 6, 200 + r() * 30)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  return t
}

function animeIrisTexture(color) {
  // Polar strip (center at the top): big pupil, dark iris that lightens toward the rim.
  const c = document.createElement('canvas')
  c.width = 64
  c.height = 256
  const g = c.getContext('2d')
  const base = new THREE.Color(color)
  const grad = g.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#0a0708')
  grad.addColorStop(0.42, '#0a0708')
  grad.addColorStop(0.47, '#' + base.clone().multiplyScalar(0.55).getHexString())
  grad.addColorStop(0.85, '#' + base.clone().lerp(new THREE.Color('#ffffff'), 0.15).getHexString())
  grad.addColorStop(0.92, '#120d0f')
  grad.addColorStop(1, '#120d0f')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 256)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  return t
}

function addSkinGlow(material) {
  // Light passing through thin skin (ears, nose): warm glow by thickness.
  material.onBeforeCompile = (sh) => {
    sh.uniforms.sssColor = { value: new THREE.Color(0.32, 0.07, 0.03) }
    sh.vertexShader =
      'attribute float thin;\nvarying float vThin;\n' +
      sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvThin = thin;')
    sh.fragmentShader =
      'varying float vThin;\nuniform vec3 sssColor;\n' +
      sh.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += sssColor * vThin * vThin;')
  }
  material.customProgramCacheKey = () => 'skin-glow'
  return material
}

function lensShape() {
  const { hw, hh, r } = GLASSES
  const shape = new THREE.Shape()
  shape.moveTo(-hw + r, -hh)
  shape.lineTo(hw - r, -hh)
  shape.quadraticCurveTo(hw, -hh, hw, -hh + r)
  shape.lineTo(hw, hh - r)
  shape.quadraticCurveTo(hw, hh, hw - r, hh)
  shape.lineTo(-hw + r, hh)
  shape.quadraticCurveTo(-hw, hh, -hw, hh - r)
  shape.lineTo(-hw, -hh + r)
  shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh)
  return shape
}

// ---------- the head ----------
export function buildSculptedHead(cfg = {}, { step = SCULPT_DETAIL.Normal } = {}) {
  const look = { skin: '#f4c9ae', hair: '#26221f', eyes: '#6b4220', glasses: true, hat: 'none', ...cfg }
  const hatOn = !!look.hat && look.hat !== 'none'
  const anime = look.style === 'anime'
  const drawn = look.style === 'drawn'
  const face = drawn ? createDrawnFace(look) : null
  const group = new THREE.Group()
  group.name = 'sculpted-head'
  group.visible = false // shown once the sculpted parts arrive
  const owned = []
  const own = (x) => (owned.push(x), x)

  const mats = {
    skin: own(addDetail(addSkinGlow(new THREE.MeshPhysicalMaterial({
      color: look.skin, vertexColors: true, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#ff9f8c', clearcoat: 0.06, clearcoatRoughness: 0.5,
    })), 'skin')),
    lid: own(addDetail(new THREE.MeshPhysicalMaterial({ color: look.skin, roughness: 0.5, sheen: 0.35, sheenRoughness: 0.5, sheenColor: '#ff9f8c' }), 'skin')),
    hair: own(addDetail(new THREE.MeshPhysicalMaterial({
      color: look.hair, vertexColors: true, roughness: 0.62, sheen: drawn ? 0.25 : 0.6, sheenRoughness: 0.45,
      sheenColor: new THREE.Color(look.hair).lerp(new THREE.Color('#ffffff'), 0.45), envMapIntensity: 0.5,
    }), drawn && look.hairCut === 'buzz' ? 'buzz' : 'hair')),
    // facial hair: the hair colour, a touch darker and matte
    // facial hair: the hair colour, matte, with a soft sheen; drawn over the
    // skin where its thin edges lie close to it (no flicker)
    facial: own(addDetail(new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(look.hair).lerp(new THREE.Color('#6b5444'), 0.22), vertexColors: true, roughness: 0.85, sheen: 0.5, sheenRoughness: 0.7,
      sheenColor: new THREE.Color(look.hair).lerp(new THREE.Color('#ffffff'), 0.35),
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    }), 'hair')),
    teeth: own(new THREE.MeshPhysicalMaterial({ color: '#fbf8f3', vertexColors: true, roughness: 0.3, clearcoat: 0.4 })),
    tongue: own(new THREE.MeshPhysicalMaterial({ color: '#d4696a', vertexColors: true, roughness: 0.45 })),
    glasses: own(new THREE.MeshPhysicalMaterial({ color: '#5d6168', vertexColors: true, roughness: 0.3, metalness: 0.2, clearcoat: 0.5 })),
    white: own(new THREE.MeshPhysicalMaterial({ color: '#f7f4f1', roughness: 0.45, envMapIntensity: 0.4 })),
    iris: own(new THREE.MeshStandardMaterial({ map: irisTexture(look.eyes), roughness: 0.6 })),
    cornea: own(new THREE.MeshPhysicalMaterial({
      color: '#ffffff', transmission: 1, roughness: 0.02, ior: 1.33, thickness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02,
    })),
    lash: own(new THREE.MeshStandardMaterial({ color: '#1d1311', roughness: 0.6 })),
    lens: own(new THREE.MeshPhysicalMaterial({ color: '#ffffff', transmission: 1, roughness: 0.04, ior: 1.5, thickness: 0.01, clearcoat: 1 })),
  }
  mats.brows = mats.hair
  if (look.beard || look.mustache) addStubble(mats.skin, { hair: look.hair, beard: !!look.beard, mustache: !!look.mustache, mouthY: drawn ? -0.53 : -0.47 })
  mats.beard = mats.facial
  mats.mustache = mats.facial
  if (face) {
    addFaceDecal(mats.skin, face.texture)
    own(face.texture)
  }
  if (anime) {
    // cel-shaded: flat colors, dark half-lidded eyes with a hard highlight
    mats.white = own(toonMaterial({ color: '#fbf7f4' }))
    mats.iris = own(new THREE.MeshBasicMaterial({ map: animeIrisTexture(look.eyes) }))
    mats.lash = own(new THREE.MeshBasicMaterial({ color: '#141012' }))
    mats.spark = own(new THREE.MeshBasicMaterial({ color: '#ffffff' }))
  }
  const geos = []
  const geo = (g) => (geos.push(g), g)

  // Eyes: ball (white + iris + cornea) rotates to look; lid cap swings to blink.
  const r = EYE.r
  const irisAngle = anime ? 0.74 : 0.52
  const ix = r * Math.sin(irisAngle)
  const iz = r * Math.cos(irisAngle)
  const Rc = 0.15
  const z0 = iz - Math.sqrt(Rc * Rc - ix * ix)
  const whiteGeo = geo(new THREE.SphereGeometry(r, 64, 48))
  const irisGeo = geo(new THREE.SphereGeometry(r * 1.002, 64, 24, 0, Math.PI * 2, 0, irisAngle).rotateX(Math.PI / 2))
  const corneaGeo = geo(new THREE.SphereGeometry(Rc, 64, 24, 0, Math.PI * 2, 0, Math.asin(ix / Rc) + 0.02).rotateX(Math.PI / 2))
  // Lid: a hemisphere hinged across the eye (rim through the eye corners).
  // Its front edge sits at the sculpted lid line when open, below the lower lid when shut.
  const lidOpen = Math.asin(LIDS.up)
  // anime faces rest half-lidded with lowered brows (a cool, unimpressed look)
  // the default eyes rest a little hooded with lower, flatter brows: a more grown-up look
  const restLid = anime ? 0.4 : 0.25
  const restBrow = anime ? -0.28 : -0.14
  const restTilt = anime ? 0.12 : -0.14
  const lidClosed = Math.asin(LIDS.low + 0.06)
  const lidGeo = geo(new THREE.SphereGeometry(r + 0.016, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2))
  const eyes = []
  for (const s of drawn ? [] : [-1, 1]) {
    const eye = new THREE.Group()
    eye.position.set(s * EYE.x, EYE.y, EYE.z)
    const ball = new THREE.Group()
    ball.add(new THREE.Mesh(whiteGeo, mats.white), new THREE.Mesh(irisGeo, mats.iris))
    if (anime) {
      // two hard highlights on the iris (no glassy cornea in this style)
      for (const [hx, hy, hr] of [[-0.42, 0.42, 0.04], [0.3, -0.3, 0.018]]) {
        const sp = new THREE.Mesh(geo(new THREE.CircleGeometry(hr, 20)), mats.spark)
        const dir = new THREE.Vector3(hx * s * 0.5, hy * 0.5, 1).normalize()
        sp.position.copy(dir).multiplyScalar(r * 1.012)
        sp.lookAt(dir.clone().multiplyScalar(2))
        sp.userData.noInk = true
        ball.add(sp)
      }
    } else {
      const c = new THREE.Mesh(corneaGeo, mats.cornea)
      c.position.z = z0
      ball.add(c)
    }
    ball.rotation.y = s * 0.06
    eye.add(ball)
    // lash line along the upper lid edge
    const hgt = r * LIDS.up + 0.012
    const rho = Math.sqrt((r + 0.05) ** 2 - hgt * hgt)
    const pts = []
    for (let i = 0; i <= 24; i++) {
      const phi = -1.25 + (i / 24) * 2.55 // inner → outer corner
      pts.push(new THREE.Vector3(s * rho * Math.sin(phi), hgt - 0.012 * Math.max(0, phi - 0.9), rho * Math.cos(phi)))
    }
    // the lash rides on the lid, so it follows blinks and half-closed lids
    const lashPivot = new THREE.Group()
    const lash = new THREE.Mesh(geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, anime ? 0.026 : 0.015, 10)), mats.lash)
    lash.userData.noInk = true
    if (anime) lash.scale.set(1.04, 1, 1.02)
    lashPivot.add(lash)
    eye.add(lashPivot)
    const lid = new THREE.Mesh(lidGeo, mats.lid)
    lid.castShadow = true
    lid.userData.noInk = true
    eye.add(lid)
    group.add(eye)
    eyes.push({ eye, ball, lid, lashPivot, side: s })
  }

  // Lenses (the frame comes from the sculpt).
  const lenses = new THREE.Group()
  const lensGeo = geo(new THREE.ShapeGeometry(lensShape(), 12))
  for (const s of [-1, 1]) {
    const m = new THREE.Mesh(lensGeo, mats.lens)
    m.position.set(s * GLASSES.x, GLASSES.y, GLASSES.z)
    m.rotation.y = s * GLASSES.tilt
    lenses.add(m)
  }
  group.add(lenses)

  // Brows: one sculpted brow, mirrored (a reflection, not a rotation).
  const brows = (drawn ? [] : [1, -1]).map((s) => {
    const pivot = new THREE.Group()
    pivot.position.set(s * BROW_CENTER[0], BROW_CENTER[1], BROW_CENTER[2])
    const mirror = new THREE.Group()
    mirror.scale.x = s
    pivot.add(mirror)
    group.add(pivot)
    return { pivot, mirror, side: s }
  })

  const meshes = {}
  const skins = [] // one sculpted skin per mouth opening (MOUTH_LEVELS)
  let disposed = false
  const ready = loadHeadData(step, { hat: hatOn && look.hat, style: anime ? 'anime' : drawn ? 'drawn' : 'memoji', cut: look.hairCut || 'messy', shape: look.faceShape || 'default', beard: !!look.beard, mustache: !!look.mustache }).then((data) => {
    if (disposed) return
    for (const d of data.skins) {
      const m = new THREE.Mesh(geo(toGeometry(d)), mats.skin)
      m.castShadow = true
      m.receiveShadow = true
      m.visible = false
      m.userData.open = d.open
      skins.push(m)
      group.add(m)
    }
    for (const part of [...PARTS, ...FACIAL_HAIR]) {
      if (!data[part]) continue
      const g = geo(toGeometry(data[part]))
      if (part === 'brows') {
        g.translate(-BROW_CENTER[0], -BROW_CENTER[1], -BROW_CENTER[2])
        for (const b of brows) {
          const m = new THREE.Mesh(g, mats.brows)
          m.castShadow = true
          b.mirror.add(m)
        }
        continue
      }
      const m = new THREE.Mesh(g, mats[part])
      m.castShadow = true
      m.receiveShadow = part === 'skin' || part === 'hair'
      meshes[part] = m
      group.add(m)
    }
    setGlasses(look.glasses)
    const hat = buildHat(look.hat, { own, geo, color: look.hatColor })
    if (hat) group.add(hat)
    if (look.collar) group.add(buildCollar({ own, geo, color: look.top || '#1d1a1c' }))
    if (drawn) {
      // sticker-style ink line around the head and hair
      const ink = outlineMaterial(0.016, '#2b1c1a')
      for (const m of [...skins, meshes.hair, meshes.beard, meshes.mustache]) if (m) m.add(new THREE.Mesh(m.geometry, ink))
    }
    if (anime) {
      for (const m of [meshes.glasses]) if (m) m.userData.noInk = true
      own({ dispose: toonify(group, { outline: 0.022 }) })
    }
    group.visible = true
    updateFace({ expr: { brow: 0, browY: 0, lid: 0, tilt: 0, squint: 0, open: 0.6, smile: 1 }, blink: 0, talk: 0, lookX: 0, lookY: 0 })
  })

  function setGlasses(on) {
    lenses.visible = !!on
    if (meshes.glasses) meshes.glasses.visible = !!on
  }

  // Same face state the classic head uses (see chibi/animate.js).
  function updateFace(f) {
    const e = f.expr
    // mouth: 0 = lips together … 1 = the full grin; show the nearest sculpted shape
    const talk = f.talk || 0
    const open = clamp(e.open * (talk > 0 ? 0.4 : 1) + talk * 0.85, 0, 1)
    let shown = null
    for (const m of skins) {
      if (!shown || Math.abs(m.userData.open - open) < Math.abs(shown.userData.open - open)) shown = m
    }
    for (const m of skins) m.visible = m === shown
    const level = shown ? shown.userData.open : open
    // upper teeth are fixed to the skull; the tongue rides on the jaw
    if (meshes.teeth) meshes.teeth.visible = level > 0.1
    if (meshes.tongue) {
      const h = 0.024 + 0.146 * level // mouth half-height, as in model.js
      meshes.tongue.visible = level > 0.3
      meshes.tongue.position.y = 1.3 * (0.17 - h)
    }
    // lids: 0 open … 1 closed; resting lid from the expression, plus the blink
    // the expression's lid, but never wider than the resting hooded lid (surprise still opens it a bit)
    const base = clamp(e.lid >= 0 ? Math.max(e.lid, restLid) : restLid + e.lid, -0.2, 1)
    const lid = clamp(base + (1 - base) * f.blink, 0, 1)
    const edge = lidOpen + (lidClosed - lidOpen) * lid
    for (const eye of eyes) {
      eye.lid.rotation.x = -edge
      eye.lid.rotation.z = eye.side * ((e.tilt || 0) + restTilt) * 0.6
      eye.lashPivot.rotation.x = lidOpen - edge
      eye.lashPivot.rotation.z = eye.lid.rotation.z
      eye.ball.rotation.y = eye.side * 0.06 + f.lookX * 0.35
      eye.ball.rotation.x = -f.lookY * 0.25
    }
    face?.draw({
      // the drawn face takes the plain expression: 0 is the neutral brow
      lid, lookX: f.lookX, lookY: f.lookY, brow: e.brow || 0, browY: e.browY || 0,
      open, smile: e.smile ?? 0, blush: e.blush ?? 0.5,
      tilt: e.tilt || 0, tears: e.tears || 0, pupil: e.pupil ?? 1, teeth: e.teeth || 0, gloom: e.gloom || 0,
      tremble: f.tremble || 0, t: f.t || 0,
    })
    for (const b of brows) {
      b.pivot.position.y = BROW_CENTER[1] + (e.browY || 0) * 2 - f.blink * 0.03 - (anime ? 0 : 0.035)
      b.pivot.rotation.z = ((e.brow || 0) + restBrow) * b.side * 0.6
    }
  }

  function dispose() {
    disposed = true
    for (const g of geos) g.dispose()
    for (const m of owned) {
      m.map?.dispose()
      m.dispose()
    }
  }

  return { group, ready, updateFace, setGlasses, meshes, lenses, dispose }
}
