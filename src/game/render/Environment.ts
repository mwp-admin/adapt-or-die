// The look of the world: renderer, lights, shadows, post-processing, tissue floor, fleshy walls and
// the slow life drifting outside the arena. Every number is data/tuning/scene.json, read each frame,
// so the F1 panel changes it live. `?lowfx` turns the post-processing, shadows and drifting life off.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { SceneTuning } from '../../core/content/schema';
import { StylePass, activeStyle, styledScene } from './StyleLook';
import { drawVeins, veinSegments } from './veins';
import { Bubbles, DriftCells, LightPool, blendLook, makeLook, wetHeight } from './atmosphere';
import { FloaterSkin, type FloaterKind } from './floaters';
import { lumpyBox, normalsFromHeight, redCellProfile, rng, tissueField, tissueHeight } from './tissue';

/** An axis-aligned floor rectangle in world metres. */
export interface FloorRect {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
}
/** The walkable floor: every rectangle (chambers + corridors), and the chambers among them (the ones that get capillaries). */
export interface FloorLayout {
  y: number;
  rects: readonly FloorRect[];
  chambers: readonly FloorRect[];
  /** the tissue colour at a point, a multiplier on the floor (white = the plain tissue); absent = plain everywhere */
  tintAt?: (x: number, z: number, out: THREE.Color) => void;
  /** colour of the capillary sheet of each chamber, in `chambers` order (white = as drawn) */
  veinTints?: readonly string[];
  /** a floor that is not a set of rectangles (the town's island): the ground is this polygon (x, z), the plane ends at its edge instead of fading into the dark, and the capillary sheets are cut to it. `rects` are then its bounding box */
  outline?: readonly { x: number; z: number }[];
}

/** How one wall or pillar leans from the scene's wall colour: toward `color` by `mix`, its vein light coloured `glow`. */
export interface WallLook {
  color: THREE.Color;
  mix: number;
  glow: THREE.Color;
}
interface Box {
  pos: readonly [number, number, number];
  size: readonly [number, number, number];
  kind: string;
  /** unit XZ direction from a wall toward the floor it encloses (default: toward the origin) */
  inward?: readonly [number, number];
}

/** The painted floor tile's `repeat` is tiles across this many metres (the width of the first arena it was tuned on). */
const FLOOR_REF_WIDTH = 32;
/** The floor plane reaches this far past the outermost rectangle (the fog hides the rest). */
const FLOOR_MARGIN = 70;

/** Display-space finish: tinted shadows/highlights, contrast, saturation, and a vignette that fades to a colour. */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    strength: { value: 0.4 },
    softness: { value: 0.5 },
    vignetteColor: { value: new THREE.Color() },
    saturation: { value: 1 },
    contrast: { value: 1 },
    shadows: { value: new THREE.Color() },
    highlights: { value: new THREE.Color() },
    tint: { value: 0 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float strength; uniform float softness; uniform vec3 vignetteColor;
    uniform float saturation; uniform float contrast; uniform vec3 shadows; uniform vec3 highlights; uniform float tint;
    varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      vec3 rgb = c.rgb;
      float l = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      // split-tone: shadows lean one way, highlights the other
      rgb = mix(rgb, rgb * mix(vec3(1.0), shadows * 2.0, 1.0 - smoothstep(0.0, 0.5, l)), tint);
      rgb = mix(rgb, rgb * mix(vec3(1.0), highlights * 1.6, smoothstep(0.45, 1.0, l)), tint);
      rgb = (rgb - 0.5) * contrast + 0.5;
      float g = dot(rgb, vec3(0.2126, 0.7152, 0.0722));
      rgb = mix(vec3(g), rgb, saturation);
      float d = distance(vUv, vec2(0.5)) * 1.4142;
      float v = smoothstep(1.0 - softness, 1.0, d);
      rgb = mix(rgb, vignetteColor, v * strength);
      gl_FragColor = vec4(max(rgb, 0.0), c.a);
    }`,
};

/** A CPU rasteriser (SwiftShader, llvmpipe, ...): post-processing and shadows would make it crawl. */
export function isSoftwareRenderer(name: string): boolean {
  return /swiftshader|llvmpipe|software|softpipe|microsoft basic render/i.test(name);
}

/** The GPU's name as the driver reports it ('' when the browser hides it). */
export function gpuName(renderer: THREE.WebGLRenderer): string {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  return info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
}

/** `?lowfx` forces the cheap look, `?fx` forces the full one, otherwise software rendering gets the cheap one. */
export function wantsLowFx(search: string, renderer: THREE.WebGLRenderer): boolean {
  const q = new URLSearchParams(search);
  if (q.has('lowfx')) return true;
  if (q.has('fx')) return false;
  return isSoftwareRenderer(gpuName(renderer));
}

export interface EnvironmentOptions {
  scene: THREE.Scene;
  renderer: THREE.WebGLRenderer;
  camera: THREE.Camera;
  floor: FloorLayout;
  cfg: () => SceneTuning;
  lowfx: boolean;
  /** how much wider the pool of light is here (the town is spread out: 1 = the arena) */
  poolScale?: number;
  /** what drifts through the air (the region's floaters); the town has none to say, so it keeps the red cells */
  floaters?: () => FloaterKind;
}

export class Environment {
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.Camera;
  private cfg: () => SceneTuning;
  private lowfx: boolean;
  private floorBox: FloorLayout;

  private key = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private rim = new THREE.DirectionalLight();
  private back = new THREE.DirectionalLight();
  private keyOffset = new THREE.Vector3();

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;

  private floorMesh: THREE.Mesh | null = null;
  private floorKey = '';
  private floorTextures: THREE.Texture[] = [];
  /** painted floor textures by url, kept so a data edit doesn't reload them */
  private floorPhotos = new Map<string, THREE.Texture>();
  private wallMaterials: THREE.MeshStandardMaterial[] = [];
  private wallLooks = new Map<THREE.Material, WallLook>();
  private rims: THREE.Mesh[] = [];
  /** everything buildBox added to the scene besides the wall itself: glow strips, shadow strips and their geometry/materials */
  private boxExtras: { mesh: THREE.Mesh; dispose: { dispose(): void }[] }[] = [];
  private disposables: { dispose(): void }[] = [];

  private life: Life | null = null;
  private motes: Motes | null = null;
  private drift: DriftCells | null = null;
  private bubbles: Bubbles | null = null;
  private pool = new LightPool();
  private poolScale: number;
  private floaters: () => FloaterKind;
  private look = makeLook();
  private warm = new THREE.Color();
  /** the mood (a key of scene.json `atmosphere.moods`) last asked for, where it is heading (1 in, 0 out) and how far in it is (0..1) */
  private mood: string | null = null;
  private moodGoal = 0;
  private moodK = 0;
  /** the colour the fog and background lean toward in the place the player is in, how far (0..1), and how far it has got */
  private lean = new THREE.Color();
  private leanGoal = 0;
  private leanK = 0;
  private wetNormal: THREE.DataTexture | null = null;

  private contactTex: THREE.CanvasTexture;
  private contactMat: THREE.MeshBasicMaterial;
  private aoStrips: THREE.MeshBasicMaterial[] = [];
  private veinKey = '';
  private veinFloors: THREE.Mesh[] = [];
  private veinFloorTex: THREE.CanvasTexture | null = null;
  private veinWallTex: THREE.CanvasTexture | null = null;
  /** wall materials that carry the vein glow */
  private glowWalls: THREE.MeshStandardMaterial[] = [];

  constructor(o: EnvironmentOptions) {
    this.scene = o.scene;
    this.renderer = o.renderer;
    this.camera = o.camera;
    this.cfg = () => styledScene(o.cfg(), activeStyle()); // ?style=NAME leans the numbers (StyleLook); with none, o.cfg() itself
    this.lowfx = o.lowfx;
    this.poolScale = o.poolScale ?? 1;
    this.floaters = o.floaters ?? (() => 'cells');
    this.floorBox = o.floor;
    const c = this.cfg();

    const r = this.renderer;
    r.toneMapping = activeStyle() ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping; // the flat style keeps its colours as authored
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMappingExposure = c.renderer.exposure;
    r.shadowMap.enabled = !this.lowfx;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color(c.fog.color);
    this.scene.fog = new THREE.Fog(c.fog.color, c.fog.near, c.fog.far);
    this.scene.add(this.hemi, this.key, this.key.target, this.rim, this.rim.target, this.back, this.back.target);
    this.contactTex = softDiscTexture();
    this.contactMat = new THREE.MeshBasicMaterial({ map: this.contactTex, color: 0x000000, transparent: true, depthWrite: false, fog: false });
    this.key.castShadow = !this.lowfx;
    const sm = this.key.shadow;
    sm.mapSize.set(c.renderer.shadowMap, c.renderer.shadowMap);
    sm.camera.left = sm.camera.bottom = -16;
    sm.camera.right = sm.camera.top = 16;
    sm.camera.near = 1;
    sm.camera.far = 60;

    this.buildFloor();
    if (!this.lowfx) this.life = new Life(this.scene, c.life, this.floaters);
    if (!this.lowfx) this.motes = new Motes(this.scene, c.motes);
    if (!this.lowfx) this.drift = new DriftCells(this.scene, c.atmosphere.drift, this.floaters);
    if (!this.lowfx) this.bubbles = new Bubbles(this.scene, c.atmosphere.bubbles);
    this.buildVeins();
    this.buildComposer();
    this.update(0, new THREE.Vector3());
  }

  get postEnabled(): boolean {
    return this.composer !== null;
  }

  /** A mesh for a room box: walls are lumpy flesh, steps and pillars a calmer version of it. */
  buildBox(b: Box, index: number, look?: WallLook): THREE.Mesh {
    const c = this.cfg().wall;
    const lump = b.kind === 'wall' ? c.lumpiness : c.lumpiness * 0.5;
    const wet = this.cfg().atmosphere.wet;
    const params = { color: c.color, emissive: c.emissive, emissiveIntensity: c.emissiveIntensity, roughness: c.roughness, map: this.floorTextures[0] ?? null };
    // the full look gives the flesh a wet coat; the cheap one stays a plain standard material
    const mat = this.lowfx ? new THREE.MeshStandardMaterial(params) : new THREE.MeshPhysicalMaterial({ ...params, clearcoat: wet.wallCoat, clearcoatRoughness: wet.wallCoatRoughness });
    this.pool.shade(mat);
    if (mat.map) {
      mat.map = mat.map.clone();
      mat.map.repeat.set(Math.max(1, b.size[0] / 14), Math.max(1, b.size[1] / 14));
      mat.map.needsUpdate = true;
    }
    this.wallMaterials.push(mat);
    if (look) this.wallLooks.set(mat, look);
    if (b.kind === 'wall') {
      this.glowWalls.push(mat);
      this.applyWallVeins(mat);
    }
    const geo = lumpyBox(b.size, lump, c.lumpFrequency, 11 + index, this.lowfx ? 1.5 : 3);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...b.pos);
    m.castShadow = m.receiveShadow = !this.lowfx;
    if (b.kind === 'wall') {
      this.addRim(b);
      this.addAo(b);
    }
    return m;
  }

  /** A new level: forget every wall built for the last one (the caller removes the meshes it got from buildBox). */
  disposeBoxes(): void {
    for (const e of this.boxExtras) {
      this.scene.remove(e.mesh);
      for (const d of e.dispose) d.dispose();
    }
    this.boxExtras = [];
    this.rims = [];
    this.aoStrips = [];
    for (const m of this.wallMaterials) {
      m.map?.dispose();
      m.dispose();
    }
    this.wallMaterials = [];
    this.wallLooks.clear();
    this.glowWalls = [];
  }

  /** Leans the fog and background toward `color` by `mix` in the place the player is in (null = no lean). It settles in over `atmosphere.fade` seconds; `now` skips that. */
  setLean(color: string | null, mix = 0, now = false): void {
    if (color) this.lean.set(color);
    this.leanGoal = color ? mix : 0;
    if (now) this.leanK = this.leanGoal;
  }

  /** Lays the floor and its capillaries out for a new level. The tissue textures stay; only the plane and the vein sheets move. */
  setFloor(layout: FloorLayout): void {
    this.floorBox = layout;
    this.layFloor();
    this.placeVeins();
  }

  /** The material of a prop standing in the world takes the pool of light too (actors never do, so they stay bright against it). */
  shade(root: THREE.Object3D): void {
    root.traverse((o) => {
      const mat = (o as THREE.Mesh).material as THREE.Material | undefined;
      if (mat && !Array.isArray(mat)) this.pool.shade(mat);
    });
  }

  /** Leans the place into a mood from scene.json `atmosphere.moods` (null, or a name with none, is the plain look). It settles in over `atmosphere.fade` seconds; `now` skips that. */
  setMood(name: string | null, now = false): void {
    if (name && this.cfg().atmosphere.moods[name]) {
      this.mood = name;
      this.moodGoal = 1;
    } else this.moodGoal = 0;
    if (now) this.moodK = this.moodGoal;
  }

  /** Lets everything under `root` cast shadows, or stops it with `on` false (call again when parts are added). */
  markShadows(root: THREE.Object3D, on = true): void {
    if (this.lowfx) return;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = on;
    });
  }

  /** Follows the player, applies the live numbers, drifts the life. */
  update(dt: number, focus: THREE.Vector3): void {
    const c = this.cfg();
    this.renderer.toneMappingExposure = c.renderer.exposure;

    const a = c.atmosphere;
    const step = dt / a.fade;
    this.moodK = this.moodGoal > this.moodK ? Math.min(this.moodGoal, this.moodK + step) : Math.max(this.moodGoal, this.moodK - step);
    const look = blendLook(this.look, c, this.mood ? a.moods[this.mood] : undefined, this.moodK);
    this.leanK = this.leanGoal > this.leanK ? Math.min(this.leanGoal, this.leanK + step) : Math.max(this.leanGoal, this.leanK - step);
    if (this.leanK > 0) look.fogColor.lerp(this.lean, this.leanK);

    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(look.fogColor);
    fog.near = look.fogNear;
    fog.far = look.fogFar;
    (this.scene.background as THREE.Color).copy(look.fogColor);

    this.hemi.color.set(c.lights.hemi.sky);
    this.hemi.groundColor.set(c.lights.hemi.ground);
    this.hemi.intensity = c.lights.hemi.intensity * look.hemiScale;
    this.pool.set(focus, look.poolRadius * this.poolScale, a.pool.softness * this.poolScale, look.edgeDark, this.warm.set(a.pool.warm), a.pool.warmGain);

    this.keyOffset.set(...c.lights.key.position);
    this.key.color.set(c.lights.key.color);
    this.key.intensity = c.lights.key.intensity * look.keyScale;
    this.key.shadow.radius = c.lights.key.shadowRadius;
    this.key.shadow.bias = c.lights.key.shadowBias;
    this.key.position.copy(focus).add(this.keyOffset);
    this.key.target.position.copy(focus);

    this.rim.color.copy(look.rimColor);
    this.rim.intensity = c.lights.rim.intensity * look.rimScale;
    this.rim.position.copy(focus).add(new THREE.Vector3(...c.lights.rim.position));
    this.rim.target.position.copy(focus);

    this.back.color.set(c.lights.back.color);
    this.back.intensity = c.lights.back.intensity;
    this.back.position.copy(focus).add(new THREE.Vector3(...c.lights.back.position));
    this.back.target.position.copy(focus);

    this.contactMat.opacity = c.contact.opacity;
    for (const m of this.aoStrips) m.opacity = c.contact.wallAo;

    for (const m of this.wallMaterials) {
      m.color.set(c.wall.color);
      const wl = this.wallLooks.get(m);
      if (wl) m.color.lerp(wl.color, wl.mix);
      if (!this.glowWalls.includes(m) || c.veins.wallGlow === 0) {
        m.emissive.set(c.wall.emissive);
        m.emissiveIntensity = c.wall.emissiveIntensity;
      }
      m.roughness = c.wall.roughness;
      if (m instanceof THREE.MeshPhysicalMaterial) {
        m.clearcoat = a.wet.wallCoat;
        m.clearcoatRoughness = a.wet.wallCoatRoughness;
      }
    }
    for (const r of this.rims) {
      const rm = r.material as THREE.MeshBasicMaterial;
      rm.color.copy(look.wallRimColor);
      rm.opacity = look.wallRimOpacity;
    }

    if (this.bloom) {
      this.bloom.strength = c.post.bloom.strength;
      this.bloom.radius = c.post.bloom.radius;
      this.bloom.threshold = c.post.bloom.threshold;
    }
    if (this.grade) {
      const u = this.grade.uniforms;
      u.strength!.value = look.vignette;
      u.softness!.value = c.post.vignette.softness;
      (u.vignetteColor!.value as THREE.Color).set(c.post.vignette.color);
      u.saturation!.value = c.post.grade.saturation;
      u.contrast!.value = c.post.grade.contrast;
      (u.shadows!.value as THREE.Color).set(c.post.grade.shadows);
      (u.highlights!.value as THREE.Color).set(c.post.grade.highlights);
      u.tint!.value = c.post.grade.tint;
    }

    // a data edit to the floor re-bakes the tissue
    if (JSON.stringify(c.floor) !== this.floorKey) this.buildFloor();
    this.life?.update(dt, c.life, focus, this.camera.position, a.floaters);
    this.motes?.update(dt, c.motes, focus);
    this.updateVeins(dt, c.veins, look.glowScale);
    this.drift?.update(dt, a.drift, focus, this.camera.position, a.floaters);
    this.bubbles?.update(dt, a.bubbles, focus);
    this.applyWet(a.wet);
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }

  resize(w: number, h: number): void {
    this.composer?.setSize(w, h);
    this.bloom?.resolution.set(w / 2, h / 2);
  }

  private buildComposer(): void {
    if (this.lowfx) return;
    const size = this.renderer.getSize(new THREE.Vector2());
    const styled = activeStyle() !== null && this.camera instanceof THREE.PerspectiveCamera;
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4, ...(styled ? { depthTexture: new THREE.DepthTexture(size.x, size.y) } : {}) });
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (styled) {
      // the flat style: toon ramp + ink, no bloom, no grade (StyleLook.ts)
      composer.addPass(new StylePass(this.camera as THREE.PerspectiveCamera, activeStyle, () => this.renderer.getPixelRatio()));
      composer.addPass(new OutputPass());
      this.composer = composer;
      return;
    }
    const b = this.cfg().post.bloom;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), b.strength, b.radius, b.threshold);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.grade = new ShaderPass(GradeShader);
    composer.addPass(this.grade);
    this.composer = composer;
  }

  /** A soft dark pool for an actor `radius` metres wide: lay it flat, then move and scale it with the actor. */
  contactShadow(radius: number): THREE.Mesh {
    const d = radius * 2 * this.cfg().contact.size;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(d, d).rotateX(-Math.PI / 2), this.contactMat);
    m.renderOrder = 1;
    return m;
  }

  /** Dark strip on the floor along the foot of a wall (the glow strip sits on top of it). */
  private addAo(b: Box): void {
    const alongX = b.size[0] >= b.size[2];
    const len = alongX ? b.size[0] : b.size[2];
    const inward = inwardOf(b, alongX);
    const width = 3.2;
    const mat = new THREE.MeshBasicMaterial({ map: this.gradient(), color: 0x000000, transparent: true, opacity: this.cfg().contact.wallAo, depthWrite: false, fog: false });
    this.aoStrips.push(mat);
    const wx = alongX ? 0 : -inward;
    const wz = alongX ? -inward : 0;
    const geo = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    this.boxExtras.push({ mesh: m, dispose: [geo, mat] });
    m.rotation.y = Math.atan2(-wx, -wz);
    const offset = (alongX ? b.size[2] : b.size[0]) / 2 + width / 2 - 0.3;
    m.position.set(b.pos[0] + (alongX ? 0 : inward * offset), this.floorBox.y + 0.02, b.pos[2] + (alongX ? inward * offset : 0));
    this.scene.add(m);
  }

  private gradientTex: THREE.CanvasTexture | null = null;
  private gradient(): THREE.CanvasTexture {
    if (!this.gradientTex) {
      this.gradientTex = gradientTexture();
      this.disposables.push(this.gradientTex);
    }
    return this.gradientTex;
  }

  /** Capillaries: a dark overlay on the floor and a glowing map on the walls. Re-painted when the data changes. */
  private buildVeins(): void {
    const v = this.cfg().veins;
    this.veinKey = JSON.stringify(v);
    const size = this.lowfx ? 512 : 1024;
    const paint = (seed: number, trunks: number, color: string, core: string, background: string): THREE.CanvasTexture => {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = size;
      drawVeins(canvas, veinSegments({ seed, trunks, depth: v.depth, width: v.width, reach: 0.5 }), { color, core, background });
      const t = new THREE.CanvasTexture(canvas);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
      return t;
    };
    const floorTex = paint(v.seed, v.trunks, v.floorColor, v.floorCore, 'transparent');
    // the wall faces are long and low: one square vein map is stretched over each face, with more vessels so it stays busy
    const wallTex = paint(v.seed + 1, Math.round(v.trunks * 1.4), v.wallColor, v.wallCore, v.wallBase ?? '#4a0f20');
    this.veinFloorTex?.dispose();
    this.veinFloorTex = floorTex;
    this.placeVeins();
    this.veinWallTex?.dispose();
    this.veinWallTex = wallTex;
    for (const w of this.glowWalls) this.applyWallVeins(w);
  }

  /** One capillary sheet per chamber (corridors stay plain): the same map stretched over each, turned half round on every other one. */
  private placeVeins(): void {
    const v = this.cfg().veins;
    for (const m of this.veinFloors) {
      this.scene.remove(m);
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
    }
    this.veinFloors = [];
    if (!this.veinFloorTex) return;
    const outline = this.floorBox.outline;
    this.floorBox.chambers.forEach((r, i) => {
      const mat = new THREE.MeshBasicMaterial({ map: this.veinFloorTex, transparent: true, opacity: v.floorOpacity, depthWrite: false, fog: false });
      const tint = this.floorBox.veinTints?.[i];
      if (tint) mat.color.set(tint);
      const geo = outline ? outlineGeometry(outline, r.x0, r.z0, r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2) : new THREE.PlaneGeometry(r.x1 - r.x0, r.z1 - r.z0).rotateX(-Math.PI / 2);
      const m = new THREE.Mesh(geo, mat);
      m.position.set((r.x0 + r.x1) / 2, this.floorBox.y + 0.012, (r.z0 + r.z1) / 2);
      m.rotation.y = (i % 2) * Math.PI;
      m.renderOrder = 0;
      this.veinFloors.push(m);
      this.scene.add(m);
    });
  }

  private applyWallVeins(mat: THREE.MeshStandardMaterial): void {
    const v = this.cfg().veins;
    mat.emissiveMap = this.veinWallTex;
    mat.emissive.set('#ffffff');
    const wl = this.wallLooks.get(mat);
    if (wl) mat.emissive.copy(wl.glow);
    mat.emissiveIntensity = v.wallGlow;
    mat.needsUpdate = true;
  }

  private veinT = 0;
  private updateVeins(dt: number, v: SceneTuning['veins'], glow = 1): void {
    if (JSON.stringify(v) !== this.veinKey) this.buildVeins();
    this.veinT += dt;
    // a slow heartbeat: the glow swells, never goes out
    const beat = 1 - v.pulseDepth * (0.5 - 0.5 * Math.sin(this.veinT * v.pulseHz * Math.PI * 2));
    if (v.wallGlow > 0) for (const w of this.glowWalls) w.emissiveIntensity = v.wallGlow * beat * glow;
  }

  /** The floor is one big plane (the arena and the dim tissue around it) with the tissue tile repeated on it. */
  private buildFloor(): void {
    const c = this.cfg().floor;
    this.floorKey = JSON.stringify(c);
    const res = this.lowfx ? Math.min(c.resolution, 256) : c.resolution;
    const field = tissueField(res, c.cells, c.seed);
    const rand = rng(c.seed + 99);
    const cellColors = new Float32Array(c.cells * c.cells);
    for (let i = 0; i < cellColors.length; i++) cellColors[i] = rand();
    const height = tissueHeight(field, c.seam);

    const base = new THREE.Color(c.cellColor);
    const edge = new THREE.Color(c.edgeColor);
    const px = new Uint8ClampedArray(res * res * 4);
    const col = new THREE.Color();
    for (let i = 0; i < res * res; i++) {
      // each cell is a little lighter or darker than its neighbours, the seam is the edge colour
      const shade = 1 + (field.cell[i]! - 0.5) * 2 * c.variation;
      col.copy(edge).lerp(base, height[i]!).multiplyScalar(shade);
      col.convertLinearToSRGB();
      px[i * 4] = col.r * 255;
      px[i * 4 + 1] = col.g * 255;
      px[i * 4 + 2] = col.b * 255;
      px[i * 4 + 3] = 255;
    }
    const map = this.bake(px, res, THREE.SRGBColorSpace);
    const normalMap = this.bake(normalsFromHeight(height, res, c.normalStrength), res, THREE.NoColorSpace);

    const geo = this.floorGeometry(c.outsideDim);
    this.floorSize = this.floorExtent();
    for (const t of [map, normalMap]) t.repeat.set(this.floorSize.w / c.tileSize, this.floorSize.d / c.tileSize);

    const wet = this.cfg().atmosphere.wet;
    const params = { map, normalMap, normalScale: new THREE.Vector2(1, 1), roughness: c.roughness, vertexColors: true };
    const mat = this.lowfx ? new THREE.MeshStandardMaterial(params) : new THREE.MeshPhysicalMaterial({ ...params, clearcoat: wet.floorCoat, clearcoatRoughness: wet.floorCoatRoughness });
    this.pool.shade(mat);
    // a painted tile replaces the procedural one once it has loaded; ?lowfx or no texture keeps the procedural floor
    if (c.texture && !this.lowfx) this.applyFloorTexture(mat, c.texture, this.floorKey);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(this.floorSize.cx, this.floorBox.y, this.floorSize.cz);
    mesh.receiveShadow = !this.lowfx;

    if (this.floorMesh) {
      this.scene.remove(this.floorMesh);
      this.floorMesh.geometry.dispose();
      (this.floorMesh.material as THREE.Material).dispose();
      for (const t of this.floorTextures) t.dispose();
    }
    this.floorTextures = [map, normalMap];
    this.floorMesh = mesh;
    this.scene.add(mesh);
  }

  /** Where the floor plane sits: the level's bounds plus a margin the fog hides. */
  private floorSize = { cx: 0, cz: 0, w: 1, d: 1 };
  private floorExtent(): { cx: number; cz: number; w: number; d: number } {
    const rs = this.floorBox.rects;
    const m = this.floorBox.outline ? 0 : FLOOR_MARGIN;
    const x0 = Math.min(...rs.map((r) => r.x0)) - m;
    const x1 = Math.max(...rs.map((r) => r.x1)) + m;
    const z0 = Math.min(...rs.map((r) => r.z0)) - m;
    const z1 = Math.max(...rs.map((r) => r.z1)) + m;
    return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 };
  }

  /** The plane under everything: 1 over the walkable rectangles, fading to `outsideDim` over 8 m beyond them. */
  private floorGeometry(outsideDim: number): THREE.BufferGeometry {
    const ext = this.floorExtent();
    if (this.floorBox.outline) return outlineGeometry(this.floorBox.outline, ext.cx - ext.w / 2, ext.cz - ext.d / 2, ext.w, ext.d);
    const seg = (len: number) => Math.min(160, Math.max(24, Math.ceil(len / 2)));
    const geo = new THREE.PlaneGeometry(ext.w, ext.d, seg(ext.w), seg(ext.d));
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    const tint = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      // the plane is laid flat (rotated -90° about X), so its local y is -z in the world
      const x = ext.cx + pos.getX(i);
      const z = ext.cz - pos.getY(i);
      let out = Infinity;
      for (const r of this.floorBox.rects) out = Math.min(out, Math.max(r.x0 - x, x - r.x1, r.z0 - z, z - r.z1, 0));
      const t = Math.min(1, out / 8);
      const dim = 1 - (1 - outsideDim) * (t * t * (3 - 2 * t));
      tint.set(0xffffff);
      this.floorBox.tintAt?.(x, z, tint);
      colors.set([dim * tint.r, dim * tint.g, dim * tint.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geo;
  }

  /** A new level: move the floor plane and re-dim it, keeping the baked tissue. */
  private layFloor(): void {
    if (!this.floorMesh) return;
    this.floorMesh.geometry.dispose();
    this.floorMesh.geometry = this.floorGeometry(this.cfg().floor.outsideDim);
    this.floorSize = this.floorExtent();
    this.floorMesh.position.set(this.floorSize.cx, this.floorBox.y, this.floorSize.cz);
    // the tile keeps its size on the ground whatever the plane's: a data edit's key is untouched, so re-derive the repeat
    const c = this.cfg().floor;
    for (const t of this.floorTextures) t.repeat.set(this.floorSize.w / c.tileSize, this.floorSize.d / c.tileSize);
    const m = this.floorMesh.material as THREE.MeshStandardMaterial;
    if (c.texture && m.map && m.map !== this.floorTextures[0]) {
      const tile = FLOOR_REF_WIDTH / c.texture.repeat;
      m.map.repeat.set(this.floorSize.w / tile, this.floorSize.d / tile);
    }
  }

  private applyFloorTexture(mat: THREE.MeshStandardMaterial, c: NonNullable<SceneTuning['floor']['texture']>, key: string): void {
    const apply = (tex: THREE.Texture): void => {
      if (key !== this.floorKey) return; // the floor was rebuilt since: this material is gone
      // `repeat` counts tiles across FLOOR_REF_WIDTH metres; the plane is much wider
      const tile = FLOOR_REF_WIDTH / c.repeat;
      tex.repeat.set(this.floorSize.w / tile, this.floorSize.d / tile);
      mat.map = tex;
      // the painted tile has no relief of its own: a soft undulation takes its place, so the sheen breaks up like a wet surface
      mat.normalMap = this.wetNormalMap();
      mat.normalScale.set(1, 1);
      mat.color.set(c.tint);
      mat.roughness = c.roughness ?? mat.roughness;
      mat.needsUpdate = true;
    };
    const have = this.floorPhotos.get(c.url);
    if (have) return apply(have);
    new THREE.TextureLoader().load(
      `${import.meta.env.BASE_URL}${c.url}`,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
        tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
        this.floorPhotos.set(c.url, tex);
        apply(tex);
      },
      undefined,
      () => console.warn(`floor texture ${c.url} failed to load; keeping the procedural floor`),
    );
  }

  private wetNormalMap(): THREE.DataTexture {
    if (!this.wetNormal) {
      const size = 256;
      const px = normalsFromHeight(wetHeight(size, 31), size, 14);
      this.wetNormal = this.bake(px, size, THREE.NoColorSpace);
      this.disposables.push(this.wetNormal);
    }
    return this.wetNormal;
  }

  /** The wet look of the floor, live: the coat, and the undulation's strength and size. */
  private applyWet(wet: SceneTuning['atmosphere']['wet']): void {
    const m = this.floorMesh?.material;
    if (!(m instanceof THREE.MeshPhysicalMaterial)) return;
    m.clearcoat = wet.floorCoat;
    m.clearcoatRoughness = wet.floorCoatRoughness;
    if (this.wetNormal && m.normalMap === this.wetNormal) {
      m.normalScale.set(wet.undulation, wet.undulation);
      this.wetNormal.repeat.set(this.floorSize.w / wet.tile, this.floorSize.d / wet.tile);
    }
  }

  private bake(px: Uint8ClampedArray, size: number, space: THREE.ColorSpace): THREE.DataTexture {
    const t = new THREE.DataTexture(new Uint8Array(px.buffer, px.byteOffset, px.length), size, size, THREE.RGBAFormat);
    t.colorSpace = space;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.generateMipmaps = true;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    t.needsUpdate = true;
    return t;
  }

  /** A soft glowing strip on the floor along the inside foot of a wall. */
  private addRim(b: Box): void {
    const c = this.cfg().wall;
    const alongX = b.size[0] >= b.size[2];
    const len = alongX ? b.size[0] : b.size[2];
    const inward = inwardOf(b, alongX);
    const width = 1.6;
    const tex = gradientTexture();
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: c.rimColor, transparent: true, opacity: c.rimOpacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    // the gradient runs across the strip: bright at the wall, fading toward the arena. rotateX puts the
    // bright side at -z, then the turn about Y sends it to the wall (w = unit vector toward the wall).
    const wx = alongX ? 0 : -inward;
    const wz = alongX ? -inward : 0;
    const geo = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    this.boxExtras.push({ mesh: m, dispose: [geo, mat, tex] });
    m.rotation.y = Math.atan2(-wx, -wz);
    const offset = (alongX ? b.size[2] : b.size[0]) / 2 + width / 2 - 0.2;
    m.position.set(b.pos[0] + (alongX ? 0 : inward * offset), this.floorBox.y + 0.03, b.pos[2] + (alongX ? inward * offset : 0));
    this.rims.push(m);
    this.scene.add(m);
  }
}

/** Which way a wall's floor lies along the axis perpendicular to the wall: +1 / -1. A wall without `inward` faces the origin (the single-room case). */
function inwardOf(b: Box, alongX: boolean): number {
  if (b.inward) return alongX ? b.inward[1] : b.inward[0];
  return alongX ? -Math.sign(b.pos[2]) : -Math.sign(b.pos[0]);
}

function gradientTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
}

/** Red blood cells and specks swirling slowly around the arena, drawn with two instanced meshes. */
class Life {
  private cells: THREE.InstancedMesh;
  private skin: FloaterSkin;
  private specks: THREE.InstancedMesh;
  private cellState: { r: number; a: number; y: number; bob: number; phase: number; size: number; tilt: THREE.Euler; spin: number; swirl: number }[] = [];
  private speckState: { r: number; a: number; y: number; bob: number; phase: number; swirl: number }[] = [];
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private t = 0;

  constructor(
    scene: THREE.Scene,
    private cfg: SceneTuning['life'],
    kind: () => FloaterKind = () => 'cells',
  ) {
    const lathe = new THREE.LatheGeometry(redCellProfile(10).map(([r, y]) => new THREE.Vector2(r, y)), 20);
    lathe.computeVertexNormals();
    this.cells = new THREE.InstancedMesh(lathe, new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.55, emissive: cfg.color, emissiveIntensity: 0.18 }), cfg.cells);
    this.specks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), new THREE.MeshBasicMaterial({ color: cfg.speckColor, transparent: true, opacity: 0.55, depthWrite: false }), cfg.specks);
    this.skin = new FloaterSkin(this.cells, kind);
    for (const m of [this.cells, this.specks]) {
      m.frustumCulled = false;
      scene.add(m);
    }
    const rand = rng(1234);
    for (let i = 0; i < cfg.cells; i++) {
      this.cellState.push({
        r: cfg.innerRadius + rand() * (cfg.outerRadius - cfg.innerRadius),
        a: rand() * Math.PI * 2,
        y: cfg.minHeight + rand() * (cfg.maxHeight - cfg.minHeight),
        bob: 0.2 + rand() * 0.5,
        phase: rand() * 10,
        size: cfg.size[0] + rand() * (cfg.size[1] - cfg.size[0]),
        tilt: new THREE.Euler(rand() * 6.28, rand() * 6.28, rand() * 6.28),
        spin: (rand() - 0.5) * 2,
        swirl: 0.6 + rand() * 0.8,
      });
    }
    for (let i = 0; i < cfg.specks; i++) {
      this.speckState.push({
        r: cfg.innerRadius - 4 + rand() * (cfg.outerRadius - cfg.innerRadius + 4),
        a: rand() * Math.PI * 2,
        y: cfg.minHeight + 1 + rand() * (cfg.maxHeight - cfg.minHeight),
        bob: 0.3 + rand() * 0.7,
        phase: rand() * 10,
        swirl: 0.5 + rand(),
      });
    }
    this.update(0, cfg);
  }

  /** `focus` is the player, `cam` the camera: a cell between them would hide the fight, so it shrinks away instead. */
  update(dt: number, cfg: SceneTuning['life'], focus = this.p.set(0, 0, 0), cam = this.p.set(0, 1, 0), look?: SceneTuning['atmosphere']['floaters']): void {
    this.t += dt;
    if (look) this.skin.update(dt, look);
    let cx = cam.x - focus.x;
    let cz = cam.z - focus.z;
    const cl = Math.hypot(cx, cz) || 1;
    cx /= cl;
    cz /= cl;
    const fx = focus.x;
    const fz = focus.z;
    if (this.cells.material instanceof THREE.MeshStandardMaterial) this.cells.material.color.set(cfg.color);
    (this.specks.material as THREE.MeshBasicMaterial).color.set(cfg.speckColor);
    const dir = Math.sign(Math.cos(THREE.MathUtils.degToRad(cfg.directionDeg))) || 1;
    for (let i = 0; i < this.cellState.length; i++) {
      const c = this.cellState[i]!;
      c.a += (dir * cfg.speed * c.swirl * dt) / c.r;
      const y = Math.max(0.35, c.y + Math.sin(this.t * c.bob + c.phase) * 0.6);
      this.p.set(Math.cos(c.a) * c.r, y, Math.sin(c.a) * c.r);
      this.e.set(c.tilt.x + this.t * cfg.spin * c.spin, c.tilt.y + this.t * cfg.spin * 0.6 * c.spin, c.tilt.z);
      this.q.setFromEuler(this.e);
      // toward the camera and past the player: gone (shrunk) by 12 m, so nothing floats over the arena
      const toward = (this.p.x - fx) * cx + (this.p.z - fz) * cz;
      this.s.setScalar(c.size * (1 - THREE.MathUtils.smoothstep(toward, 2, 10)));
      this.cells.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    this.cells.instanceMatrix.needsUpdate = true;
    this.q.identity();
    for (let i = 0; i < this.speckState.length; i++) {
      const c = this.speckState[i]!;
      c.a += (dir * cfg.speed * 1.4 * c.swirl * dt) / c.r;
      this.p.set(Math.cos(c.a) * c.r, Math.max(0.2, c.y + Math.sin(this.t * c.bob + c.phase) * 0.8), Math.sin(c.a) * c.r);
      const toward = (this.p.x - fx) * cx + (this.p.z - fz) * cz;
      this.s.setScalar((0.6 + (0.8 * ((i * 7919) % 100)) / 100) * (1 - THREE.MathUtils.smoothstep(toward, 2, 10)));
      this.specks.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    this.specks.instanceMatrix.needsUpdate = true;
  }
}

/** A round blob, opaque in the middle and falling off smoothly to nothing at the edge. */
function softDiscTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.35, 'rgba(255,255,255,0.7)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

/** Dust and big soft out-of-focus blobs in a box that follows the player, so some always drift between camera and fight. */
class Motes {
  private layers: { points: THREE.Points; base: Float32Array; vel: Float32Array; phase: Float32Array }[] = [];
  private t = 0;
  private tex = softDiscTexture();

  constructor(
    private scene: THREE.Scene,
    cfg: SceneTuning['motes'],
  ) {
    const rand = rng(77);
    const make = (n: number, size: number): void => {
      const base = new Float32Array(n * 3);
      const vel = new Float32Array(n * 3);
      const phase = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        base.set([(rand() * 2 - 1) * cfg.radius, 0.4 + rand() * cfg.maxHeight, (rand() * 2 - 1) * cfg.radius], i * 3);
        vel.set([rand() - 0.5, (rand() - 0.5) * 0.3, rand() - 0.5], i * 3);
        phase[i] = rand() * 10;
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const mat = new THREE.PointsMaterial({ map: this.tex, size, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, sizeAttenuation: true });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      this.scene.add(points);
      this.layers.push({ points, base, vel, phase });
    };
    make(cfg.dust, cfg.dustSize);
    make(cfg.bokeh, cfg.bokehSize);
    this.update(0, cfg, new THREE.Vector3());
  }

  update(dt: number, cfg: SceneTuning['motes'], focus: THREE.Vector3): void {
    this.t += dt;
    const span = cfg.radius * 2;
    const looks = [
      { color: cfg.color, opacity: cfg.dustOpacity, size: cfg.dustSize, count: cfg.dust },
      { color: cfg.bokehColor, opacity: cfg.bokehOpacity, size: cfg.bokehSize, count: cfg.bokeh },
    ];
    this.layers.forEach((l, li) => {
      const look = looks[li]!;
      const mat = l.points.material as THREE.PointsMaterial;
      mat.color.set(look.color);
      mat.opacity = look.opacity;
      mat.size = look.size;
      const pos = l.points.geometry.attributes.position as THREE.BufferAttribute;
      const n = Math.min(look.count, pos.count);
      l.points.geometry.setDrawRange(0, n);
      for (let i = 0; i < n; i++) {
        // drift, then wrap into the box around the player (so the cloud follows without sliding with them)
        const wrap = (v: number, f: number): number => ((((v - f + cfg.radius) % span) + span) % span) - cfg.radius + f;
        const x = wrap(l.base[i * 3]! + l.vel[i * 3]! * cfg.drift * this.t, focus.x);
        const z = wrap(l.base[i * 3 + 2]! + l.vel[i * 3 + 2]! * cfg.drift * this.t, focus.z);
        const y = l.base[i * 3 + 1]! + Math.sin(this.t * 0.4 + l.phase[i]!) * 0.5 + l.vel[i * 3 + 1]! * this.t * 0.2;
        pos.setXYZ(i, x, Math.min(cfg.maxHeight, Math.max(0.3, y)), z);
      }
      pos.needsUpdate = true;
    });
  }
}

/**
 * A flat sheet cut to a polygon (x, z), laid in the same local frame as a PlaneGeometry of `w` x `d` centred on the box (x0, z0)..(x0 + w, z0 + d)
 * (lay it flat with rotation.x = -PI/2, as the floor plane is): same UVs, so a texture sits on it as it would on the plane. Vertex colours white.
 */
export function outlineGeometry(poly: readonly { x: number; z: number }[], x0: number, z0: number, w: number, d: number): THREE.BufferGeometry {
  const cx = x0 + w / 2;
  const cz = z0 + d / 2;
  const pts = poly.map((p) => new THREE.Vector2(p.x - cx, cz - p.z)); // local y runs up the screen
  const faces = THREE.ShapeUtils.triangulateShape(pts, []);
  const pos = new Float32Array(pts.length * 3);
  const uv = new Float32Array(pts.length * 2);
  pts.forEach((p, i) => {
    pos.set([p.x, p.y, 0], i * 3);
    uv.set([p.x / w + 0.5, p.y / d + 0.5], i * 2);
  });
  const index: number[] = [];
  for (const [a, b, c] of faces) {
    const pa = pts[a!]!;
    const pb = pts[b!]!;
    const pc = pts[c!]!;
    const up = (pb.x - pa.x) * (pc.y - pa.y) - (pb.y - pa.y) * (pc.x - pa.x) > 0; // counter-clockwise = facing +z, which lies up once laid flat
    index.push(a!, up ? b! : c!, up ? c! : b!);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(pts.length * 3).fill(1), 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}
