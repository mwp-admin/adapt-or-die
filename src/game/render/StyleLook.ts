// `?style=b1`: the "clean cel" look (art/STYLE.md) on today's models, with no new assets. A post pass over the lit scene
// (before tone mapping): the shading collapses to a 3-tone ramp, colours are pulled toward the palette, the darkest tone gets a
// light halftone and an ink line follows every silhouette (depth jump) and colour change. Plus a few scene.json overrides
// (brighter, flatter lights and fog, a candy floor). Every number is data/tuning/style.json; without the query nothing changes.
import * as THREE from 'three';
import { FullScreenQuad, Pass } from 'three/examples/jsm/postprocessing/Pass.js';
import type { SceneTuning, StyleLookTuning, StyleTuning } from '../../core/content/schema';

/** The style named by `?style=` that data/tuning/style.json knows (null = the plain look). */
export function styleName(search: string, known: readonly string[]): string | null {
  const n = new URLSearchParams(search).get('style');
  return n !== null && known.includes(n) ? n : null;
}

let source: (() => StyleTuning) | null = null;
let name: string | null = null;

/** Called once at boot with the tuning getter (hot reload keeps working) and the page's query. */
export function initStyle(get: () => StyleTuning, search: string): void {
  source = get;
  name = styleName(search, ['b1']);
}

/** The look in force, read fresh each call (null = the plain look). */
export function activeStyle(): StyleLookTuning | null {
  return name && source ? (source() as unknown as Record<string, StyleLookTuning>)[name] ?? null : null;
}

let memo: { src: SceneTuning; look: StyleLookTuning; out: SceneTuning } | null = null;

/** `cfg` with the style's overrides: lights, fog, floor, walls. Cached per (cfg, look), so calling it every frame allocates nothing. */
export function styledScene(cfg: SceneTuning, look: StyleLookTuning | null): SceneTuning {
  if (!look) return cfg;
  if (memo && memo.src === cfg && memo.look === look) return memo.out;
  const s = look.scene;
  const l = cfg.lights;
  const out: SceneTuning = {
    ...cfg,
    renderer: { ...cfg.renderer, exposure: s.exposure },
    fog: { ...cfg.fog, ...s.fog },
    lights: {
      key: { ...l.key, ...s.key },
      hemi: { ...l.hemi, ...s.hemi },
      rim: { ...l.rim, intensity: s.rim },
      back: { ...l.back, intensity: s.back },
    },
    floor: { ...cfg.floor, cellColor: s.floor.cellColor, edgeColor: s.floor.edgeColor, variation: s.floor.variation, normalStrength: s.floor.normal, seam: s.floor.seam, outsideDim: s.floor.outsideDim, texture: s.floor.texture ? cfg.floor.texture && { ...cfg.floor.texture, tint: s.floor.tint } : undefined },
    wall: { ...cfg.wall, ...s.wall },
    veins: { ...cfg.veins, ...s.veins },
    atmosphere: {
      ...cfg.atmosphere,
      wet: { ...cfg.atmosphere.wet, floorCoat: s.wet.floor, wallCoat: s.wet.wall },
      moods: Object.fromEntries(Object.entries(cfg.atmosphere.moods).map(([k, m]) => [k, { ...m, keyScale: Math.max(m.keyScale, s.moodMin), hemiScale: Math.max(m.hemiScale, s.moodMin) }])),
      ...(s.calm ? { drift: { ...cfg.atmosphere.drift, count: 0 }, bubbles: { ...cfg.atmosphere.bubbles, count: 0 } } : {}),
    },
    ...(s.calm ? { life: { ...cfg.life, cells: 0, specks: 0 }, motes: { ...cfg.motes, dust: 0, bokeh: 0 } } : {}),
  };
  memo = { src: cfg, look, out };
  return out;
}

/** The alpha a skipped model writes into the lit scene's colour buffer (everything else writes 1): how the pass tells its pixels. */
const SKIP_ALPHA = 0.5;
const skipped = new WeakSet<THREE.Material>();

/**
 * A model that carries its own ink (a baked outline in its texture) opts out of the pass's colour-change lines (its silhouette keeps
 * the pass's line, like the rest of the cast), so the lines inside the texture do not double up. `key` is the GLB's file name without `.glb`; it opts out when data/tuning/style.json
 * lists it under `outline.skip`. Returns whether it did. Call it once the model's materials are final (it patches their shader);
 * with no style on, nothing happens.
 */
export function skipInk(root: THREE.Object3D, key: string): boolean {
  const look = activeStyle();
  if (!look || !look.outline.skip.includes(key)) return false;
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
      if (skipped.has(m)) continue;
      skipped.add(m);
      const before = m.onBeforeCompile;
      m.onBeforeCompile = (shader, renderer) => {
        before.call(m, shader, renderer);
        shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.a = ${SKIP_ALPHA.toFixed(1)};`);
      };
      m.customProgramCacheKey = () => 'inkskip';
      m.needsUpdate = true;
    }
  });
  return true;
}

const MAX_PAL = 12;

const StyleShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    res: { value: new THREE.Vector2(1, 1) },
    pixelRatio: { value: 1 },
    camNear: { value: 0.5 },
    camFar: { value: 200 },
    thr: { value: new THREE.Vector3(1e9, 1e9, 1e9) },
    lvl: { value: new THREE.Vector4(1, 1, 1, 1) },
    soften: { value: 0.02 },
    keep: { value: 0 },
    black: { value: 0 },
    shade: { value: new THREE.Color(1, 1, 1) },
    pal: { value: Array.from({ length: MAX_PAL }, () => new THREE.Vector3()) },
    palCount: { value: 0 },
    pull: { value: 0 },
    sat: { value: 1 },
    inkPx: { value: 1.5 },
    inkColor: { value: new THREE.Color() },
    inkDepth: { value: 0.05 },
    inkHue: { value: 0.5 },
    inkStrength: { value: 1 },
    htSize: { value: 4 },
    htCos: { value: 1 },
    htSin: { value: 0 },
    htStrength: { value: 0.3 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `#include <packing>
    uniform sampler2D tDiffuse; uniform sampler2D tDepth; uniform vec2 res; uniform float pixelRatio; uniform float camNear; uniform float camFar;
    uniform vec3 thr; uniform vec4 lvl; uniform float soften; uniform float keep; uniform vec3 shade; uniform float black;
    uniform vec3 pal[${MAX_PAL}]; uniform int palCount; uniform float pull; uniform float sat;
    uniform float inkPx; uniform vec3 inkColor; uniform float inkDepth; uniform float inkHue; uniform float inkStrength;
    uniform float htSize; uniform float htCos; uniform float htSin; uniform float htStrength;
    varying vec2 vUv;
    const vec3 W = vec3(0.2126, 0.7152, 0.0722);
    float depthAt(vec2 uv){ return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, camNear, camFar); }
    vec3 hueOf(vec3 c){ return c / max(max(c.r, max(c.g, c.b)), 0.04); }
    float skipped(vec4 s){ return step(0.3, s.a) * step(s.a, 0.7); }
    void main(){
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float lum = dot(c, W);
      // palette: the hue (colour at full brightness) leans toward the nearest palette colour
      vec3 h = hueOf(c);
      vec3 best = h; float bd = 1e9;
      for (int i = 0; i < ${MAX_PAL}; i++) {
        if (i >= palCount) break;
        float d = distance(h, pal[i]);
        if (d < bd) { bd = d; best = pal[i]; }
      }
      h = mix(h, best, pull);
      float hg = dot(h, W);
      h = mix(vec3(hg), h, sat);
      // ramp: the lit brightness only picks the band, the band sets the brightness
      float s0 = smoothstep(thr.x - soften, thr.x + soften, lum);
      float s1 = smoothstep(thr.y - soften, thr.y + soften, lum);
      float s2 = smoothstep(thr.z - soften, thr.z + soften, lum);
      float level = mix(mix(mix(lvl.x, lvl.y, s0), lvl.z, s1), lvl.w, s2);
      level = mix(level, min(lum, lvl.w), keep); // the lit brightness shows through the band, up to the top tone (no clamp to white)
      level *= smoothstep(0.0, max(black, 1e-4), lum);
      vec3 rgb = h * level * mix(shade, vec3(1.0), s1); // the lower bands lean cool
      // halftone in the darkest band
      float shadow = 1.0 - s0;
      vec2 p = gl_FragCoord.xy / (htSize * pixelRatio);
      p = vec2(htCos * p.x - htSin * p.y, htSin * p.x + htCos * p.y);
      float dd = length(fract(p) - 0.5);
      float dot_ = 1.0 - smoothstep(0.24, 0.36, dd);
      rgb *= 1.0 - htStrength * shadow * dot_;
      // ink: a silhouette (this pixel is behind a nearer neighbour) or a change of hue
      vec2 px = vec2(inkPx) / res;
      float z0 = depthAt(vUv);
      float edge = 0.0;
      vec2 offs[4]; offs[0] = vec2(px.x, 0.0); offs[1] = vec2(-px.x, 0.0); offs[2] = vec2(0.0, px.y); offs[3] = vec2(0.0, -px.y);
      vec3 h0 = hueOf(c);
      float mine = skipped(src); // a model with its own ink (skipInk) keeps its silhouette line but gets none from its colour changes
      for (int i = 0; i < 4; i++) {
        vec2 uv = vUv + offs[i];
        vec4 ns = texture2D(tDiffuse, uv);
        float keep = 1.0 - max(mine, skipped(ns));
        vec3 n = ns.rgb;
        float both = step(0.04, min(dot(c, W), dot(n, W)));
        edge = max(edge, step(inkDepth, (z0 - depthAt(uv)) / z0)); // the silhouette stays (it matches the rest of the cast)
        edge = max(edge, keep * both * step(inkHue, distance(h0, hueOf(n)))); // the lines inside the model's texture are its own
      }
      rgb = mix(rgb, inkColor, edge * inkStrength);
      gl_FragColor = vec4(rgb, mine > 0.5 ? 1.0 : src.a);
    }`,
};

/** Hue of a palette colour at full brightness (its largest channel = 1), the space the pass matches in. */
export function paletteHue(hex: string): THREE.Vector3 {
  const c = new THREE.Color(hex);
  const m = Math.max(c.r, c.g, c.b, 1e-3);
  return new THREE.Vector3(c.r / m, c.g / m, c.b / m);
}

/** Writes `look` into the shader's uniforms. Exported so a test can check what the data turns into. */
export function applyLook(u: typeof StyleShader.uniforms, look: StyleLookTuning): void {
  const r = look.ramp;
  const t = [...r.thresholds];
  while (t.length < 3) t.push(1e9);
  u.thr.value.set(t[0]!, t[1]!, t[2]!);
  const l = [...r.levels];
  while (l.length < 4) l.push(l[l.length - 1]!);
  u.lvl.value.set(l[0]!, l[1]!, l[2]!, l[3]!);
  u.soften.value = r.soften;
  u.keep.value = r.keep;
  u.black.value = r.black;
  u.shade.value.set(r.shade);
  look.palette.colors.forEach((hex, i) => u.pal.value[i]!.copy(paletteHue(hex)));
  u.palCount.value = look.palette.colors.length;
  u.pull.value = look.palette.pull;
  u.sat.value = look.palette.saturation;
  const o = look.outline;
  u.inkPx.value = o.px;
  u.inkColor.value.set(o.color);
  u.inkDepth.value = o.depth;
  u.inkHue.value = o.hue;
  u.inkStrength.value = o.strength;
  const a = (look.halftone.angleDeg * Math.PI) / 180;
  u.htSize.value = look.halftone.size;
  u.htCos.value = Math.cos(a);
  u.htSin.value = Math.sin(a);
  u.htStrength.value = look.halftone.strength;
}

/** The composer pass: put it straight after the RenderPass (it reads that pass's colour and depth). */
export class StylePass extends Pass {
  private quad: FullScreenQuad;
  private mat: THREE.ShaderMaterial;

  constructor(private camera: THREE.PerspectiveCamera, private look: () => StyleLookTuning | null, private pixelRatio: () => number) {
    super();
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.clone(StyleShader.uniforms),
      vertexShader: StyleShader.vertexShader,
      fragmentShader: StyleShader.fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  override setSize(w: number, h: number): void {
    (this.mat.uniforms.res!.value as THREE.Vector2).set(w, h);
  }

  override render(renderer: THREE.WebGLRenderer, writeBuffer: THREE.WebGLRenderTarget, readBuffer: THREE.WebGLRenderTarget): void {
    const look = this.look();
    const u = this.mat.uniforms as typeof StyleShader.uniforms;
    if (look) applyLook(u, look);
    u.tDiffuse.value = readBuffer.texture;
    u.tDepth.value = readBuffer.depthTexture;
    u.camNear.value = this.camera.near;
    u.camFar.value = this.camera.far;
    u.pixelRatio.value = this.pixelRatio();
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.mat.dispose();
    this.quad.dispose();
  }
}
