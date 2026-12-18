// The mood of a place: a warm pool of light around the player with the edges falling away dark, a wet sheen on the
// tissue, red cells and bubbles drifting through the air, and moods (the boss chamber) that pull the whole look one way.
// Every number is scene.json `atmosphere`, read each frame like the rest of the Environment.
import * as THREE from 'three';
import type { SceneTuning } from '../../core/content/schema';
import { FloaterSkin, type FloaterKind } from './floaters';
import { redCellProfile, rng } from './tissue';

type Atmosphere = SceneTuning['atmosphere'];
type Mood = Atmosphere['moods'][string];

/** The light pool: floor, walls and props are darkened and warmed by their distance to the player, actors are left alone so they pop. */
export class LightPool {
  private uniforms = {
    uFocus: { value: new THREE.Vector3() },
    /** radius where the dimming starts, metres it takes to reach full, the darkest multiplier, the warm gain at the centre */
    uPool: { value: new THREE.Vector4(11, 14, 0.4, 0.2) },
    uWarm: { value: new THREE.Color() },
  };

  /** Patches `mat` so its lit colour is shaped by the pool. Safe to call twice. */
  shade(mat: THREE.Material): void {
    if (mat.userData.pooled) return;
    mat.userData.pooled = true;
    const u = this.uniforms;
    const before = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, renderer) => {
      before.call(mat, shader, renderer);
      Object.assign(shader.uniforms, u);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPoolPos;')
        .replace(
          '#include <project_vertex>',
          `#include <project_vertex>
          vec4 poolP = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            poolP = instanceMatrix * poolP;
          #endif
          vPoolPos = (modelMatrix * poolP).xyz;`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPoolPos; uniform vec3 uFocus; uniform vec4 uPool; uniform vec3 uWarm;')
        .replace(
          '#include <opaque_fragment>',
          `float poolK = smoothstep(uPool.x, uPool.x + uPool.y, distance(vPoolPos.xz, uFocus.xz));
          outgoingLight = outgoingLight * mix(1.0, uPool.z, poolK) + outgoingLight * uWarm * uPool.w * (1.0 - poolK);
          #include <opaque_fragment>`,
        );
    };
    mat.customProgramCacheKey = () => 'pooled';
    mat.needsUpdate = true;
  }

  set(focus: THREE.Vector3, radius: number, softness: number, edgeDark: number, warm: THREE.Color, warmGain: number): void {
    const u = this.uniforms;
    u.uFocus.value.copy(focus);
    u.uPool.value.set(radius, softness, edgeDark, warmGain);
    u.uWarm.value.copy(warm);
  }
}

/** What a mood pulls the scene toward, blended by `k` (0 = the plain look). Reused every frame: nothing is allocated. */
export interface Look {
  fogColor: THREE.Color;
  fogNear: number;
  fogFar: number;
  keyScale: number;
  hemiScale: number;
  rimColor: THREE.Color;
  rimScale: number;
  poolRadius: number;
  edgeDark: number;
  wallRimColor: THREE.Color;
  wallRimOpacity: number;
  glowScale: number;
  vignette: number;
}

export function makeLook(): Look {
  return {
    fogColor: new THREE.Color(),
    fogNear: 0,
    fogFar: 0,
    keyScale: 1,
    hemiScale: 1,
    rimColor: new THREE.Color(),
    rimScale: 1,
    poolRadius: 0,
    edgeDark: 0,
    wallRimColor: new THREE.Color(),
    wallRimOpacity: 0,
    glowScale: 1,
    vignette: 0,
  };
}

const tmp = new THREE.Color();

/** Fills `out` with the scene's numbers moved `k` of the way to `mood`. */
export function blendLook(out: Look, c: SceneTuning, mood: Mood | undefined, k: number): Look {
  const a = c.atmosphere;
  const m = mood && k > 0 ? mood : undefined;
  const mix = (from: number, to: number | undefined): number => (m && to !== undefined ? from + (to - from) * k : from);
  const col = (dst: THREE.Color, from: string, to: string | undefined): void => {
    dst.set(from);
    if (m && to) dst.lerp(tmp.set(to), k);
  };
  col(out.fogColor, c.fog.color, m?.fog.color);
  out.fogNear = mix(c.fog.near, m?.fog.near);
  out.fogFar = mix(c.fog.far, m?.fog.far);
  out.keyScale = mix(1, m?.keyScale);
  out.hemiScale = mix(1, m?.hemiScale);
  col(out.rimColor, c.lights.rim.color, m?.rim.color);
  out.rimScale = mix(1, m?.rim.scale);
  out.poolRadius = mix(a.pool.radius, m?.pool.radius);
  out.edgeDark = mix(a.pool.edgeDark, m?.pool.edgeDark);
  col(out.wallRimColor, c.wall.rimColor, m?.wallRim.color);
  out.wallRimOpacity = mix(c.wall.rimOpacity, m?.wallRim.opacity);
  out.glowScale = mix(1, m?.glowScale);
  out.vignette = mix(c.post.vignette.strength, m?.vignette);
  return out;
}

/** A smooth, wrapping height field (summed sines at whole frequencies, so the tile has no seam): the wet undulation of the floor. */
export function wetHeight(size: number, seed: number): Float32Array {
  const rand = rng(seed);
  // slanted ripples (a whole number of cycles each way, so the tile still wraps) read as wet, not as a grid
  const pick = (): number => (1 + Math.floor(rand() * 5)) * (rand() < 0.5 ? -1 : 1);
  const waves = Array.from({ length: 12 }, () => ({ fx: pick(), fy: pick(), phase: rand() * 6.28, amp: 0.4 + rand() * 0.6 }));
  const h = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      let s = 0;
      for (const w of waves) s += w.amp * Math.sin(u * w.fx + v * w.fy + w.phase);
      h[y * size + x] = s / waves.length;
    }
  }
  return h;
}

/** Spreads an instance over a box that follows the focus: the camera-side cells shrink away so nothing floats over the fight. */
class Flow {
  protected m = new THREE.Matrix4();
  protected q = new THREE.Quaternion();
  protected e = new THREE.Euler();
  protected p = new THREE.Vector3();
  protected s = new THREE.Vector3();
  protected t = 0;
  /** unit XZ direction from the player to the camera */
  protected cx = 0;
  protected cz = 1;

  protected aim(focus: THREE.Vector3, cam: THREE.Vector3): void {
    const x = cam.x - focus.x;
    const z = cam.z - focus.z;
    const l = Math.hypot(x, z) || 1;
    this.cx = x / l;
    this.cz = z / l;
  }

  /** 1 on the far side of the player, 0 once 10 m toward the camera */
  protected clear(x: number, z: number, focus: THREE.Vector3): number {
    return 1 - THREE.MathUtils.smoothstep((x - focus.x) * this.cx + (z - focus.z) * this.cz, 2, 10);
  }
}

/** Red blood cells tumbling through the air above the fight, carried along by the current. One instanced mesh. */
export class DriftCells extends Flow {
  private mesh: THREE.InstancedMesh;
  private skin: FloaterSkin;
  private base: { x: number; z: number; y: number; vx: number; vz: number; bob: number; phase: number; size: number; tx: number; ty: number; spin: number }[] = [];

  /** `kind` says what drifts here (the region's floaters); the cells' look and every number below stay as they are */
  constructor(scene: THREE.Scene, cfg: Atmosphere['drift'], kind: () => FloaterKind = () => 'cells') {
    super();
    const lathe = new THREE.LatheGeometry(redCellProfile(8).map(([r, y]) => new THREE.Vector2(r, y)), 16);
    lathe.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: cfg.color, roughness: 0.5, emissive: cfg.color, emissiveIntensity: 0.22 });
    this.mesh = new THREE.InstancedMesh(lathe, mat, cfg.count);
    this.mesh.frustumCulled = false;
    this.skin = new FloaterSkin(this.mesh, kind);
    scene.add(this.mesh);
    const rand = rng(4242);
    for (let i = 0; i < cfg.count; i++) {
      this.base.push({
        x: (rand() * 2 - 1) * cfg.radius,
        z: (rand() * 2 - 1) * cfg.radius,
        y: cfg.minHeight + rand() * (cfg.maxHeight - cfg.minHeight),
        vx: 0.5 + rand() * 0.8,
        vz: (rand() - 0.5) * 0.6,
        bob: 0.3 + rand() * 0.5,
        phase: rand() * 10,
        size: cfg.size[0] + rand() * (cfg.size[1] - cfg.size[0]),
        tx: rand() * 6.28,
        ty: rand() * 6.28,
        spin: (rand() - 0.5) * 2,
      });
    }
  }

  update(dt: number, cfg: Atmosphere['drift'], focus: THREE.Vector3, cam: THREE.Vector3, look?: Atmosphere['floaters']): void {
    this.t += dt;
    if (look) this.skin.update(dt, look);
    this.aim(focus, cam);
    const span = cfg.radius * 2;
    const heading = THREE.MathUtils.degToRad(cfg.directionDeg);
    const dx = Math.cos(heading);
    const dz = Math.sin(heading);
    if (this.mesh.material instanceof THREE.MeshStandardMaterial) this.mesh.material.color.set(cfg.color);
    const n = Math.min(cfg.count, this.base.length);
    this.mesh.count = n;
    for (let i = 0; i < n; i++) {
      const c = this.base[i]!;
      // drift down the current, then wrap into the box around the player
      const wrap = (v: number, f: number): number => ((((v - f + cfg.radius) % span) + span) % span) - cfg.radius + f;
      const x = wrap(c.x + (dx * c.vx - dz * c.vz) * cfg.speed * this.t, focus.x);
      const z = wrap(c.z + (dz * c.vx + dx * c.vz) * cfg.speed * this.t, focus.z);
      const edge = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x - focus.x), Math.abs(z - focus.z)), cfg.radius * 0.7, cfg.radius);
      this.p.set(x, c.y + Math.sin(this.t * c.bob + c.phase) * 0.5, z);
      this.e.set(c.tx + this.t * c.spin, c.ty + this.t * c.spin * 0.6, 0);
      this.q.setFromEuler(this.e);
      this.s.setScalar(c.size * edge * this.clear(x, z, focus));
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Small bubbles rising out of the tissue near the floor, swelling in and fading out over their climb. One instanced mesh. */
export class Bubbles extends Flow {
  private mesh: THREE.InstancedMesh;
  private base: { x: number; z: number; life: number; speed: number; size: number; wobble: number; phase: number }[] = [];

  constructor(scene: THREE.Scene, cfg: Atmosphere['bubbles']) {
    super();
    const mat = new THREE.MeshBasicMaterial({ color: cfg.color, transparent: true, opacity: cfg.opacity, depthWrite: false, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), mat, cfg.count);
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    const rand = rng(9091);
    for (let i = 0; i < cfg.count; i++) {
      this.base.push({
        x: (rand() * 2 - 1) * cfg.radius,
        z: (rand() * 2 - 1) * cfg.radius,
        life: rand(),
        speed: 0.6 + rand() * 0.8,
        size: cfg.size[0] + rand() * (cfg.size[1] - cfg.size[0]),
        wobble: 0.15 + rand() * 0.3,
        phase: rand() * 10,
      });
    }
  }

  update(dt: number, cfg: Atmosphere['bubbles'], focus: THREE.Vector3): void {
    this.t += dt;
    const span = cfg.radius * 2;
    const mat = this.mesh.material as THREE.MeshBasicMaterial;
    mat.color.set(cfg.color);
    mat.opacity = cfg.opacity;
    const n = Math.min(cfg.count, this.base.length);
    this.mesh.count = n;
    this.q.identity();
    for (let i = 0; i < n; i++) {
      const b = this.base[i]!;
      const life = (b.life + (this.t * cfg.rise * b.speed) / cfg.maxHeight) % 1;
      const wrap = (v: number, f: number): number => ((((v - f + cfg.radius) % span) + span) % span) - cfg.radius + f;
      const x = wrap(b.x, focus.x) + Math.sin(this.t * 0.9 + b.phase) * b.wobble;
      const z = wrap(b.z, focus.z) + Math.cos(this.t * 0.7 + b.phase) * b.wobble;
      const edge = 1 - THREE.MathUtils.smoothstep(Math.max(Math.abs(x - focus.x), Math.abs(z - focus.z)), cfg.radius * 0.7, cfg.radius);
      // grows from nothing, hangs, thins away at the top
      const body = Math.sin(Math.PI * life) ** 0.6;
      this.p.set(x, 0.1 + life * cfg.maxHeight, z);
      this.s.setScalar(b.size * body * edge);
      this.mesh.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
