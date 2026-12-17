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
import { lumpyBox, normalsFromHeight, redCellProfile, rng, tissueField, tissueHeight } from './tissue';

interface FloorBox {
  size: readonly [number, number];
  y: number;
}
interface Box {
  pos: readonly [number, number, number];
  size: readonly [number, number, number];
  kind: string;
}

const VignetteShader = {
  uniforms: { tDiffuse: { value: null as THREE.Texture | null }, strength: { value: 0.4 }, softness: { value: 0.5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float strength; uniform float softness; varying vec2 vUv;
    void main(){
      vec4 c = texture2D(tDiffuse, vUv);
      float d = distance(vUv, vec2(0.5)) * 1.4142;
      float v = smoothstep(1.0 - softness, 1.0, d);
      gl_FragColor = vec4(c.rgb * (1.0 - v * strength), c.a);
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
  floor: FloorBox;
  cfg: () => SceneTuning;
  lowfx: boolean;
}

export class Environment {
  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private camera: THREE.Camera;
  private cfg: () => SceneTuning;
  private lowfx: boolean;
  private floorBox: FloorBox;

  private key = new THREE.DirectionalLight();
  private hemi = new THREE.HemisphereLight();
  private rim = new THREE.DirectionalLight();
  private keyOffset = new THREE.Vector3();

  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private vignette: ShaderPass | null = null;

  private floorMesh: THREE.Mesh | null = null;
  private floorKey = '';
  private floorTextures: THREE.Texture[] = [];
  /** painted floor textures by url, kept so a data edit doesn't reload them */
  private floorPhotos = new Map<string, THREE.Texture>();
  private wallMaterials: THREE.MeshStandardMaterial[] = [];
  private rims: THREE.Mesh[] = [];
  private disposables: { dispose(): void }[] = [];

  private life: Life | null = null;

  constructor(o: EnvironmentOptions) {
    this.scene = o.scene;
    this.renderer = o.renderer;
    this.camera = o.camera;
    this.cfg = o.cfg;
    this.lowfx = o.lowfx;
    this.floorBox = o.floor;
    const c = this.cfg();

    const r = this.renderer;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.outputColorSpace = THREE.SRGBColorSpace;
    r.toneMappingExposure = c.renderer.exposure;
    r.shadowMap.enabled = !this.lowfx;
    r.shadowMap.type = THREE.PCFSoftShadowMap;

    this.scene.background = new THREE.Color(c.fog.color);
    this.scene.fog = new THREE.Fog(c.fog.color, c.fog.near, c.fog.far);
    this.scene.add(this.hemi, this.key, this.key.target, this.rim, this.rim.target);
    this.key.castShadow = !this.lowfx;
    const sm = this.key.shadow;
    sm.mapSize.set(c.renderer.shadowMap, c.renderer.shadowMap);
    sm.camera.left = sm.camera.bottom = -16;
    sm.camera.right = sm.camera.top = 16;
    sm.camera.near = 1;
    sm.camera.far = 60;

    this.buildFloor();
    if (!this.lowfx) this.life = new Life(this.scene, c.life);
    this.buildComposer();
    this.update(0, new THREE.Vector3());
  }

  get postEnabled(): boolean {
    return this.composer !== null;
  }

  /** A mesh for a room box: walls are lumpy flesh, steps and pillars a calmer version of it. */
  buildBox(b: Box, index: number): THREE.Mesh {
    const c = this.cfg().wall;
    const lump = b.kind === 'wall' ? c.lumpiness : c.lumpiness * 0.5;
    const mat = new THREE.MeshStandardMaterial({ color: c.color, emissive: c.emissive, emissiveIntensity: c.emissiveIntensity, roughness: c.roughness, map: this.floorTextures[0] ?? null });
    if (mat.map) {
      mat.map = mat.map.clone();
      mat.map.repeat.set(Math.max(1, b.size[0] / 14), Math.max(1, b.size[1] / 14));
      mat.map.needsUpdate = true;
    }
    this.wallMaterials.push(mat);
    const geo = lumpyBox(b.size, lump, c.lumpFrequency, 11 + index, this.lowfx ? 1.5 : 3);
    const m = new THREE.Mesh(geo, mat);
    m.position.set(...b.pos);
    m.castShadow = m.receiveShadow = !this.lowfx;
    if (b.kind === 'wall') this.addRim(b);
    return m;
  }

  /** Lets everything under `root` cast shadows (call again when parts are added). */
  markShadows(root: THREE.Object3D): void {
    if (this.lowfx) return;
    root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
  }

  /** Follows the player, applies the live numbers, drifts the life. */
  update(dt: number, focus: THREE.Vector3): void {
    const c = this.cfg();
    this.renderer.toneMappingExposure = c.renderer.exposure;

    const fog = this.scene.fog as THREE.Fog;
    fog.color.set(c.fog.color);
    fog.near = c.fog.near;
    fog.far = c.fog.far;
    (this.scene.background as THREE.Color).set(c.fog.color);

    this.hemi.color.set(c.lights.hemi.sky);
    this.hemi.groundColor.set(c.lights.hemi.ground);
    this.hemi.intensity = c.lights.hemi.intensity;

    this.keyOffset.set(...c.lights.key.position);
    this.key.color.set(c.lights.key.color);
    this.key.intensity = c.lights.key.intensity;
    this.key.shadow.radius = c.lights.key.shadowRadius;
    this.key.shadow.bias = c.lights.key.shadowBias;
    this.key.position.copy(focus).add(this.keyOffset);
    this.key.target.position.copy(focus);

    this.rim.color.set(c.lights.rim.color);
    this.rim.intensity = c.lights.rim.intensity;
    this.rim.position.copy(focus).add(new THREE.Vector3(...c.lights.rim.position));
    this.rim.target.position.copy(focus);

    for (const m of this.wallMaterials) {
      m.color.set(c.wall.color);
      m.emissive.set(c.wall.emissive);
      m.emissiveIntensity = c.wall.emissiveIntensity;
      m.roughness = c.wall.roughness;
    }
    for (const r of this.rims) {
      const rm = r.material as THREE.MeshBasicMaterial;
      rm.color.set(c.wall.rimColor);
      rm.opacity = c.wall.rimOpacity;
    }

    if (this.bloom) {
      this.bloom.strength = c.post.bloom.strength;
      this.bloom.radius = c.post.bloom.radius;
      this.bloom.threshold = c.post.bloom.threshold;
    }
    if (this.vignette) {
      this.vignette.uniforms.strength!.value = c.post.vignette.strength;
      this.vignette.uniforms.softness!.value = c.post.vignette.softness;
    }

    // a data edit to the floor re-bakes the tissue
    if (JSON.stringify(c.floor) !== this.floorKey) this.buildFloor();
    this.life?.update(dt, c.life, focus, this.camera.position);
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
    const target = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 4 });
    const composer = new EffectComposer(this.renderer, target);
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
    composer.addPass(new RenderPass(this.scene, this.camera));
    const b = this.cfg().post.bloom;
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), b.strength, b.radius, b.threshold);
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());
    this.vignette = new ShaderPass(VignetteShader);
    composer.addPass(this.vignette);
    this.composer = composer;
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

    const extent = 220;
    const [rw, rd] = this.floorBox.size;
    const seg = 110;
    const geo = new THREE.PlaneGeometry(extent, extent, seg, seg);
    const pos = geo.attributes.position!;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      // 1 inside the room, fading to outsideDim over 8 m beyond its edge
      const out = Math.max(Math.abs(pos.getX(i)) - rw / 2, Math.abs(pos.getY(i)) - rd / 2, 0);
      const t = Math.min(1, out / 8);
      const dim = 1 - (1 - c.outsideDim) * (t * t * (3 - 2 * t));
      colors.set([dim, dim, dim], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const reps = extent / c.tileSize;
    for (const t of [map, normalMap]) t.repeat.set(reps, reps);

    const mat = new THREE.MeshStandardMaterial({ map, normalMap, normalScale: new THREE.Vector2(1, 1), roughness: c.roughness, vertexColors: true });
    // a painted tile replaces the procedural one once it has loaded; ?lowfx or no texture keeps the procedural floor
    if (c.texture && !this.lowfx) this.applyFloorTexture(mat, c.texture, this.floorKey);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = this.floorBox.y;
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

  private applyFloorTexture(mat: THREE.MeshStandardMaterial, c: NonNullable<SceneTuning['floor']['texture']>, key: string): void {
    const apply = (tex: THREE.Texture): void => {
      if (key !== this.floorKey) return; // the floor was rebuilt since: this material is gone
      // `repeat` counts tiles across the room's width; the plane is wider than the room
      const reps = (220 / this.floorBox.size[0]) * c.repeat;
      tex.repeat.set(reps, reps);
      mat.map = tex;
      mat.normalMap = null;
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
    const inward = alongX ? -Math.sign(b.pos[2]) : -Math.sign(b.pos[0]);
    const width = 1.6;
    const tex = gradientTexture();
    this.disposables.push(tex);
    const mat = new THREE.MeshBasicMaterial({ map: tex, color: c.rimColor, transparent: true, opacity: c.rimOpacity, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    // the gradient runs across the strip: bright at the wall, fading toward the arena. rotateX puts the
    // bright side at -z, then the turn about Y sends it to the wall (w = unit vector toward the wall).
    const wx = alongX ? 0 : -inward;
    const wz = alongX ? -inward : 0;
    const geo = new THREE.PlaneGeometry(len, width).rotateX(-Math.PI / 2);
    this.disposables.push(geo, mat);
    const m = new THREE.Mesh(geo, mat);
    m.rotation.y = Math.atan2(-wx, -wz);
    const offset = (alongX ? b.size[2] : b.size[0]) / 2 + width / 2 - 0.2;
    m.position.set(b.pos[0] + (alongX ? 0 : inward * offset), this.floorBox.y + 0.03, b.pos[2] + (alongX ? inward * offset : 0));
    this.rims.push(m);
    this.scene.add(m);
  }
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
  ) {
    const lathe = new THREE.LatheGeometry(redCellProfile(10).map(([r, y]) => new THREE.Vector2(r, y)), 20);
    lathe.computeVertexNormals();
    this.cells = new THREE.InstancedMesh(lathe, new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.55, emissive: cfg.color, emissiveIntensity: 0.18 }), cfg.cells);
    this.specks = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(0.07, 0), new THREE.MeshBasicMaterial({ color: cfg.speckColor, transparent: true, opacity: 0.55, depthWrite: false }), cfg.specks);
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
  update(dt: number, cfg: SceneTuning['life'], focus = this.p.set(0, 0, 0), cam = this.p.set(0, 1, 0)): void {
    this.t += dt;
    let cx = cam.x - focus.x;
    let cz = cam.z - focus.z;
    const cl = Math.hypot(cx, cz) || 1;
    cx /= cl;
    cz /= cl;
    const fx = focus.x;
    const fz = focus.z;
    (this.cells.material as THREE.MeshStandardMaterial).color.set(cfg.color);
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
