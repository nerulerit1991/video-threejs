// Depth of field with round bokeh, as one post-processing pass.
//
// 1. A depth-only pre-pass of the scene. Materials with cut-out alpha (palm
//    leaflets, banana leaves, foliage cards) render with their own shader so
//    their holes stay holes; see-through glows and sprites write no depth.
// 2. A gather blur (golden-angle spiral, after Dennis Gustafsson's "Bokeh
//    depth of field in a single pass"): each pixel's blur size comes from how
//    far it is from the focus distance. It runs on the HDR image before tone
//    mapping, so bright fireflies, stars and windows bloom into soft discs.
import * as THREE from 'three'
import { Pass, FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js'

const BokehShader = {
  uniforms: {
    tColor: { value: null },
    tDepth: { value: null },
    uTexel: { value: new THREE.Vector2(1, 1) },
    uNear: { value: 0.1 },
    uFar: { value: 100 },
    uFocus: { value: 8 },
    uScale: { value: 5 },
    uMaxBlur: { value: 10 },
    uRadScale: { value: 0.8 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    #include <packing>
    uniform sampler2D tColor;
    uniform sampler2D tDepth;
    uniform vec2 uTexel;
    uniform float uNear, uFar, uFocus, uScale, uMaxBlur;
    uniform float uRadScale; // spiral step: smaller = more samples, smoother discs
    varying vec2 vUv;

    const float GOLDEN_ANGLE = 2.39996323;

    float viewDepth(vec2 uv) {
      return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar);
    }
    // Circle of confusion in pixels: 0 at the focus distance, growing in front and behind.
    float blurSize(float z) {
      return clamp(abs(1.0 / uFocus - 1.0 / z) * uScale, 0.0, 1.0) * uMaxBlur;
    }

    void main() {
      vec4 c0 = texture2D(tColor, vUv);
      float cz = viewDepth(vUv);
      float cs = blurSize(cz);
      vec3 col = c0.rgb;
      float tot = 1.0;
      float radius = uRadScale;
      float ang = 0.0;
      for (int i = 0; i < 160; i++) {
        if (radius >= uMaxBlur) break;
        vec2 tc = vUv + vec2(cos(ang), sin(ang)) * uTexel * radius;
        vec3 sc = texture2D(tColor, tc).rgb;
        float sz = viewDepth(tc);
        float ss = blurSize(sz);
        // a sharper thing behind may not smear over this pixel
        if (sz > cz) ss = clamp(ss, 0.0, cs * 2.0);
        float m = smoothstep(radius - 0.5, radius + 0.5, ss);
        col += mix(col / tot, sc, m);
        tot += 1.0;
        ang += GOLDEN_ANGLE;
        radius += uRadScale / radius;
      }
      gl_FragColor = vec4(col / tot, c0.a);
    }`,
}

export class BokehDOFPass extends Pass {
  constructor(scene, camera) {
    super()
    this.scene = scene
    this.camera = camera
    this.focus = 8 // world units from the camera that stay sharp
    this.strength = 0.5 // 0 = everything sharp, 1 = very shallow focus
    this.depthTarget = new THREE.WebGLRenderTarget(1, 1)
    this.depthTarget.depthTexture = new THREE.DepthTexture(1, 1, THREE.FloatType)
    this.depthMaterial = new THREE.MeshBasicMaterial({ colorWrite: false })
    this.material = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(BokehShader.uniforms),
      vertexShader: BokehShader.vertexShader,
      fragmentShader: BokehShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    })
    this.quad = new FullScreenQuad(this.material)
  }

  setSize(width, height) {
    this.depthTarget.setSize(width, height)
    const u = this.material.uniforms
    u.uTexel.value.set(1 / width, 1 / height)
    // blur radius scales with the frame, so 720p and 1080p renders match
    u.uMaxBlur.value = Math.max(3, height * 0.012)
    // about maxBlur² / (2 · step) samples: keep it near 100 even for 4K supersampled renders
    u.uRadScale.value = Math.max(0.5, u.uMaxBlur.value ** 2 / 200)
  }

  renderDepth(renderer) {
    const { scene } = this
    // Cut-out and see-through materials keep their own shader in the override
    // pass (restored afterwards: the AO pass needs them overridden).
    const kept = []
    scene.traverseVisible((o) => {
      const mats = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []
      for (const m of mats) {
        if (m.allowOverride !== false && (m.alphaTest > 0 || m.transparent || !m.depthWrite || m.isSpriteMaterial || m.isPointsMaterial)) {
          m.allowOverride = false
          kept.push(m)
        }
      }
    })
    const shadows = renderer.shadowMap.autoUpdate
    const background = scene.background
    renderer.shadowMap.autoUpdate = false // the shadow maps from the main pass are still good
    scene.background = null
    scene.overrideMaterial = this.depthMaterial
    renderer.setRenderTarget(this.depthTarget)
    renderer.clear()
    renderer.render(scene, this.camera)
    scene.overrideMaterial = null
    scene.background = background
    renderer.shadowMap.autoUpdate = shadows
    for (const m of kept) m.allowOverride = true
  }

  render(renderer, writeBuffer, readBuffer) {
    this.renderDepth(renderer)
    const u = this.material.uniforms
    u.tColor.value = readBuffer.texture
    u.tDepth.value = this.depthTarget.depthTexture
    u.uNear.value = this.camera.near
    u.uFar.value = this.camera.far
    u.uFocus.value = Math.max(0.5, this.focus)
    u.uScale.value = this.strength * 10
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer)
    this.quad.render(renderer)
  }

  dispose() {
    this.depthTarget.depthTexture.dispose()
    this.depthTarget.dispose()
    this.depthMaterial.dispose()
    this.material.dispose()
    this.quad.dispose()
  }
}
