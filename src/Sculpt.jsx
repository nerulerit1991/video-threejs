import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { buildSculptedHead, SCULPT_DETAIL as DETAIL } from './sdf/head.js'
import './studio.css'

// Prototype: a head sculpted in code (signed distance functions → mesh),
// shown next to the reference so the two can be compared directly.

export default function Sculpt() {
  const mountRef = useRef(null)
  const ctx = useRef(null)
  const [detail, setDetail] = useState('Normal')
  const [glassesOn, setGlassesOn] = useState(false)
  const [hatOn, setHatOn] = useState(true)
  const [cut, setCut] = useState('messy')
  const [hairColor, setHairColor] = useState('#1c1a1d')
  const style = 'drawn'
  const [bg, setBg] = useState('#000000')
  const [status, setStatus] = useState('')
  const [turntable, setTurntable] = useState(false)
  const [face, setFace] = useState({ open: 1, lid: 0, brow: 0, browY: 0, look: 0 })

  useEffect(() => {
    const mount = mountRef.current
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.NeutralToneMapping
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    mount.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const pmrem = new THREE.PMREMGenerator(renderer)
    scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.75
    scene.add(new THREE.HemisphereLight(0xfff4ec, 0x6a5048, 0.8))
    const key = new THREE.DirectionalLight(0xfff2e6, 2.0)
    key.position.set(-2.5, 4, 6)
    // Soft self-shadowing: hair onto forehead, nose onto lip, glasses onto cheeks.
    key.castShadow = true
    key.shadow.mapSize.set(2048, 2048)
    key.shadow.radius = 6
    key.shadow.blurSamples = 16
    key.shadow.bias = -0.0004
    key.shadow.normalBias = 0.02
    Object.assign(key.shadow.camera, { left: -1.9, right: 1.9, top: 2.1, bottom: -1.7, near: 3, far: 13 })
    scene.add(key)
    const fill = new THREE.DirectionalLight(0xffe8e0, 0.5)
    fill.position.set(4, 0, 4)
    scene.add(fill)
    const rim = new THREE.DirectionalLight(0xffffff, 1.4)
    rim.position.set(2, 3, -5)
    scene.add(rim)

    const camera = new THREE.PerspectiveCamera(26, 1, 0.1, 100)
    camera.position.set(0, 0.25, 7.8)
    const controls = new OrbitControls(camera, renderer.domElement)
    controls.target.set(0, 0.25, 0)
    controls.enableDamping = true

    const resize = () => {
      const w = mount.clientWidth
      const h = mount.clientHeight
      renderer.setSize(w, h, false)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(mount)

    // Turntable review: front, three-quarter, side and back at once, so a fix
    // that helps one angle but breaks another shows up immediately.
    const views = [0, 0.75, Math.PI / 2, Math.PI].map(() => new THREE.PerspectiveCamera(26, 1, 0.1, 100))
    const view = { turntable: false }
    let raf = 0
    const loop = () => {
      raf = requestAnimationFrame(loop)
      controls.update()
      const size = renderer.getSize(new THREE.Vector2())
      if (!view.turntable) {
        renderer.setScissorTest(false)
        renderer.setViewport(0, 0, size.x, size.y)
        renderer.render(scene, camera)
        return
      }
      const w = size.x / 2
      const h = size.y / 2
      const angles = [0, 0.75, Math.PI / 2, Math.PI]
      renderer.setScissorTest(true)
      views.forEach((cam, i) => {
        const a = angles[i]
        cam.aspect = w / h
        cam.position.set(Math.sin(a) * 8.6, 0.35, Math.cos(a) * 8.6)
        cam.lookAt(0, 0.25, 0)
        cam.updateProjectionMatrix()
        const x = (i % 2) * w
        const y = (1 - Math.floor(i / 2)) * h
        renderer.setViewport(x, y, w, h)
        renderer.setScissor(x, y, w, h)
        renderer.render(scene, cam)
      })
    }
    loop()

    let head = null
    function build(step, withGlasses, withHat, style, cut, hairColor) {
      const animeOn = style === 'anime'
      if (head) {
        scene.remove(head.group)
        head.dispose()
      }
      const t0 = performance.now()
      setStatus('Sculpting…')
      head = buildSculptedHead({ glasses: withGlasses, hat: withHat ? 'ninja' : 'none', style, collar: animeOn, eyes: animeOn ? '#5a4a50' : style === 'drawn' ? '#56504f' : '#6b4220', skin: animeOn ? '#f7dccb' : '#f4c9ae', hair: animeOn ? '#40363b' : style === 'drawn' ? hairColor : '#26221f', hairCut: cut }, { step })
      scene.add(head.group)
      const mine = head
      head.ready.then(
        () => {
          if (mine !== head) return
          setStatus(`Built in ${((performance.now() - t0) / 1000).toFixed(1)} s`)
          ctx.current.applyFace()
        },
        (err) => setStatus('Error: ' + err.message),
      )
    }
    const getHead = () => head
    ctx.current = { build, getHead, scene, camera, controls, view, applyFace: () => {} }
    window.__sculpt = ctx.current

    return () => {
      head?.dispose()
      cancelAnimationFrame(raf)
      ro.disconnect()
      controls.dispose()
      renderer.dispose()
      pmrem.dispose()
      renderer.domElement.remove()
    }
  }, [])

  useEffect(() => {
    if (ctx.current) ctx.current.view.turntable = turntable
  }, [turntable])

  useEffect(() => {
    ctx.current?.build(DETAIL[detail], glassesOn, hatOn, style, cut, hairColor)
  }, [detail, glassesOn, hatOn, style, cut, hairColor])

  // Face test controls: mouth open, lid closed, brows, look direction.
  useEffect(() => {
    const c = ctx.current
    if (!c) return
    c.applyFace = () =>
      c.getHead()?.updateFace({
        expr: { open: face.open, lid: face.lid, brow: face.brow, browY: face.browY, tilt: 0, squint: 0, smile: 1 },
        blink: 0,
        talk: 0,
        lookX: face.look,
        lookY: 0,
      })
    c.applyFace()
  }, [face])

  useEffect(() => {
    if (ctx.current) ctx.current.scene.background = new THREE.Color(bg)
  }, [bg])

  return (
    <div className="sculpt">
      <header className="sculpt-bar">
        <strong>Sculpted head prototype</strong>
        <label>
          Detail{' '}
          <select value={detail} onChange={(e) => setDetail(e.target.value)}>
            {Object.keys(DETAIL).map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={glassesOn} onChange={(e) => setGlassesOn(e.target.checked)} /> Glasses
        </label>
        <label>
          <input type="checkbox" checked={hatOn} onChange={(e) => setHatOn(e.target.checked)} /> Hat
        </label>
        <label>
          Hair
          <select value={cut} onChange={(e) => setCut(e.target.value)}>
            {['messy', 'swept', 'spiky', 'buzz'].map((c) => <option key={c}>{c}</option>)}
          </select>
        </label>
        <label>
          Color
          <select value={hairColor} onChange={(e) => setHairColor(e.target.value)}>
            {Object.entries({ black: '#1c1a1d', brown: '#5a3a24', yellow: '#e0c060', red: '#a8332c', 'dark orange': '#c0571f', grey: '#8d8b90' }).map(([n, c]) => <option key={n} value={c}>{n}</option>)}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={turntable} onChange={(e) => setTurntable(e.target.checked)} /> Turntable (4 angles)
        </label>
        <label>
          Background{' '}
          <select value={bg} onChange={(e) => setBg(e.target.value)}>
            <option value="#000000">Black</option>
            <option value="#e07a63">Coral</option>
            <option value="#f3ece6">Light</option>
          </select>
        </label>
        {[['open', 'Mouth', 0, 1], ['lid', 'Lids', 0, 1], ['brow', 'Brow angle', -0.5, 0.5], ['browY', 'Brow height', -0.05, 0.08], ['look', 'Look', -1, 1]].map(([k, label, lo, hi]) => (
          <label key={k}>
            {label}{' '}
            <input type="range" min={lo} max={hi} step={0.01} value={face[k]} onChange={(e) => setFace({ ...face, [k]: +e.target.value })} />
          </label>
        ))}
        <span className="muted">{status}</span>
        <span className="muted">Drag to orbit</span>
      </header>
      <div className="sculpt-views">
        <div className="sculpt-canvas" ref={mountRef} />
        <img className="sculpt-ref" src="/ref-memoji.png" alt="Reference" />
      </div>
    </div>
  )
}
