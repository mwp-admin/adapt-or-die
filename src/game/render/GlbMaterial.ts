// The wet-jelly look for GLB bodies, built from `glb.material` (data/characters/*.json): clearcoat + a view-space glint,
// a fresnel rim, fake translucency and an emissive core that pulses. It is one shader chunk injected into the standard
// material, so Fx flashes (emissive, `userData.rimScale`), CellLook tinting and anything else that wraps
// `onBeforeCompile` (the vertex deform) keep working: wrap the previous hook, never replace it.
import * as THREE from 'three';
import type { GlbDef } from '../../core/content/schema';

type Look = NonNullable<GlbDef['material']>;

/** What a look's shader reads each frame. `userData.glbLook` on the material. */
export interface GlbLookUniforms {
  /** seconds, written by the material's own onBeforeRender, so the core pulses with no caller */
  time: { value: number };
  /** the core's pulse 0..1 when something else drives it (the breathe), used while `driven.value` is 1 */
  pulse: { value: number };
  driven: { value: number };
  /** 1 = as authored; Fx turns it down during a hit flash (shared with the rim: `userData.rimScale`) */
  scale: { value: number };
}

const col = (c: string) => new THREE.Color(c);
const v3 = (c: THREE.Color) => `vec3(${c.r.toFixed(3)}, ${c.g.toFixed(3)}, ${c.b.toFixed(3)})`;
const f = (n: number) => n.toFixed(3);

/** The GLSL for the emissive part of a look. Exported so a test can check what the data turns into. */
export function lookGlsl(look: Look, base: string): string {
  const rim = look.rim;
  const tr = look.translucency;
  const core = look.core;
  const out: string[] = [
    '{ vec3 N = normalize(normal); vec3 V = normalize(vViewPosition);',
    '  float ndv = saturate(dot(N, V)); float edge = 1.0 - ndv; vec3 glow = vec3(0.0);',
  ];
  if (rim) out.push(`  glow += ${v3(col(rim.color ?? base))} * pow(edge, ${f(rim.power)}) * ${f(rim.strength)};`);
  if (tr) out.push(`  glow += ${v3(col(tr.color ?? base))} * ${f(tr.strength)} * (0.85 * pow(edge, ${f(tr.power)}) + 0.15 * ndv);`);
  if (core) {
    out.push(
      '  float beat = mix(0.5 + 0.5 * sin(glbTime * 6.2832 * ' + f(core.hz) + ' + glbPhase), glbPulse, glbDriven);',
      `  glow += ${v3(col(core.color ?? base))} * ${f(core.strength)} * pow(ndv, ${f(core.sharpness)}) * (1.0 - ${f(core.depth)} + ${f(core.depth)} * beat);`,
    );
  }
  if (look.wet > 0) {
    // a glint from a fixed view-space direction (up and left of the camera): reads wet from any angle, lit or not
    out.push(`  glow += vec3(1.0) * pow(saturate(dot(N, normalize(vec3(-0.35, 0.65, 0.68)))), 48.0) * ${f(0.9 * look.wet)};`);
  }
  out.push('  totalEmissiveRadiance += glow * rimScale; }');
  return out.join('\n');
}

/** Applies `look` to `mat` (a clone this actor owns). `base` is the colour every unset colour falls back to. */
export function applyGlbLook(mat: THREE.MeshStandardMaterial, look: Look, base: string): void {
  if (look.wet > 0 && mat instanceof THREE.MeshPhysicalMaterial) {
    mat.clearcoat = look.wet;
    mat.clearcoatRoughness = 0.22 - 0.12 * look.wet;
    mat.roughness = Math.min(mat.roughness, 0.5 - 0.25 * look.wet);
  }
  if (look.sheen > 0 && mat instanceof THREE.MeshPhysicalMaterial) {
    mat.sheen = look.sheen;
    mat.sheenRoughness = 0.5;
    mat.sheenColor = col(base).lerp(new THREE.Color('#ffffff'), 0.5);
  }
  const u: GlbLookUniforms = { time: { value: 0 }, pulse: { value: 0.5 }, driven: { value: 0 }, scale: mat.userData.rimScale ?? { value: 1 } };
  mat.userData.glbLook = u;
  mat.userData.rimScale = u.scale;
  const phase = Math.random() * 6.2832;
  const prev = mat.onBeforeCompile.bind(mat);
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const chunk = lookGlsl(look, base);
  mat.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.glbTime = u.time;
    shader.uniforms.glbPulse = u.pulse;
    shader.uniforms.glbDriven = u.driven;
    shader.uniforms.rimScale = u.scale;
    shader.fragmentShader = `uniform float glbTime;\nuniform float glbPulse;\nuniform float glbDriven;\nuniform float rimScale;\nconst float glbPhase = ${f(phase)};\n` + shader.fragmentShader.replace('uniform float rimScale;\n', '');
    shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${chunk}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|glb ${chunk}`;
  mat.onBeforeRender = () => {
    u.time.value = performance.now() / 1000;
  };
}

/** Hands the breathe to every look under `root`: `value` 0..1 replaces each core's own sine (call with null to give it back). */
export function driveCore(root: THREE.Object3D, value: number | null): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const u = (o.material as THREE.Material).userData?.glbLook as GlbLookUniforms | undefined;
    if (!u) return;
    u.driven.value = value === null ? 0 : 1;
    if (value !== null) u.pulse.value = value;
  });
}
