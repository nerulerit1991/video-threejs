// Fine surface detail for the sculpted head, computed in the shader (no image files):
//   'hair' — strands running along the per-vertex `flow` direction,
//   'skin' — tiny pores, faint mottling and slightly uneven shine.
// Each adds a small bump (normal), color and roughness variation, and fades out
// where it would be finer than a pixel, so it does not shimmer.
const NOISE = /* glsl */ `
float dtHash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float dtNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(dtHash(i), dtHash(i + vec3(1, 0, 0)), f.x), mix(dtHash(i + vec3(0, 1, 0)), dtHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(dtHash(i + vec3(0, 0, 1)), dtHash(i + vec3(1, 0, 1)), f.x), mix(dtHash(i + vec3(0, 1, 1)), dtHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
float dtNoise1(float x) {
  float i = floor(x);
  float f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(fract(sin(i * 12.9898) * 43758.5453), fract(sin((i + 1.0) * 12.9898) * 43758.5453), f);
}
// Bump from a height's screen-space slope (same method as three.js bump maps).
vec3 dtPerturb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float faceDir) {
  vec3 sx = normalize(dFdx(surf_pos));
  vec3 sy = normalize(dFdy(surf_pos));
  vec3 r1 = cross(sy, surf_norm);
  vec3 r2 = cross(surf_norm, sx);
  float det = dot(sx, r1) * faceDir;
  vec3 grad = sign(det) * (dHdxy.x * r1 + dHdxy.y * r2);
  return normalize(abs(det) * surf_norm - grad);
}
`

const HEIGHT = {
  // strands: thin stripes across the flow, wavering a little along it; plus clumps
  hair: /* glsl */ `
float dtHeight(out float fade) {
  float s = vStrand + (dtNoise(vDetailPos * 3.0) - 0.5) * 0.06;
  fade = 1.0 - smoothstep(0.35, 0.9, fwidth(s * 220.0));
  float fine = dtNoise1(s * 220.0);
  // clumps of strands with darker grooves between them
  float c = s * 34.0 + dtNoise(vDetailPos * 5.0) * 0.8;
  float groove = smoothstep(0.0, 0.32, abs(fract(c) - 0.5) * 2.0);
  float mid = dtNoise1(s * 90.0 + 13.0);
  return groove * 0.5 + mix(0.5, fine, fade) * 0.3 + mid * 0.2;
}`,
  // buzz cut: dense short stubble, dark specks with a little scalp showing between
  buzz: /* glsl */ `
float dtHeight(out float fade) {
  vec3 p = vDetailPos * 170.0;
  fade = 1.0 - smoothstep(0.4, 1.0, length(fwidth(p)));
  float hairs = smoothstep(0.45, 0.75, dtNoise(p));
  float fine = dtNoise(p * 2.3);
  float soft = dtNoise(vDetailPos * 9.0);
  return 0.5 + fade * (-0.45 * hairs + 0.3 * (fine - 0.5)) + 0.25 * (soft - 0.5);
}`,
  // skin: small pits (pores) on a faintly uneven surface
  skin: /* glsl */ `
float dtHeight(out float fade) {
  vec3 p = vDetailPos * 95.0;
  fade = 1.0 - smoothstep(0.4, 1.0, length(fwidth(p)));
  float pores = smoothstep(0.62, 0.86, dtNoise(p));
  float fine = dtNoise(p * 2.7);
  float soft = dtNoise(vDetailPos * 11.0);
  return 0.5 + fade * (-0.7 * pores + 0.25 * (fine - 0.5)) + 0.4 * (soft - 0.5);
}`,
}

const SETTINGS = {
  hair: { bump: 0.014, color: 0.6, light: 0.35, rough: 0.4 },
  skin: { bump: 0.006, color: 0.1, light: 0.04, rough: 0.25 },
  buzz: { bump: 0.007, color: 0.45, light: 0.18, rough: 0.3 },
}

export function addDetail(material, kind) {
  const prev = material.onBeforeCompile
  const prevKey = material.customProgramCacheKey?.() || ''
  const cfg = SETTINGS[kind]
  material.onBeforeCompile = (sh, renderer) => {
    prev?.call(material, sh, renderer)
    const hair = kind === 'hair'
    sh.uniforms.dtBump = { value: cfg.bump }
    sh.vertexShader =
      (hair ? 'attribute vec3 flow;\nvarying float vStrand;\n' : '') +
      'varying vec3 vDetailPos;\n' +
      sh.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvDetailPos = position;\n' +
          (hair
            ? // coordinate across the strands: position measured along (normal × flow)
              'vec3 dtAcross = cross(objectNormal, flow);\n' +
              'vStrand = dot(dtAcross, dtAcross) > 1e-6 ? dot(position, normalize(dtAcross)) : position.x;\n'
            : ''),
      )
    sh.fragmentShader =
      'uniform float dtBump;\nvarying vec3 vDetailPos;\n' +
      (hair ? 'varying float vStrand;\n' : '') +
      NOISE +
      HEIGHT[kind] +
      '\n' +
      sh.fragmentShader
        .replace('void main() {', 'void main() {\n  float dtFade;\n  float dtH = dtHeight(dtFade);')
        .replace('#include <color_fragment>', `#include <color_fragment>\n  diffuseColor.rgb *= dtH < 0.5 ? 1.0 - ${cfg.color.toFixed(3)} * (1.0 - 2.0 * dtH) : 1.0 + ${cfg.light.toFixed(3)} * (2.0 * dtH - 1.0);`)
        .replace(
          '#include <roughnessmap_fragment>',
          `#include <roughnessmap_fragment>\n  roughnessFactor = clamp(roughnessFactor + (dtH - 0.5) * ${cfg.rough.toFixed(3)}, 0.04, 1.0);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          '#include <normal_fragment_maps>\n  normal = dtPerturb(-vViewPosition, normal, vec2(dFdx(dtH), dFdy(dtH)) * dtBump * 60.0, faceDirection);',
        )
  }
  material.customProgramCacheKey = () => `${prevKey}|detail-${kind}`
  material.needsUpdate = true
  return material
}
