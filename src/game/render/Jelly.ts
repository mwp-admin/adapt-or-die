// A soft body, drawn by deforming its vertices (data/tuning/anim.json `jelly`). The body keeps its GLB and its materials; each
// material gets a few lines in its vertex shader and a set of uniforms that JellyState fills every frame from what the body is
// doing: breathing, a wobble that grows with height, a trail behind the velocity, a swelling shiver for a wind-up, a squish
// along a hit, and a sway for the parts that stick out. Everything is worked out in the body's own frame (x right, y up, z
// forward, in radii), so the same numbers fit any model: the matrices carry it to and from the mesh.
import * as THREE from 'three';
import type { JellyTuning } from '../../core/content/schema';
import { type Pose, Spring } from './animPose';

/** What the deform reads each frame. */
export interface JellyFrame {
  /** velocity in the body's frame, in units of its move speed */
  lx: number;
  lz: number;
}

const TAU = Math.PI * 2;

/** The shared uniforms of one body: every material of the body points at these. */
interface Shared {
  jBreath: THREE.IUniform<number>;
  /** amount, phase x, phase z, wave */
  jWob: THREE.IUniform<THREE.Vector4>;
  jDrag: THREE.IUniform<THREE.Vector2>;
  /** direction x, z, stretch */
  jMove: THREE.IUniform<THREE.Vector3>;
  /** swell, shiver amount, shiver time, shiver freq */
  jTell: THREE.IUniform<THREE.Vector4>;
  jHit: THREE.IUniform<THREE.Vector2>;
  jSquish: THREE.IUniform<number>;
  /** amount, phase, from, to */
  jSway: THREE.IUniform<THREE.Vector4>;
  jAround: THREE.IUniform<number>;
}

const VERT_HEAD = /* glsl */ `
uniform mat4 jToBody;
uniform mat4 jFromBody;
uniform vec4 jBox;
uniform float jBreath;
uniform vec4 jWob;
uniform vec2 jDrag;
uniform vec3 jMove;
uniform vec4 jTell;
uniform vec2 jHit;
uniform float jSquish;
uniform vec4 jSway;
uniform float jAround;
`;

const VERT_BODY = /* glsl */ `
{
  vec3 pb = (jToBody * vec4(transformed, 1.0)).xyz;
  float R = jBox.w;
  float h = clamp((pb.y - jBox.x) / jBox.y, 0.0, 1.0);
  vec2 q = pb.xz / R;
  float reach = length(pb.xz) / jBox.z;
  float belly = sin(3.14159265 * h);
  vec2 dq = vec2(0.0);
  float dy = 0.0;
  // breathing: the belly swells and the body gives a little in height
  dq += q * jBreath * belly;
  dy += jBreath * (h - 0.5) * 0.6;
  // wobble: the top lags behind the feet, out of phase in x and z
  dq += jWob.x * h * h * vec2(sin(jWob.y - jWob.w * h), cos(jWob.z - jWob.w * h));
  // moving: the top trails the velocity; the body stretches along it
  dq -= jDrag * h;
  vec2 dir = jMove.xy;
  vec2 side = vec2(-dir.y, dir.x);
  dq += dir * dot(q, dir) * jMove.z - side * dot(q, side) * jMove.z * 0.5;
  // wind-up: swells, then shivers along the surface normal
  dq += q * jTell.x * (0.45 + 0.55 * belly);
  dy += jTell.x * 0.25 * belly;
  vec3 nb = normalize(mat3(jToBody) * objectNormal);
  float shiv = sin(dot(pb, vec3(31.0, 17.0, 23.0)) / R * jTell.w + jTell.z) * sin(dot(pb, vec3(-19.0, 29.0, 13.0)) / R * jTell.w - jTell.z * 1.3);
  dq += nb.xz * shiv * jTell.y;
  dy += nb.y * shiv * jTell.y;
  // a hit: shoved along the blow, flattened along it and bulging across it
  dq += jHit * (0.3 + 0.7 * h);
  float hm = length(jHit);
  if (hm > 1e-4) {
    vec2 ha = jHit / hm;
    vec2 hs = vec2(-ha.y, ha.x);
    dq += (-ha * dot(q, ha) + hs * dot(q, hs) * 0.5) * min(hm, 1.0) * jSquish;
  }
  // thin parts wave about: the further out, the more
  float far = smoothstep(jSway.z, jSway.w, reach);
  far *= far;
  vec2 rd = q / max(length(q), 1e-3);
  vec2 td = vec2(-rd.y, rd.x);
  float ph = jSway.y + atan(q.y, q.x) * jAround + h * 2.0;
  dq += (rd * sin(ph) + td * cos(ph * 0.8) * 0.6) * far * jSway.x;
  dy += sin(ph * 1.3 + 1.0) * far * jSway.x * 0.6;
  transformed += mat3(jFromBody) * (vec3(dq.x, dy, dq.y) * R);
}
`;

/** Adds the deform to `mat`'s vertex shader, after whatever `onBeforeCompile` it already has (the rim). */
function patch(mat: THREE.Material, shared: Shared, own: { jToBody: THREE.IUniform; jFromBody: THREE.IUniform; jBox: THREE.IUniform }): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, shared, own);
    shader.vertexShader = VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VERT_BODY);
  };
  mat.customProgramCacheKey = () => prevKey() + ' jelly';
  mat.needsUpdate = true;
}

export class JellyState {
  private t: number;
  private seed: number;
  private readonly drag = [new Spring(), new Spring()];
  private readonly shared: Shared = {
    jBreath: { value: 0 },
    jWob: { value: new THREE.Vector4() },
    jDrag: { value: new THREE.Vector2() },
    jMove: { value: new THREE.Vector3(0, 1, 0) },
    jTell: { value: new THREE.Vector4(0, 0, 0, 1) },
    jHit: { value: new THREE.Vector2() },
    jSquish: { value: 0 },
    jSway: { value: new THREE.Vector4(0, 0, 0, 1) },
    jAround: { value: 2 },
  };
  private readonly dir = new THREE.Vector2(0, 1);
  /** how many materials carry the deform (tests) */
  patched = 0;
  /** the tuning of the last update (tests) */
  last: JellyTuning | null = null;

  /** `seed` 0..1 offsets the phases so a crowd does not move in step */
  constructor(seed: number) {
    this.seed = seed;
    this.t = seed * 13;
  }

  /** A fresh soft body with a new `seed`: the springs at rest, the phases moved (a pooled body going back into play). */
  reset(seed: number): void {
    this.seed = seed;
    this.t = seed * 13;
    for (const d of this.drag) d.x = d.v = 0;
    this.dir.set(0, 1);
  }

  /**
   * Deforms every mesh under `cell`. `frame` is the group the body's own frame belongs to (feet at its origin, +Z forward);
   * `radius` is the body radius. Call once the body is built and sits in `frame` with the matrices up to date.
   */
  bind(cell: THREE.Object3D, frame: THREE.Object3D, radius: number): void {
    frame.updateWorldMatrix(true, true);
    const toFrame = new THREE.Matrix4().copy(frame.matrixWorld).invert();
    const box = new THREE.Box3();
    const tmp = new THREE.Box3();
    const meshes: THREE.Mesh[] = [];
    cell.traverse((o) => {
      if (!(o instanceof THREE.Mesh) || o.userData.noJelly) return; // a rig's appendages move by their bones, not by the soft body
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      box.union(tmp.copy(o.geometry.boundingBox!).applyMatrix4(new THREE.Matrix4().multiplyMatrices(toFrame, o.matrixWorld)));
      meshes.push(o);
    });
    const reach = Math.max(1e-3, Math.max(-box.min.x, box.max.x, -box.min.z, box.max.z));
    const bbox = new THREE.Vector4(box.min.y, Math.max(1e-3, box.max.y - box.min.y), reach, radius);
    for (const m of meshes) {
      const into = new THREE.Matrix4().multiplyMatrices(toFrame, m.matrixWorld);
      const own = {
        jToBody: { value: into },
        jFromBody: { value: into.clone().invert() },
        jBox: { value: bbox },
      };
      for (const mat of Array.isArray(m.material) ? m.material : [m.material]) {
        patch(mat, this.shared, own);
        this.patched++;
      }
    }
  }

  step(dt: number, cfg: JellyTuning, frame: JellyFrame, pose: Pose): void {
    this.t += dt;
    this.last = cfg;
    const speed = Math.min(1.5, Math.hypot(frame.lx, frame.lz));
    const calm = 1 - 0.7 * Math.min(1, speed);
    const ph = this.seed * TAU;
    const sh = this.shared;

    sh.jBreath.value = cfg.breath.amount * calm * Math.sin(TAU * cfg.breath.hz * this.t + ph);
    sh.jWob.value.set(cfg.wobble.amount * calm, TAU * cfg.wobble.hz * this.t + ph * 1.7, TAU * cfg.wobble.hz * 1.31 * this.t + ph * 0.6 + 1.3, cfg.wobble.wave);

    this.drag[0]!.step(dt, frame.lx, cfg.move.spring);
    this.drag[1]!.step(dt, frame.lz, cfg.move.spring);
    // the top trails by what the spring has not caught up with: starting throws it back, stopping swings it forward, and it overshoots
    sh.jDrag.value.set((frame.lx - this.drag[0]!.x + 0.25 * frame.lx) * cfg.move.drag, (frame.lz - this.drag[1]!.x + 0.25 * frame.lz) * cfg.move.drag);
    if (speed > 0.05) this.dir.set(frame.lx, frame.lz).normalize();
    sh.jMove.value.set(this.dir.x, this.dir.y, Math.min(1, speed) * cfg.move.stretch);

    const shiverK = Math.max(0, (pose.tell - cfg.tell.from) / Math.max(1e-3, 1 - cfg.tell.from));
    sh.jTell.value.set(
      cfg.tell.swell * pose.tell,
      cfg.tell.shiver.amount * shiverK,
      TAU * cfg.tell.shiver.hz * this.t,
      cfg.tell.shiver.freq,
    );

    sh.jHit.value.set(pose.hitX * cfg.hit.shear, pose.hitZ * cfg.hit.shear);
    sh.jSquish.value = cfg.hit.squish;

    const boost = 1 + cfg.sway.moveBoost * Math.min(1, speed);
    sh.jSway.value.set(cfg.sway.amount * boost, TAU * cfg.sway.hz * boost * this.t + ph, cfg.sway.from, cfg.sway.to);
    sh.jAround.value = cfg.sway.around;
  }

  /** the uniforms (tests, debug) */
  get uniforms(): Readonly<Shared> {
    return this.shared;
  }
}
