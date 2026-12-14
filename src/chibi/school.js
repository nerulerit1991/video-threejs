// School backdrops, daytime, all procedural (no image files):
//   classroom: armchairs, green chalkboard, barred windows, ceiling lights
//   corridor:  tiled hallway, classroom doors with room plates, bulletin board
//   campus:    three-storey school building, flagpole, mango trees, walkway
//
// Like the Filipino night, each scene is one tile of PERIOD width, copied
// three times side by side and scrolled with the walk so it never runs out.
// Walls, desks, trunks are solid (obstacles) so the character can't walk through.
import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'
import { barkTextures, leafTextures } from './ground.js'
import { rng, foliageCardTexture, mangoTree, keepNormals } from './scenery.js'

export const SCHOOL_KINDS = ['classroom', 'corridor', 'campus']

// ---------- textures ----------
function canvasTex(w, h, draw, { repeat = false } = {}) {
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  draw(c.getContext('2d'), w, h)
  const t = new THREE.CanvasTexture(c)
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 8
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping
  return t
}

const FONT = '"Segoe Print", "Comic Sans MS", "Chalkboard SE", cursive'
const SIGN_FONT = '"Arial Black", "Segoe UI", Arial, sans-serif'

// Day sky with soft clouds (the scene background).
export function daySkyTexture() {
  return canvasTex(1024, 1024, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#4f8fdc')
    grad.addColorStop(0.55, '#9cc6f0')
    grad.addColorStop(1, '#dcebf7')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    const r = rng(5)
    for (let i = 0; i < 9; i++) {
      const cx = r() * w
      const cy = h * (0.12 + r() * 0.4)
      for (let k = 0; k < 9; k++) {
        const x = cx + (r() - 0.5) * 220
        const y = cy + (r() - 0.5) * 40
        const rad = 30 + r() * 50
        const c = g.createRadialGradient(x, y, 0, x, y, rad)
        c.addColorStop(0, 'rgba(255,255,255,0.75)')
        c.addColorStop(1, 'rgba(255,255,255,0)')
        g.fillStyle = c
        g.fillRect(x - rad, y - rad, rad * 2, rad * 2)
      }
    }
  })
}

// Wooden plank floor: one texture = 4 x 4 world units.
function woodFloorTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    const r = rng(17)
    const rows = 8
    const ph = h / rows
    for (let i = 0; i < rows; i++) {
      // planks of different lengths, staggered per row
      let x = -r() * 200
      while (x < w) {
        const len = 160 + r() * 200
        const v = 0.85 + r() * 0.3
        g.fillStyle = `rgb(${168 * v},${118 * v},${72 * v})`
        g.fillRect(x, i * ph, len, ph)
        // grain
        for (let k = 0; k < 7; k++) {
          g.strokeStyle = `rgba(80,45,20,${0.06 + r() * 0.08})`
          g.lineWidth = 1 + r()
          const y = i * ph + 4 + r() * (ph - 8)
          g.beginPath()
          g.moveTo(x, y)
          g.bezierCurveTo(x + len * 0.3, y + (r() - 0.5) * 6, x + len * 0.7, y + (r() - 0.5) * 6, x + len, y)
          g.stroke()
        }
        g.fillStyle = 'rgba(40,20,8,0.55)'
        g.fillRect(x, i * ph, 2, ph) // plank ends
        x += len
      }
      g.fillStyle = 'rgba(40,20,8,0.5)'
      g.fillRect(0, i * ph, w, 2) // plank seams
    }
  }, { repeat: true })
}

// Glossy hallway tiles: one texture = 2 x 2 world units (2 x 2 tiles).
function tileFloorTexture() {
  return canvasTex(256, 256, (g, w) => {
    const r = rng(9)
    const s = w / 2
    for (let i = 0; i < 2; i++)
      for (let j = 0; j < 2; j++) {
        g.fillStyle = (i + j) % 2 ? '#d9d3c4' : '#efe9dc'
        g.fillRect(i * s, j * s, s, s)
        // terrazzo chips
        for (let k = 0; k < 120; k++) {
          g.fillStyle = `rgba(${90 + r() * 80},${80 + r() * 70},${70 + r() * 60},${0.15 + r() * 0.25})`
          g.fillRect(i * s + r() * s, j * s + r() * s, 1 + r() * 2.5, 1 + r() * 2.5)
        }
      }
    g.strokeStyle = 'rgba(120,110,95,0.7)'
    g.lineWidth = 2
    for (const v of [0, s, w]) {
      g.beginPath(); g.moveTo(v, 0); g.lineTo(v, w); g.stroke()
      g.beginPath(); g.moveTo(0, v); g.lineTo(w, v); g.stroke()
    }
  }, { repeat: true })
}

function grassTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = '#5d8f3a'
    g.fillRect(0, 0, w, h)
    const r = rng(23)
    for (let i = 0; i < 60; i++) {
      const x = r() * w
      const y = r() * h
      const rad = 20 + r() * 50
      for (const [dx, dy] of [[0, 0], [w, 0], [-w, 0], [0, h], [0, -h]]) {
        const c = g.createRadialGradient(x + dx, y + dy, 0, x + dx, y + dy, rad)
        const light = r() > 0.5
        c.addColorStop(0, light ? 'rgba(150,190,80,0.35)' : 'rgba(40,80,30,0.3)')
        c.addColorStop(1, 'rgba(0,0,0,0)')
        g.fillStyle = c
        g.fillRect(x + dx - rad, y + dy - rad, rad * 2, rad * 2)
      }
    }
    for (let i = 0; i < 9000; i++) {
      const v = 0.7 + r() * 0.6
      g.strokeStyle = `rgba(${70 * v},${125 * v},${45 * v},0.6)`
      g.lineWidth = 1
      const x = r() * w
      const y = r() * h
      g.beginPath()
      g.moveTo(x, y)
      g.lineTo(x + (r() - 0.5) * 3, y - 3 - r() * 4)
      g.stroke()
    }
  }, { repeat: true })
}

function concreteTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#c9c3b6'
    g.fillRect(0, 0, w, h)
    const r = rng(29)
    for (let i = 0; i < 3000; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? 255 : 60},${r() > 0.5 ? 250 : 60},${r() > 0.5 ? 240 : 55},${r() * 0.12})`
      g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2)
    }
    g.strokeStyle = 'rgba(90,85,75,0.5)'
    g.lineWidth = 2
    g.strokeRect(1, 1, w - 2, h - 2) // slab joints
  }, { repeat: true })
}

function chalkboardTexture() {
  return canvasTex(1536, 512, (g, w, h) => {
    const grad = g.createRadialGradient(w / 2, h / 2, 50, w / 2, h / 2, w * 0.6)
    grad.addColorStop(0, '#2f5a44')
    grad.addColorStop(1, '#22432f')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    const r = rng(41)
    // old eraser smudges
    for (let i = 0; i < 14; i++) {
      g.fillStyle = `rgba(255,255,255,${0.02 + r() * 0.03})`
      g.beginPath()
      g.ellipse(r() * w, r() * h, 80 + r() * 160, 20 + r() * 40, (r() - 0.5) * 0.4, 0, Math.PI * 2)
      g.fill()
    }
    const chalk = (text, x, y, size, color = 'rgba(245,245,235,0.9)') => {
      g.font = `${size}px ${FONT}`
      g.fillStyle = color
      g.fillText(text, x, y)
      g.fillStyle = 'rgba(255,255,255,0.15)'
      g.fillText(text, x + 1.5, y + 1)
    }
    chalk('Magandang umaga, klase!', 70, 105, 78)
    chalk('Aralin 5: Mga Fraction', 90, 200, 52, 'rgba(255,236,150,0.9)')
    chalk('1/2 + 1/4 = 3/4', 120, 285, 56)
    chalk('2/3 of 9 = 6', 120, 365, 56)
    chalk('Takdang-aralin: p. 42', 120, 455, 44, 'rgba(170,220,255,0.9)')
    // a pie chart drawn in chalk
    g.strokeStyle = 'rgba(245,245,235,0.85)'
    g.lineWidth = 5
    g.beginPath()
    g.arc(1180, 310, 130, 0, Math.PI * 2)
    g.moveTo(1180, 180); g.lineTo(1180, 440)
    g.moveTo(1180, 310); g.lineTo(1310, 310)
    g.stroke()
    g.fillStyle = 'rgba(255,180,190,0.35)'
    g.beginPath()
    g.moveTo(1180, 310)
    g.arc(1180, 310, 128, -Math.PI / 2, 0)
    g.fill()
    chalk('1/4', 1210, 270, 40)
    chalk('1/2', 1080, 330, 40)
  })
}

function clockTexture() {
  return canvasTex(256, 256, (g, w) => {
    const c = w / 2
    g.fillStyle = '#fbfaf5'
    g.beginPath(); g.arc(c, c, c - 4, 0, Math.PI * 2); g.fill()
    g.lineWidth = 10
    g.strokeStyle = '#333'
    g.stroke()
    g.fillStyle = '#222'
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2
      g.fillRect(c + Math.sin(a) * 96 - 3, c - Math.cos(a) * 96 - 3, 6, 6)
    }
    const hand = (a, len, wid) => {
      g.lineWidth = wid
      g.lineCap = 'round'
      g.beginPath()
      g.moveTo(c, c)
      g.lineTo(c + Math.sin(a) * len, c - Math.cos(a) * len)
      g.stroke()
    }
    hand((7.75 / 12) * Math.PI * 2, 55, 9) // a quarter to eight
    hand((45 / 60) * Math.PI * 2, 85, 6)
  })
}

// What you see through a classroom window: sky, a mango tree, the next building.
function outsideTexture(seed = 1) {
  return canvasTex(512, 512, (g, w, h) => {
    const grad = g.createLinearGradient(0, 0, 0, h)
    grad.addColorStop(0, '#7fb2ea')
    grad.addColorStop(1, '#d8eaf8')
    g.fillStyle = grad
    g.fillRect(0, 0, w, h)
    const r = rng(seed * 13)
    g.fillStyle = '#e7dcc0' // a far school building
    g.fillRect(-20, h * 0.55, w * 0.7, h * 0.5)
    g.fillStyle = '#8fb6d6'
    for (let i = 0; i < 5; i++) g.fillRect(20 + i * 70, h * 0.62, 40, 50)
    for (let i = 0; i < 16; i++) {
      const x = w * (0.45 + r() * 0.6)
      const y = h * (0.25 + r() * 0.45)
      const rad = 50 + r() * 60
      g.fillStyle = `rgb(${50 + r() * 30},${100 + r() * 40},${40 + r() * 20})`
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill()
    }
    // the white steel grill over Filipino school windows
    g.strokeStyle = 'rgba(245,245,240,0.95)'
    g.lineWidth = 7
    for (let i = 0; i <= 4; i++) {
      g.beginPath(); g.moveTo((i * w) / 4, 0); g.lineTo((i * w) / 4, h); g.stroke()
    }
    g.lineWidth = 4
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 4; j++) {
        const x = (i + 0.5) * (w / 4)
        const y = (j + 0.5) * (h / 4)
        g.beginPath()
        g.moveTo(x, y - 50); g.lineTo(x + 50, y); g.lineTo(x, y + 50); g.lineTo(x - 50, y); g.closePath()
        g.stroke()
      }
  })
}

// Jalousie window into a classroom, seen from the corridor (dim inside).
function jalousieTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#4a5560'
    g.fillRect(0, 0, w, h)
    g.fillStyle = '#6b6352' // desks inside
    for (let i = 0; i < 4; i++) g.fillRect(10 + i * 64, h * 0.68, 44, 30)
    for (let i = 0; i < 12; i++) {
      g.fillStyle = 'rgba(200,225,240,0.28)'
      g.fillRect(0, i * (h / 12), w, h / 12 - 5)
      g.fillStyle = 'rgba(255,255,255,0.35)'
      g.fillRect(0, i * (h / 12), w, 2)
    }
    g.fillStyle = '#d9d4c6'
    g.fillRect(w / 2 - 4, 0, 8, h)
  })
}

function doorTexture() {
  return canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#8a5a34'
    g.fillRect(0, 0, w, h)
    const r = rng(3)
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(60,30,10,${0.08 + r() * 0.1})`
      g.lineWidth = 1 + r() * 2
      const x = r() * w
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (r() - 0.5) * 10, h); g.stroke()
    }
    g.strokeStyle = 'rgba(50,25,8,0.6)'
    g.lineWidth = 6
    g.strokeRect(30, 260, w - 60, 200) // lower panel
    g.fillStyle = '#9cc0d6' // glass pane
    g.fillRect(50, 50, w - 100, 160)
    g.strokeStyle = '#5a3a20'
    g.strokeRect(50, 50, w - 100, 160)
    g.fillStyle = '#d8c070' // handle
    g.fillRect(w - 48, 250, 14, 40)
  })
}

function bulletinTexture() {
  return canvasTex(512, 352, (g, w, h) => {
    g.fillStyle = '#b88a58' // cork
    g.fillRect(0, 0, w, h)
    const r = rng(11)
    for (let i = 0; i < 1500; i++) {
      g.fillStyle = `rgba(${r() > 0.5 ? 90 : 220},${r() > 0.5 ? 60 : 170},40,0.3)`
      g.fillRect(r() * w, r() * h, 2, 2)
    }
    g.fillStyle = '#c33a2e'
    g.fillRect(0, 0, w, 64)
    g.font = `bold 40px ${SIGN_FONT}`
    g.fillStyle = '#fff'
    g.textAlign = 'center'
    g.fillText('MGA ANUNSIYO', w / 2, 47)
    const papers = [['#fff7c2', 30, 90, 140, 110], ['#ffffff', 190, 84, 130, 160], ['#c8ecff', 345, 96, 140, 100], ['#ffd2df', 40, 220, 120, 110], ['#d5f5c8', 350, 215, 130, 115]]
    for (const [c, x, y, pw, ph] of papers) {
      g.save()
      g.translate(x + pw / 2, y + ph / 2)
      g.rotate((r() - 0.5) * 0.12)
      g.fillStyle = 'rgba(0,0,0,0.2)'
      g.fillRect(-pw / 2 + 4, -ph / 2 + 4, pw, ph)
      g.fillStyle = c
      g.fillRect(-pw / 2, -ph / 2, pw, ph)
      g.fillStyle = 'rgba(60,60,80,0.55)'
      for (let k = 0; k < 5; k++) g.fillRect(-pw / 2 + 12, -ph / 2 + 18 + k * 16, pw * (0.4 + r() * 0.4), 5)
      g.fillStyle = '#d33'
      g.beginPath(); g.arc(0, -ph / 2 + 6, 5, 0, Math.PI * 2); g.fill() // pushpin
      g.restore()
    }
  })
}

function signTexture(text, { bg = '#1f5e3a', fg = '#fff', w = 1024, h = 160, size = 86, border = '#e8c35a' } = {}) {
  return canvasTex(w, h, (g) => {
    g.fillStyle = bg
    g.fillRect(0, 0, w, h)
    g.strokeStyle = border
    g.lineWidth = 10
    g.strokeRect(8, 8, w - 16, h - 16)
    g.fillStyle = fg
    g.font = `bold ${size}px ${SIGN_FONT}`
    g.textAlign = 'center'
    g.textBaseline = 'middle'
    g.fillText(text, w / 2, h / 2 + 4)
  })
}

// Philippine flag: blue over red, white triangle at the hoist with the sun and three stars.
function flagTexture() {
  return canvasTex(512, 256, (g, w, h) => {
    g.fillStyle = '#0038a8'
    g.fillRect(0, 0, w, h / 2)
    g.fillStyle = '#ce1126'
    g.fillRect(0, h / 2, w, h / 2)
    const tw = h * 0.866
    g.fillStyle = '#ffffff'
    g.beginPath(); g.moveTo(0, 0); g.lineTo(tw, h / 2); g.lineTo(0, h); g.closePath(); g.fill()
    g.fillStyle = '#fcd116'
    const sun = [tw * 0.36, h / 2]
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2
      g.save()
      g.translate(...sun)
      g.rotate(a)
      g.beginPath(); g.moveTo(-5, 0); g.lineTo(5, 0); g.lineTo(0, 44); g.closePath(); g.fill()
      g.restore()
    }
    g.beginPath(); g.arc(...sun, 20, 0, Math.PI * 2); g.fill()
    const star = (x, y, rad) => {
      g.beginPath()
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2
        const rr = i % 2 ? rad * 0.42 : rad
        g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr)
      }
      g.fill()
    }
    star(18, 20, 11)
    star(18, h - 20, 11)
    star(tw - 26, h / 2, 11)
  })
}

// The building's front: one tile wide, three storeys, painted (geometry adds the slabs and posts).
function facadeTexture(P) {
  const W = 2048
  const H = 640
  const ppu = W / P
  return canvasTex(W, H, (g) => {
    g.fillStyle = '#efe2c0'
    g.fillRect(0, 0, W, H)
    const floorH = H / 3
    const bay = 4 * ppu
    for (let f = 0; f < 3; f++) {
      const y0 = f * floorH
      for (let x = 0; x < W; x += bay) {
        const mid = x + bay / 2
        const isDoor = f === 2 && Math.round(x / bay) % 3 === 1
        if (isDoor) {
          g.fillStyle = '#7a4c2a'
          g.fillRect(mid - 30, y0 + floorH * 0.28, 60, floorH * 0.72)
        } else {
          // window pair with grills
          for (const dx of [-0.32, 0.08]) {
            const wx = mid + dx * bay
            const ww = bay * 0.26
            g.fillStyle = '#6f97b8'
            g.fillRect(wx, y0 + floorH * 0.22, ww, floorH * 0.45)
            g.fillStyle = 'rgba(255,255,255,0.35)'
            g.fillRect(wx, y0 + floorH * 0.22, ww * 0.35, floorH * 0.45)
            g.strokeStyle = '#f5f2ea'
            g.lineWidth = 3
            g.strokeRect(wx, y0 + floorH * 0.22, ww, floorH * 0.45)
            g.beginPath(); g.moveTo(wx + ww / 2, y0 + floorH * 0.22); g.lineTo(wx + ww / 2, y0 + floorH * 0.67); g.stroke()
          }
        }
        // green railing band on the upper floors' open corridors
        if (f < 2) {
          g.fillStyle = '#2f6b45'
          g.fillRect(x, y0 + floorH * 0.74, bay, 6)
          for (let k = 0; k < 10; k++) g.fillRect(x + k * (bay / 10), y0 + floorH * 0.74, 3, floorH * 0.26)
        }
      }
      g.fillStyle = '#c9b48a' // floor band
      g.fillRect(0, y0 + floorH - 8, W, 8)
    }
  })
}

// ---------- geometry ----------
// Collects boxes/cylinders/planes per material and merges them, so a tile is a few meshes.
class Batch {
  constructor() {
    this.parts = {}
  }
  add(key, geo) {
    const g = geo.index ? geo.toNonIndexed() : geo
    ;(this.parts[key] ??= []).push(g)
    return g
  }
  // a box at (x, y, z), its own pieces offset by (lx, ly, lz) before turning by ry
  box(key, w, h, d, x, y, z, { ry = 0, lx = 0, ly = 0, lz = 0 } = {}) {
    const g = new THREE.BoxGeometry(w, h, d)
    g.translate(lx, ly, lz)
    if (ry) g.rotateY(ry)
    g.translate(x, y, z)
    return this.add(key, g)
  }
  cyl(key, rt, rb, h, x, y, z, seg = 12) {
    const g = new THREE.CylinderGeometry(rt, rb, h, seg)
    g.translate(x, y, z)
    return this.add(key, g)
  }
  // a flat textured panel facing +z
  panel(key, w, h, x, y, z) {
    const g = new THREE.PlaneGeometry(w, h)
    g.translate(x, y, z)
    return this.add(key, g)
  }
  build(tile, mats, D, { shadows = true } = {}) {
    for (const [k, list] of Object.entries(this.parts)) {
      const geo = D(mergeGeometries(list))
      list.forEach((g) => g.dispose())
      const m = new THREE.Mesh(geo, mats[k])
      m.castShadow = shadows && !mats[k].isMeshBasicMaterial
      m.receiveShadow = true
      tile.add(m)
    }
  }
}

// A floor plane for one tile, from the back (z0) to well past the camera.
function floorPlane(P, z0, z1, mat, y = 0) {
  const g = new THREE.PlaneGeometry(P, z1 - z0)
  g.rotateX(-Math.PI / 2)
  g.translate(P / 2, y, (z0 + z1) / 2)
  const m = new THREE.Mesh(g, mat)
  m.receiveShadow = true
  return m
}

// A ceiling, facing down only, so cameras above (high, bird's eye) see through it.
function ceilingPlane(P, z0, z1, y, mat) {
  const g = new THREE.PlaneGeometry(P, z1 - z0)
  g.rotateX(Math.PI / 2)
  g.translate(P / 2, y, (z0 + z1) / 2)
  return new THREE.Mesh(g, mat)
}

// Solid circles along a wall at z (the character stops ~1 unit in front of it).
function wallSolids(P, z, out) {
  for (let x = 0; x < P; x += 0.6) out.push([x, z - 0.4, 0.45])
}

// The common Filipino classroom seat: an armchair with a writing arm. Faces -z (the board).
function armchair(b, x, z) {
  const o = (lx, ly, lz) => ({ lx, ly, lz })
  b.box('chairWood', 0.95, 0.1, 0.9, x, 0, z, o(0, 0.78, 0)) // seat
  b.box('chairWood', 0.95, 0.75, 0.08, x, 0, z, o(0, 1.3, 0.44)) // backrest
  b.box('chairWood', 0.42, 0.06, 1.0, x, 0, z, o(0.48, 1.18, -0.15)) // writing arm (right)
  for (const [lx, lz] of [[-0.42, -0.4], [0.42, -0.4], [-0.42, 0.4], [0.42, 0.4]]) b.box('steel', 0.06, 0.78, 0.06, x, 0, z, o(lx, 0.39, lz))
  b.box('steel', 0.06, 0.42, 0.06, x, 0, z, o(0.62, 0.95, -0.4)) // arm post
  b.box('steel', 0.06, 0.6, 0.06, x, 0, z, o(-0.42, 1.08, 0.44))
  b.box('steel', 0.06, 0.6, 0.06, x, 0, z, o(0.42, 1.08, 0.44))
}

// ---------- the three scenes ----------
function buildClassroom(tile, mats, T, D, solids) {
  const P = 24
  const WALL = -10
  const H = 6.6
  const b = new Batch()
  tile.add(floorPlane(P, WALL, 40, mats.wood))
  tile.add(ceilingPlane(P, WALL, 40, H, mats.ceiling))
  b.panel('wall', P, H, P / 2, H / 2, WALL)
  b.box('wainscot', P, 1.4, 0.06, P / 2, 0.7, WALL + 0.03)
  b.box('trim', P, 0.1, 0.12, P / 2, 1.42, WALL + 0.06)
  b.box('trim', P, 0.18, 0.08, P / 2, 0.09, WALL + 0.1) // baseboard
  // chalkboard, chalk tray, clock
  b.box('frameWood', 9.5, 3.5, 0.1, P / 2, 3.35, WALL + 0.05)
  b.panel('board', 9.1, 3.1, P / 2, 3.35, WALL + 0.11)
  b.box('frameWood', 9.1, 0.07, 0.28, P / 2, 1.62, WALL + 0.2)
  b.box('chalk', 0.3, 0.05, 0.05, P / 2 - 2.5, 1.68, WALL + 0.2)
  b.box('eraser', 0.4, 0.1, 0.15, P / 2 + 3, 1.71, WALL + 0.2)
  const clock = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 32)
  clock.rotateX(Math.PI / 2)
  clock.rotateZ(Math.PI / 2) // texture upright
  clock.translate(P / 2, 5.75, WALL + 0.05)
  b.add('clock', clock)
  // windows on both sides of the board, with sills and frames
  for (const wx of [3.2, P - 3.2]) {
    b.box('trim', 3.9, 3.1, 0.08, wx, 3.5, WALL + 0.04)
    b.panel(wx < P / 2 ? 'outsideA' : 'outsideB', 3.6, 2.8, wx, 3.5, WALL + 0.09)
    b.box('trim', 4.1, 0.1, 0.35, wx, 2.05, WALL + 0.17)
  }
  // posters and the flag beside the board
  b.panel('flag', 1.3, 0.65, 6.6, 4.6, WALL + 0.04)
  b.panel('poster', 1.1, 1.5, P - 6.6, 3.9, WALL + 0.04)
  // ceiling lights
  for (const z of [-7, -2, 3])
    for (const x of [6, 18]) b.box('lamp', 3.2, 0.1, 0.45, x, H - 0.06, z)
  // teacher's table
  const tx = P / 2 + 4.2
  const tz = -7.7
  b.box('frameWood', 3, 0.12, 1.3, tx, 1.25, tz)
  b.box('frameWood', 2.9, 1.1, 0.08, tx, 0.65, tz - 0.6) // modesty panel (board side)
  for (const sx of [-1.4, 1.4]) b.box('frameWood', 0.12, 1.2, 1.2, tx + sx, 0.6, tz)
  b.box('book', 0.6, 0.12, 0.45, tx - 0.6, 1.37, tz + 0.1)
  b.box('bookB', 0.5, 0.1, 0.4, tx - 0.55, 1.48, tz + 0.12)
  solids.push([tx - 0.8, tz, 0.75], [tx + 0.8, tz, 0.75])
  // three rows of armchairs, an aisle in the middle in front of the board
  for (const z of [-2.2, -4.4, -6.4])
    for (const x of [1.6, 4.2, 6.8, P - 6.8, P - 4.2, P - 1.6]) {
      armchair(b, x, z)
      solids.push([x, z, 0.45])
    }
  wallSolids(P, WALL, solids)
  b.build(tile, mats, D)
}

function buildCorridor(tile, mats, T, D, solids) {
  const P = 20
  const WALL = -4.5
  const H = 6
  const b = new Batch()
  tile.add(floorPlane(P, WALL, 40, mats.tiles))
  tile.add(ceilingPlane(P, WALL, 40, H, mats.ceiling))
  b.panel('wall', P, H, P / 2, H / 2, WALL)
  b.box('wainscotBlue', P, 1.5, 0.05, P / 2, 0.75, WALL + 0.025)
  b.box('trim', P, 0.1, 0.1, P / 2, 1.52, WALL + 0.05)
  b.box('trim', P, 0.16, 0.07, P / 2, 0.08, WALL + 0.06)
  // two classroom doors with frames and room plates
  for (const [dx, plate] of [[2.6, 'plateA'], [P - 2.6, 'plateB']]) {
    b.box('trim', 2.2, 4.1, 0.1, dx, 2.05, WALL + 0.05)
    b.panel('door', 1.85, 3.85, dx, 1.95, WALL + 0.11)
    b.box('frameWood', 2.3, 0.55, 0.08, dx, 4.55, WALL + 0.06)
    b.panel(plate, 2.2, 0.46, dx, 4.55, WALL + 0.11)
  }
  // jalousie windows into the classrooms
  for (const wx of [6.3, P - 6.3]) {
    b.box('trim', 2.9, 2.2, 0.08, wx, 3.7, WALL + 0.04)
    b.panel('jalousie', 2.7, 2.0, wx, 3.7, WALL + 0.09)
  }
  // bulletin board behind the character
  b.box('frameWood', 3.5, 2.45, 0.08, P / 2, 2.85, WALL + 0.04)
  b.panel('bulletin', 3.3, 2.25, P / 2, 2.85, WALL + 0.09)
  b.panel('signMotto', 4.2, 0.6, P / 2, 4.75, WALL + 0.04)
  // waste bins (nabubulok / di-nabubulok) by the window
  b.cyl('binGreen', 0.32, 0.27, 0.9, 7.9, 0.45, WALL + 0.5, 16)
  b.cyl('binBlue', 0.32, 0.27, 0.9, 8.65, 0.45, WALL + 0.5, 16)
  solids.push([8.25, WALL + 0.5, 0.6])
  // ceiling lights down the hall
  for (const x of [5, 15]) b.box('lamp', 2.8, 0.1, 0.45, x, H - 0.06, -1.5)
  wallSolids(P, WALL, solids)
  b.build(tile, mats, D)
}

function buildCampus(tile, mats, T, D, solids, out, r) {
  const P = 48
  const FRONT = -26 // building face
  const b = new Batch()
  tile.add(floorPlane(P, -60, 40, mats.grass))
  // concrete walkway along the front (the character walks on it) and a path to the entrance
  const walk = floorPlane(P, -1.6, 1.6, mats.concrete, 0.012)
  tile.add(walk)
  const pathEnd = FRONT + 2.2 // up to the entrance
  const pathG = new THREE.PlaneGeometry(3.2, -1.6 - pathEnd)
  pathG.rotateX(-Math.PI / 2)
  pathG.translate(P / 2, 0.011, (pathEnd - 1.6) / 2)
  const path = new THREE.Mesh(D(pathG), mats.path)
  path.receiveShadow = true
  tile.add(path)
  // kerbs
  b.box('kerb', P, 0.12, 0.15, P / 2, 0.06, -1.65)
  b.box('kerb', P, 0.12, 0.15, P / 2, 0.06, 1.65)
  // the school building
  b.panel('facade', P, 15, P / 2, 7.5, FRONT)
  for (const y of [5, 10]) b.box('slab', P, 0.35, 2.2, P / 2, y, FRONT + 1.1)
  b.box('slab', P, 0.5, 2.8, P / 2, 15.1, FRONT + 1.2)
  for (let x = 0; x < P; x += 4) b.box('post', 0.45, 15, 0.45, x, 7.5, FRONT + 2.0)
  // gable roof: a triangular prism along x
  const roof = new THREE.CylinderGeometry(3.2, 3.2, P, 3, 1)
  roof.rotateZ(Math.PI / 2)
  roof.rotateX(Math.PI / 6)
  roof.scale(1, 0.75, 1.15)
  roof.translate(P / 2, 16.9, FRONT + 0.3)
  b.add('roof', roof)
  b.panel('schoolSign', 9, 1.4, P / 2, 3.9, FRONT + 2.25)
  b.box('frameWood', 3.6, 0.3, 2.2, P / 2, 3.2, FRONT + 1.1) // entrance canopy beam
  for (let x = 0; x <= P; x += 4) solids.push([x, FRONT + 2.0, 0.4])
  wallSolids(P, FRONT + 1.4, solids)
  // flagpole on a concrete base, flag waved in update()
  const fx = P / 2 + 7
  const fz = -12
  b.cyl('concreteBox', 1.1, 1.25, 0.5, fx, 0.25, fz, 24)
  b.cyl('concreteBox', 0.7, 0.8, 0.35, fx, 0.67, fz, 24)
  b.cyl('pole', 0.06, 0.09, 12, fx, 6.5, fz)
  b.cyl('pole', 0.16, 0.16, 0.16, fx, 12.55, fz, 16)
  solids.push([fx, fz, 1.2])
  // garden planters by the walkway
  for (const px of [7, P - 7]) {
    b.box('concreteBox', 3.2, 0.6, 1.1, px, 0.3, -2.6)
    for (let k = 0; k < 5; k++) {
      const s = new THREE.IcosahedronGeometry(0.35 + r() * 0.12, 1)
      s.translate(px - 1.2 + k * 0.6, 0.85, -2.6 + (r() - 0.5) * 0.3)
      b.add('shrub', s)
    }
    solids.push([px - 0.9, -2.6, 0.55], [px + 0.9, -2.6, 0.55])
  }
  // benches under the trees
  for (const [bx, bz] of [[10, -9.2], [P - 12, -15.6]]) {
    b.box('chairWood', 2.4, 0.1, 0.6, bx, 0.75, bz)
    b.box('chairWood', 2.4, 0.5, 0.08, bx, 1.15, bz - 0.28)
    for (const sx of [-1, 1]) b.box('steel', 0.08, 0.75, 0.55, bx + sx, 0.375, bz)
    solids.push([bx - 0.7, bz, 0.4], [bx + 0.7, bz, 0.4])
  }
  // mango trees (shared with the night scene's builder)
  for (const [x, z, s] of [[6, -11, 1.25], [P - 8, -18, 1.35], [14, -19, 1.15], [P - 2.5, -9, 1.05], [33, -21, 1.0]]) {
    mangoTree(x, z, s, r, out)
    solids.push([x, z, 0.36 * s])
  }
  b.build(tile, mats, D)
  return { flagPos: [fx, 11.5, fz] }
}

// ---------- scene factory ----------
const PERIODS = { classroom: 24, corridor: 20, campus: 48 }

export function createSchool(kind = 'classroom') {
  const P = PERIODS[kind] || PERIODS.classroom
  const disposables = []
  const D = (x) => (disposables.push(x), x)
  const std = (o) => D(new THREE.MeshStandardMaterial({ roughness: 0.85, ...o }))
  const basic = (o) => D(new THREE.MeshBasicMaterial({ fog: false, ...o }))
  const tex = (t, rx = 1, ry = 1) => {
    D(t)
    t.repeat.set(rx, ry)
    return t
  }

  const mats = {
    wall: std({ color: kind === 'corridor' ? '#f1e7cf' : '#f3ead6', roughness: 0.92 }),
    wainscot: std({ color: '#5f8f6c' }),
    wainscotBlue: std({ color: '#6f9ab8' }),
    trim: std({ color: '#f7f4ec', roughness: 0.6 }),
    ceiling: std({ color: '#f5f2ea', roughness: 0.95 }),
    lamp: basic({ color: '#fffdf4' }),
    frameWood: std({ color: '#7b5230', roughness: 0.7 }),
    chairWood: std({ color: '#a8743f', roughness: 0.6 }),
    steel: std({ color: '#3b3f44', metalness: 0.6, roughness: 0.4 }),
    chalk: std({ color: '#ffffff' }),
    eraser: std({ color: '#2c3e7a' }),
    book: std({ color: '#c0392b' }),
    bookB: std({ color: '#2e86c1' }),
    clock: std({ map: D(clockTexture()), roughness: 0.4 }),
    board: std({ map: D(chalkboardTexture()), roughness: 0.95 }),
    outsideA: basic({ map: D(outsideTexture(1)) }),
    outsideB: basic({ map: D(outsideTexture(2)) }),
    flag: std({ map: D(flagTexture()), side: THREE.DoubleSide, roughness: 0.8 }),
    poster: std({ map: D(signTexture('BASA!', { bg: '#f6c445', fg: '#7a2b10', w: 256, h: 360, size: 62, border: '#c0392b' })) }),
    door: std({ map: D(doorTexture()), roughness: 0.6 }),
    jalousie: basic({ map: D(jalousieTexture()) }),
    bulletin: std({ map: D(bulletinTexture()) }),
    plateA: std({ map: D(signTexture('Baitang 7 – Sampaguita', { size: 70 })) }),
    plateB: std({ map: D(signTexture('Baitang 7 – Ilang-Ilang', { size: 70 })) }),
    signMotto: std({ map: D(signTexture('Bawal tumakbo sa pasilyo', { bg: '#fff6d8', fg: '#1f4f8a', border: '#1f4f8a', size: 70 })) }),
    binGreen: std({ color: '#2f8f46', roughness: 0.5 }),
    binBlue: std({ color: '#2a63b8', roughness: 0.5 }),
    wood: std({ map: tex(woodFloorTexture(), P / 4, 50 / 4), roughness: 0.55 }),
    tiles: std({ map: tex(tileFloorTexture(), P / 2, 45 / 2), roughness: 0.25, metalness: 0.05 }),
    grass: std({ map: tex(grassTexture(), P / 6, 100 / 6), roughness: 1 }),
    concrete: std({ map: tex(concreteTexture(), P / 3, 1) }),
    kerb: std({ color: '#d8d2c4' }),
    concreteBox: std({ color: '#cfc8b8' }),
    facade: std({ map: D(facadeTexture(P)), roughness: 0.9 }),
    slab: std({ color: '#e9dcb8' }),
    post: std({ color: '#f2e8cc' }),
    roof: std({ color: '#2f6b45', roughness: 0.6, flatShading: true }),
    schoolSign: std({ map: D(signTexture('MATAAS NA PAARALAN', { size: 78 })) }),
    pole: std({ color: '#d9dde0', metalness: 0.7, roughness: 0.3 }),
    shrub: std({ color: '#3f7a32', flatShading: true }),
  }
  // the concrete path to the entrance runs the other way
  const pathTex = D(concreteTexture())
  pathTex.repeat.set(1, 7)
  mats.path = std({ map: pathTex })

  const r = rng(kind.length * 31 + 7)
  const tile = new THREE.Group()
  const solids = []
  let flag = null
  if (kind === 'corridor') buildCorridor(tile, mats, null, D, solids)
  else if (kind === 'campus') {
    // mango trees use the night scene's materials (bark + leafy canopy + leaf cards)
    const bark = barkTextures()
    const leaves = leafTextures()
    for (const t of [bark.map, bark.normal, leaves.map, leaves.normal]) D(t)
    leaves.map.repeat.set(3, 3)
    leaves.normal.repeat.set(3, 3)
    mats.bark = std({ vertexColors: true, map: bark.map, normalMap: bark.normal, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.95 })
    mats.canopy = std({ vertexColors: true, map: leaves.map, normalMap: leaves.normal, normalScale: new THREE.Vector2(1.6, 1.6), roughness: 0.8, color: '#cfe8b0' })
    mats.foliage = D(keepNormals(new THREE.MeshStandardMaterial({ vertexColors: true, map: D(foliageCardTexture()), alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.8, color: '#d8f0b8' })))
    const out = { bark: [], canopy: [], foliage: [] }
    const { flagPos } = buildCampus(tile, mats, null, D, solids, out, r)
    for (const [k, list] of Object.entries(out)) {
      if (!list.length) continue
      const m = new THREE.Mesh(D(mergeGeometries(list)), mats[k])
      m.castShadow = m.receiveShadow = true
      tile.add(m)
    }
    // the flag: a small cloth grid, waved in update (all tile copies share it)
    const fg = D(new THREE.PlaneGeometry(2.6, 1.3, 16, 6))
    fg.translate(1.3, 0, 0) // hoist at the pole
    const mesh = new THREE.Mesh(fg, mats.flag)
    mesh.position.set(...flagPos)
    mesh.castShadow = true
    tile.add(mesh)
    flag = { geo: fg, base: Float32Array.from(fg.attributes.position.array) }
  } else buildClassroom(tile, mats, null, D, solids)

  // three copies side by side so the walk can scroll forever
  const scroll = new THREE.Group()
  for (const k of [-1, 0, 1]) {
    const c = k === 0 ? tile : tile.clone()
    c.position.x = k * P - P / 2
    scroll.add(c)
  }
  const group = new THREE.Group()
  group.name = `school-${kind}`
  group.add(scroll)

  // lights that look out the windows / sun lit materials dim with the shot's darkness
  const glowing = [mats.outsideA, mats.outsideB, mats.jalousie, mats.lamp]

  return {
    group,
    obstacles: { period: P, offsetX: P / 2, list: solids },
    setDarkness(k) {
      for (const m of glowing) m.color.setScalar(0.2 + 0.8 * k)
    },
    update(travel, t) {
      const mod = (v) => ((v % P) + P) % P
      scroll.position.x = -mod(travel.x)
      scroll.position.z = -travel.z
      if (flag) {
        // a travelling wave, stronger toward the free end; pure function of t
        const pos = flag.geo.attributes.position
        const b = flag.base
        for (let i = 0; i < pos.count; i++) {
          const x = b[i * 3]
          const y = b[i * 3 + 1]
          const amp = (x / 2.6) * 0.22
          pos.setXYZ(i, x, y - (x / 2.6) * 0.08, Math.sin(x * 2.4 - t * 6) * amp + Math.sin(x * 1.3 + y - t * 3.7) * amp * 0.5)
        }
        pos.needsUpdate = true
        flag.geo.computeVertexNormals()
      }
    },
    dispose() {
      for (const d of disposables) d.dispose?.()
    },
  }
}

// Light for each school scene (applied by the stage).
export const SCHOOL_LIGHT = {
  classroom: {
    hemi: ['#fffaf0', '#b89a7a', 1.15], key: ['#fff3e0', 2.0], fill: ['#e6efff', 0.7], rim: ['#fff6e8', 1.3, [-3, 5, -6]],
    env: 0.55, fog: ['#efe6d2', 30, 90],
  },
  corridor: {
    hemi: ['#fffaf0', '#b0a68e', 1.15], key: ['#fff3e0', 1.9], fill: ['#e6efff', 0.7], rim: ['#fff6e8', 1.2, [-3, 5, -6]],
    env: 0.6, fog: ['#efe6d2', 30, 90],
  },
  campus: {
    hemi: ['#cfe6ff', '#7d8f55', 1.15], key: ['#fff1d8', 2.6], fill: ['#bcd6ff', 0.5], rim: ['#fff4e0', 1.5, [-3, 6, -8]],
    env: 0.6, fog: ['#cfe3f7', 45, 130],
  },
}
