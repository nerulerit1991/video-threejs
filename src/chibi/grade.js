// Per-shot colour grading, the last pass after tone mapping (display colours).
//   teal orange: cool teal shadows, warm skin-tone highlights, a touch more contrast
//   cool:        icy blue-cyan cast, slightly muted colour, crisp contrast
//   sepia:       warm brown monochrome with lifted blacks, like an old print
//   black & white: luminance only, a little extra contrast
// Each grade has a weight 0..1 so shots can crossfade between grades, and any
// grade adds a soft vignette.
import * as THREE from 'three'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'

const GradeShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTeal: { value: 0 },
    uCool: { value: 0 },
    uSepia: { value: 0 },
    uBW: { value: 0 },
    uAspect: { value: 16 / 9 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTeal, uCool, uSepia, uBW, uAspect;
    varying vec2 vUv;

    float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
    vec3 contrast(vec3 c, float k) { return clamp((c - 0.5) * k + 0.5, 0.0, 1.0); }
    vec3 saturate3(vec3 c, float k) { return mix(vec3(luma(c)), c, k); }

    vec3 tealOrange(vec3 c) {
      float l = luma(c);
      // shadows lean teal, highlights (skin, lamps) lean orange
      vec3 tone = mix(vec3(0.78, 1.0, 1.1), vec3(1.12, 0.98, 0.8), smoothstep(0.15, 0.7, l));
      vec3 g = c * tone;
      g = contrast(g, 1.12);
      return saturate3(g, 1.12);
    }
    vec3 cool(vec3 c) {
      float l = luma(c);
      // blue-cyan across the range, a little stronger in the shadows; warm tones muted
      vec3 tone = mix(vec3(0.8, 0.95, 1.18), vec3(0.92, 1.0, 1.08), smoothstep(0.1, 0.8, l));
      vec3 g = saturate3(c, 0.85) * tone;
      g += vec3(0.0, 0.01, 0.03) * (1.0 - l); // lift blacks toward blue
      return contrast(g, 1.06);
    }
    vec3 sepia(vec3 c) {
      vec3 s = vec3(
        dot(c, vec3(0.393, 0.769, 0.189)),
        dot(c, vec3(0.349, 0.686, 0.168)),
        dot(c, vec3(0.272, 0.534, 0.131)));
      s = min(s, vec3(1.0));
      return mix(vec3(0.06, 0.04, 0.02), s, 0.94); // faded, lifted blacks
    }
    vec3 blackWhite(vec3 c) {
      return contrast(vec3(luma(c)), 1.15);
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      c = mix(c, tealOrange(c), uTeal);
      c = mix(c, cool(c), uCool);
      c = mix(c, sepia(c), uSepia);
      c = mix(c, blackWhite(c), uBW);
      // soft vignette, stronger for the old-film looks
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      float v = smoothstep(0.55, 1.15, length(d));
      float amount = max(max(uTeal, uCool) * 0.3, max(uSepia, uBW) * 0.45);
      c *= 1.0 - v * amount;
      gl_FragColor = vec4(c, src.a);
    }`,
}

export class GradePass extends ShaderPass {
  constructor() {
    super(GradeShader)
  }

  // weights: { 'teal orange': 0..1, cool: 0..1, sepia: 0..1, 'black & white': 0..1 }
  setWeights(w = {}) {
    const u = this.uniforms
    u.uTeal.value = w['teal orange'] || 0
    u.uCool.value = w.cool || 0
    u.uSepia.value = w.sepia || 0
    u.uBW.value = w['black & white'] || 0
    this.enabled = u.uTeal.value + u.uCool.value + u.uSepia.value + u.uBW.value > 0.001
  }

  setSize(width, height) {
    this.uniforms.uAspect.value = width / height
  }
}
