// A code skeleton for a germ's GLB mesh. Tripo's germs are single static meshes; this skins the mesh to a spine chain (weights by
// position along its length), builds the parts the silhouette needs on it (mandibles, a mouth, a tail, tentacles) and turns the
// keyframes in the character's `glb.rig.clips` into AnimationClips that ClipPlayer plays like any skinned GLB's.
// Everything is worked out once per mesh + rig (`prepare`): the baked geometry, the skin weights, the bone layout and the clips
// are shared by every germ of that kind; each germ only gets its own bones, materials and meshes (`assemble`).
// Units: the baked body is centred on its origin, its longest side is 1 and it faces +Z, so rig sizes are fractions of the body.
// Bones are named `rig_*` (never a bare `tail_N`, which Animator's procedural wiggle would also grab).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { GlbDef, RigClipDef, RigDef } from '../../core/content/schema';
import { applyGlbLook } from './GlbMaterial';

type Group = 'root' | 'spine' | 'lobes' | 'piece' | 'jaw' | 'mouth' | 'tail' | 'tentacles';
type Look = NonNullable<GlbDef['material']>;
type Vec3 = [number, number, number];

const DEG = Math.PI / 180;
const FPS = 30;
const UP = new THREE.Vector3(0, 1, 0);

/** One bone of the layout. Skinned bones are in the skeleton; the others (mandibles, mouth) are plain nodes that carry rigid meshes. */
interface BoneDesc {
  name: string;
  parent: string | null;
  pos: THREE.Vector3;
  quat: THREE.Quaternion;
  skinned: boolean;
}

/** The bones one group's clip tracks drive: a list of chains (tentacle 0, 1, ...), each a list of bone names from the base out. */
interface Chain {
  names: string[];
  base: THREE.Quaternion[];
}

interface Prepared {
  /** one per mesh of the source: the baked geometry, skinned to the spine */
  bodies: THREE.BufferGeometry[];
  bones: BoneDesc[];
  groups: Record<Group, Chain[]>;
  /** tail + tentacles in one geometry, skinned to their chains */
  flesh: THREE.BufferGeometry | null;
  mandibles: THREE.BufferGeometry[];
  mouth: { hole: THREE.BufferGeometry; lip: THREE.BufferGeometry } | null;
  clips: THREE.AnimationClip[];
}

const prepared = new WeakMap<THREE.Object3D, Map<string, Prepared>>();

/** The sizes that decide the geometry; the clips are cached with it (a clip edit means a reload, like any GLB). */
const rigKey = (rig: RigDef, yaw: number): string => JSON.stringify([rig, yaw]);

// --- skinning -------------------------------------------------------------------------------------------------

/** Linear blend between the two joints a position falls between (`joints` ascending along the axis). */
function blend(u: number, n: number): [number, number, number] {
  const i0 = Math.min(Math.max(Math.floor(u), 0), n - 2);
  const f = Math.min(Math.max(u - i0, 0), 1);
  return [i0, i0 + 1, f];
}

/** `weightsFor(i)`: up to four bones (global indices) and their weights for vertex i. */
function addSkin(geo: THREE.BufferGeometry, weightsFor: (i: number) => [number[], number[]]): void {
  const n = geo.getAttribute('position').count;
  const idx = new Uint16Array(n * 4);
  const wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const [b, w] = weightsFor(i);
    idx.set(b, i * 4);
    wt.set(w, i * 4);
  }
  geo.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(wt, 4));
}

/** A copy of `src` with plain float attributes (Tripo's are quantized: normalized ints that setXYZ would round). */
function floatCopy(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv'] as const) {
    const a = src.getAttribute(name);
    if (!a) continue;
    const out = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < a.itemSize; k++) out[i * a.itemSize + k] = k === 0 ? a.getX(i) : k === 1 ? a.getY(i) : a.getZ(i);
    g.setAttribute(name, new THREE.BufferAttribute(out, a.itemSize));
  }
  if (src.index) g.setIndex(Array.from(src.index.array as ArrayLike<number>));
  return g;
}

// --- tubes ----------------------------------------------------------------------------------------------------

/** A tapered tube along +Z from the origin, closed at the tip. `bend` pushes the middle sideways (-X); `s` is each vertex's 0..1 place along it. */
function tube(len: number, radius: (s: number) => number, bend = 0, rings = 10, radial = 8): { geo: THREE.BufferGeometry; s: number[] } {
  const pos: number[] = [];
  const s: number[] = [];
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = radius(t);
    for (let k = 0; k < radial; k++) {
      const a = (k / radial) * Math.PI * 2;
      pos.push(Math.cos(a) * r - bend * len * t * t, Math.sin(a) * r, t * len);
      s.push(t);
    }
  }
  pos.push(-bend * len, 0, len * 1.02); // the tip
  s.push(1);
  const tip = (rings + 1) * radial;
  const index: number[] = [];
  for (let i = 0; i < rings; i++)
    for (let k = 0; k < radial; k++) {
      const a = i * radial + k;
      const b = i * radial + ((k + 1) % radial);
      index.push(a, a + radial, b, b, a + radial, b + radial);
    }
  for (let k = 0; k < radial; k++) index.push(rings * radial + k, tip, rings * radial + ((k + 1) % radial));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return { geo, s };
}

/** A frame whose +Z points along `dir` and +Y is as close to up as it can be. */
function frame(dir: THREE.Vector3): THREE.Quaternion {
  const z = dir.clone().normalize();
  let x = new THREE.Vector3().crossVectors(UP, z);
  if (x.lengthSq() < 1e-6) x = new THREE.Vector3(1, 0, 0);
  x.normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
}

// --- keyframes -> clips ---------------------------------------------------------------------------------------

/** Smooth through the keys without overshooting them (a snap shut must not rebound past closed). */
function sampleKeys(keys: number[][], tau: number, loop: boolean, dur: number): number[] {
  const n = keys.length;
  const cols = 7;
  const at = (i: number): { t: number; v: number[] } => {
    let j = i;
    let shift = 0;
    if (loop) {
      // the first key repeats at `dur`, so wrap the index and carry the time
      const m = n - 1;
      shift = Math.floor(i / m) * dur;
      j = ((i % m) + m) % m;
    } else j = Math.min(Math.max(i, 0), n - 1);
    const k = keys[j]!;
    return { t: k[0]! + shift, v: Array.from({ length: cols - 1 }, (_, c) => k[c + 1] ?? (c >= 3 ? 1 : 0)) };
  };
  let t = tau;
  if (loop) t = ((t % dur) + dur) % dur;
  else t = Math.min(Math.max(t, keys[0]![0]!), keys[n - 1]![0]!);
  let i = 0;
  const last = loop ? n - 1 : n - 2;
  while (i < last && keys[i + 1]![0]! <= t) i++;
  const a = at(i);
  const b = at(i + 1);
  const dt = Math.max(1e-6, b.t - a.t);
  const u = Math.min(1, Math.max(0, (t - a.t) / dt));
  const prev = at(i - 1);
  const next = at(i + 2);
  const out: number[] = [];
  for (let c = 0; c < cols - 1; c++) {
    const slope = (p: { t: number; v: number[] }, q: { t: number; v: number[] }) => (q.v[c]! - p.v[c]!) / Math.max(1e-6, q.t - p.t);
    const d = slope(a, b);
    const tangent = (lo: { t: number; v: number[] }, hi: { t: number; v: number[] }) => {
      const dl = slope(lo, hi);
      if (dl * d <= 0) return 0; // also the clamped ends of a one-shot, where lo and hi are the same key
      const m = (dl + d) / 2;
      return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.min(Math.abs(dl), Math.abs(d)));
    };
    const ma = tangent(prev, a);
    const mb = tangent(b, next);
    const u2 = u * u;
    const u3 = u2 * u;
    out.push((2 * u3 - 3 * u2 + 1) * a.v[c]! + (u3 - 2 * u2 + u) * dt * ma + (-2 * u3 + 3 * u2) * b.v[c]! + (u3 - u2) * dt * mb);
  }
  return out;
}

function buildClip(name: string, def: RigClipDef, groups: Record<Group, Chain[]>): THREE.AnimationClip {
  const tracks: THREE.KeyframeTrack[] = [];
  const frames = Math.max(2, Math.round(def.duration * FPS) + 1);
  const times = Float32Array.from({ length: frames }, (_, k) => Math.min(def.duration, k / FPS));
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const [group, track] of Object.entries(def.tracks) as [Group, NonNullable<RigClipDef['tracks'][Group]>][]) {
    const withScale = track.keys.some((k) => k.length > 4);
    groups[group].forEach((chain, c) => {
      chain.names.forEach((bone, b) => {
        const gain = Math.pow(track.gain, b);
        const shift = track.lag * b + track.phase * c * def.duration;
        const rot = new Float32Array(frames * 4);
        const scl = new Float32Array(frames * 3);
        for (let k = 0; k < frames; k++) {
          const v = sampleKeys(track.keys, times[k]! - shift, def.loop, def.duration);
          const flip = track.mirror && c % 2 === 1 ? -1 : 1;
          e.set(v[0]! * gain * DEG, v[1]! * gain * DEG * flip, v[2]! * gain * DEG * flip, 'YXZ');
          q.copy(chain.base[b]!).multiply(new THREE.Quaternion().setFromEuler(e));
          q.toArray(rot, k * 4);
          scl.set([1 + (v[3]! - 1) * gain, 1 + (v[4]! - 1) * gain, 1 + (v[5]! - 1) * gain], k * 3);
        }
        tracks.push(new THREE.QuaternionKeyframeTrack(`${bone}.quaternion`, times, rot));
        if (withScale) tracks.push(new THREE.VectorKeyframeTrack(`${bone}.scale`, times, scl));
      });
    });
  }
  return new THREE.AnimationClip(name, def.duration, tracks);
}

// --- preparing a mesh + rig -----------------------------------------------------------------------------------

/** The point where a ray from outside, aimed at the body's centre along `-dir`, first meets the body; `normal` is the surface's there. */
function surface(bodies: THREE.BufferGeometry[], dir: THREE.Vector3): { point: THREE.Vector3; normal: THREE.Vector3 } {
  const d = dir.clone().normalize();
  const ray = new THREE.Raycaster(d.clone().multiplyScalar(3), d.clone().negate(), 0, 6);
  ray.near = 0;
  let best: THREE.Intersection | undefined;
  for (const g of bodies) {
    const hit = ray.intersectObject(new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), false)[0];
    if (hit && (!best || hit.distance < best.distance)) best = hit;
  }
  if (!best) return { point: d.clone().multiplyScalar(0.4), normal: d };
  return { point: best.point.clone(), normal: best.face ? best.face.normal.clone().normalize() : d };
}

/** Bakes the source meshes into the body frame, skins them to the spine, lays out the bones and builds the appendages' geometry and the clips. */
function prepare(scene: THREE.Object3D, size: THREE.Vector3, center: THREE.Vector3, glb: GlbDef, rig: RigDef): Prepared {
  scene.updateMatrixWorld(true);
  const yaw = new THREE.Matrix4().makeRotationY(THREE.MathUtils.degToRad(glb.yaw));
  const longest = Math.max(size.x, size.y, size.z, 1e-6);
  const toBody = new THREE.Matrix4()
    .makeScale(1 / longest, 1 / longest, 1 / longest)
    .multiply(new THREE.Matrix4().makeTranslation(...center.clone().applyMatrix4(yaw).negate().toArray()))
    .multiply(yaw);
  const bodies: THREE.BufferGeometry[] = [];
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const g = floatCopy(o.geometry);
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toBody, o.matrixWorld));
    g.computeBoundingBox();
    bodies.push(g);
  });
  const box = new THREE.Box3();
  for (const g of bodies) box.union(g.boundingBox!);

  const bones: BoneDesc[] = [];
  const groups: Record<Group, Chain[]> = { root: [], spine: [], lobes: [], piece: [], jaw: [], mouth: [], tail: [], tentacles: [] };
  const identity = new THREE.Quaternion();
  const add = (d: BoneDesc) => bones.push(d);
  const root: BoneDesc = { name: 'rig_root', parent: null, pos: new THREE.Vector3(), quat: identity.clone(), skinned: true };
  add(root);
  groups.root.push({ names: [root.name], base: [identity.clone()] });

  // The spine: joints evenly from just inside the tail end to just inside the head end.
  const n = rig.spine;
  const z0 = box.min.z + (box.max.z - box.min.z) * 0.12;
  const z1 = box.max.z - (box.max.z - box.min.z) * 0.12;
  const step = (z1 - z0) / (n - 1);
  const spine: Chain = { names: [], base: [] };
  for (let i = 0; i < n; i++) {
    const name = `rig_spine_${i}`;
    add({ name, parent: i === 0 ? root.name : `rig_spine_${i - 1}`, pos: new THREE.Vector3(0, 0, i === 0 ? z0 : step), quat: identity.clone(), skinned: true });
    spine.names.push(name);
    spine.base.push(identity.clone());
  }
  groups.spine.push(spine);
  const skinnedIndex = (name: string) => bones.filter((b) => b.skinned).findIndex((b) => b.name === name);
  const spineIndex = (i: number) => 1 + i; // root is bone 0
  const world = new Map<string, THREE.Vector3>(); // bone rest positions in the body frame (rest rotations along a chain are identity)
  world.set(root.name, new THREE.Vector3());
  for (const b of bones) if (b.parent) world.set(b.name, world.get(b.parent)!.clone().add(b.pos));

  // Side lobes: a bone each side, pivoting where the lobe starts, hung on the spine joint nearest its middle.
  const lobeBones: number[] = [];
  if (rig.lobes) {
    const { from, to } = rig.lobes;
    for (const side of [1, -1]) {
      const c = new THREE.Vector3();
      let count = 0;
      for (const g of bodies) {
        const p = g.getAttribute('position');
        for (let i = 0; i < p.count; i++)
          if (side * p.getX(i) > to) {
            c.add(new THREE.Vector3(p.getX(i), p.getY(i), p.getZ(i)));
            count++;
          }
      }
      if (count === 0) continue;
      c.divideScalar(count);
      const near = Math.min(n - 1, Math.max(0, Math.round((c.z - z0) / step)));
      const parent = spine.names[near]!;
      const name = `rig_lobe_${side === 1 ? 0 : 1}`;
      const pivot = new THREE.Vector3(side * from, rig.lobes.pivot?.[0] ?? c.y, rig.lobes.pivot?.[1] ?? c.z);
      add({ name, parent, pos: pivot.clone().sub(world.get(parent)!), quat: identity.clone(), skinned: true });
      world.set(name, pivot);
      groups.lobes.push({ names: [name], base: [identity.clone()] });
      lobeBones.push(skinnedIndex(name));
    }
  }
  // A piece (mortar, shell): one bone hung on the spine joint nearest its pivot; the far side of a plane follows it.
  let pieceBone = -1;
  let pieceWeight = (_x: number, _y: number, _z: number): number => 0;
  if (rig.piece) {
    const { point, normal, feather, pivot } = rig.piece;
    const pn = new THREE.Vector3(...normal).normalize();
    const pp = new THREE.Vector3(...point);
    const at = new THREE.Vector3(...pivot);
    const parent = spine.names[Math.min(n - 1, Math.max(0, Math.round((at.z - z0) / step)))]!;
    add({ name: 'rig_piece', parent, pos: at.clone().sub(world.get(parent)!), quat: identity.clone(), skinned: true });
    world.set('rig_piece', at);
    groups.piece.push({ names: ['rig_piece'], base: [identity.clone()] });
    pieceBone = skinnedIndex('rig_piece');
    const v = new THREE.Vector3();
    pieceWeight = (x, y, z) => {
      const t = Math.min(1, Math.max(0, (v.set(x, y, z).sub(pp).dot(pn) / feather + 1) / 2));
      return t * t * (3 - 2 * t);
    };
  }
  for (const g of bodies) {
    const p = g.getAttribute('position');
    addSkin(g, (i) => {
      const [a, b, f] = blend((p.getZ(i) - z0) / step, n);
      const x = p.getX(i);
      const lobe = rig.lobes && lobeBones.length === 2 ? lobeBones[x >= 0 ? 0 : 1]! : -1;
      const wl = lobe < 0 ? 0 : Math.min(1, Math.max(0, (Math.abs(x) - rig.lobes!.from) / Math.max(1e-6, rig.lobes!.to - rig.lobes!.from)));
      const sm = wl * wl * (3 - 2 * wl);
      const wp = pieceBone < 0 ? 0 : pieceWeight(x, p.getY(i), p.getZ(i)); // the piece wins over a lobe where they meet
      const k = 1 - wp;
      return [[spineIndex(a), spineIndex(b), Math.max(lobe, 0), Math.max(pieceBone, 0)], [(1 - f) * (1 - sm) * k, f * (1 - sm) * k, sm * k, wp]];
    });
  }
  const head = spine.names[n - 1]!;

  const fleshParts: THREE.BufferGeometry[] = [];

  /** A chain of `count` bones along `dir` from the surface point `at`, with a tube skinned to it. */
  const chain = (prefix: string, parent: string, at: THREE.Vector3, dir: THREE.Vector3, count: number, len: number, radius: (s: number) => number): Chain => {
    const q = frame(dir);
    const names: string[] = [];
    const seg = len / count;
    const parentPos = world.get(parent)!;
    for (let i = 0; i < count; i++) {
      const name = `${prefix}_${i}`;
      const pos = i === 0 ? at.clone().sub(parentPos) : new THREE.Vector3(0, 0, seg);
      add({ name, parent: i === 0 ? parent : `${prefix}_${i - 1}`, pos, quat: i === 0 ? q.clone() : identity.clone(), skinned: true });
      world.set(name, i === 0 ? at.clone() : world.get(`${prefix}_${i - 1}`)!.clone().add(new THREE.Vector3(0, 0, seg).applyQuaternion(q)));
      names.push(name);
    }
    const { geo, s } = tube(len, radius);
    addSkin(geo, (i) => {
      const [a, b, f] = blend((s[i]! * len) / seg, count);
      return [[skinnedIndex(names[a]!), skinnedIndex(names[b]!), 0, 0], [1 - f, f, 0, 0]];
    });
    geo.applyMatrix4(new THREE.Matrix4().compose(at, q, new THREE.Vector3(1, 1, 1)));
    fleshParts.push(geo);
    return { names, base: names.map((_, i) => (i === 0 ? q.clone() : identity.clone())) };
  };

  if (rig.tail) {
    const t = rig.tail;
    const dir = new THREE.Vector3(...t.dir);
    const at = surface(bodies, dir).point.addScaledVector(dir.clone().normalize(), -t.width);
    groups.tail.push(chain('rig_tail', spine.names[0]!, at, dir, t.bones, t.length, (s) => t.width * (1 - 0.8 * s) + t.width * 0.35 * Math.exp(-s * 18)));
  }
  if (rig.tentacles) {
    const t = rig.tentacles;
    for (let c = 0; c < t.count; c++) {
      const yawA = t.count === 1 ? 0 : (c / (t.count - 1) - 0.5) * t.arc * DEG;
      const p = t.pitch * DEG;
      const dir = new THREE.Vector3(Math.sin(yawA) * Math.cos(p), Math.sin(p), Math.cos(yawA) * Math.cos(p));
      const at = surface(bodies, dir).point.addScaledVector(dir, -t.width * 0.8);
      // a bulb at the tip reads as a sucker/feeler from above
      groups.tentacles.push(chain(`rig_tentacle_${c}`, head, at, dir, t.bones, t.length, (s) => t.width * (1 - 0.65 * s) + t.width * 0.7 * Math.min(1, Math.max(0, (s - 0.75) / 0.2))));
    }
  }
    const flesh = fleshParts.length ? mergeGeometries(fleshParts) : null;
  fleshParts.forEach((g) => g.dispose());

  // Rigid parts hang on plain nodes at the head.
  const mandibles: THREE.BufferGeometry[] = [];
  if (rig.jaw) {
    const j = rig.jaw;
    for (let c = 0; c < 2; c++) {
      const dir = new THREE.Vector3(j.dir[0] * (c === 0 ? 1 : -1), j.dir[1], j.dir[2]);
      const at = surface(bodies, dir).point.addScaledVector(dir.clone().normalize(), -j.width);
      const q = frame(dir);
      const name = `rig_jaw_${c}`;
      add({ name, parent: head, pos: at.clone().sub(world.get(head)!), quat: q, skinned: false });
      groups.jaw.push({ names: [name], base: [q] });
      // curls inward: local -X is outward for the c = 0 side, so the other side bends the opposite way
      mandibles.push(tube(j.length, (s) => j.width * (1 - 0.9 * s) * (0.85 + 0.15 * Math.sin(s * Math.PI)), c === 0 ? 0.35 : -0.35, 12, 8).geo);
    }
  }
  let mouth: Prepared['mouth'] = null;
  if (rig.mouth) {
    const m = rig.mouth;
    const dir = new THREE.Vector3(...m.dir);
    const { point, normal } = surface(bodies, dir);
    const q = frame(normal);
    add({ name: 'rig_mouth', parent: head, pos: point.clone().sub(world.get(head)!).addScaledVector(normal, -m.size * 0.08), quat: q, skinned: false });
    groups.mouth.push({ names: ['rig_mouth'], base: [q] });
    const hole = new THREE.SphereGeometry(m.size, 16, 10);
    hole.scale(1, 0.8, 0.45);
    mouth = { hole, lip: new THREE.TorusGeometry(m.size * 1.02, m.size * 0.28, 8, 20) };
  }

  const clips = Object.entries(rig.clips).map(([name, def]) => buildClip(name, def, groups));
  return { bodies, bones, groups, flesh, mandibles, mouth, clips };
}

// --- assembling one germ --------------------------------------------------------------------------------------

const lighten = (color: string, t: number) => '#' + new THREE.Color(color).lerp(new THREE.Color(t < 0 ? '#000000' : '#ffffff'), Math.abs(t)).getHexString();

/**
 * Replaces the meshes under `inner` (a clone of the GLB scene, whose materials are already this germ's own) with skinned copies
 * and adds the appendages. `inner` stays at the origin with no scale, so the skeleton's rest pose is the bind pose.
 * Returns the clips for ClipPlayer; they animate bones under `inner`.
 */
export function rigBody(inner: THREE.Object3D, source: { scene: THREE.Object3D; size: THREE.Vector3; center: THREE.Vector3 }, glb: GlbDef, color: string): THREE.AnimationClip[] {
  const rig = glb.rig!;
  let byKey = prepared.get(source.scene);
  if (!byKey) prepared.set(source.scene, (byKey = new Map()));
  const key = rigKey(rig, glb.yaw);
  let prep = byKey.get(key);
  if (!prep) byKey.set(key, (prep = prepare(source.scene, source.size, source.center, glb, rig)));

  const meshes: THREE.Mesh[] = [];
  inner.traverse((o) => o instanceof THREE.Mesh && meshes.push(o));
  const nodes = new Map<string, THREE.Object3D>();
  const skinned: THREE.Bone[] = [];
  for (const d of prep.bones) {
    const node = d.skinned ? new THREE.Bone() : new THREE.Group();
    node.name = d.name;
    node.position.copy(d.pos);
    node.quaternion.copy(d.quat);
    (d.parent ? nodes.get(d.parent)! : inner).add(node);
    nodes.set(d.name, node);
    if (d.skinned) skinned.push(node as THREE.Bone);
  }
  inner.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(skinned);

  const look: Look | undefined = glb.material && { ...glb.material, core: undefined };
  const fleshMat = (c: string, rough = 0.5) => {
    const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: rough });
    if (look) applyGlbLook(m, look, c);
    return m;
  };
  const noJelly = <T extends THREE.Object3D>(o: T): T => {
    o.userData.noJelly = true;
    return o;
  };

  // the body: the source's own meshes (their materials) in place
  meshes.forEach((m, i) => {
    const sk = new THREE.SkinnedMesh(prep!.bodies[i]!, m.material);
    sk.name = m.name;
    sk.frustumCulled = false; // the bind-pose bounds are not where the bones put it
    prep!.bodies[i]!.userData.shared = true;
    m.parent!.add(sk);
    m.removeFromParent();
    sk.bind(skeleton, sk.matrixWorld);
  });
  if (prep.flesh) {
    prep.flesh.userData.shared = true;
    const f = noJelly(new THREE.SkinnedMesh(prep.flesh, fleshMat(rig.tail?.color ?? rig.tentacles?.color ?? lighten(color, 0.2))));
    f.name = 'rig_flesh';
    f.frustumCulled = false;
    inner.add(f);
    f.bind(skeleton, f.matrixWorld);
  }
  const hard = rig.jaw?.color ?? lighten(color, 0.55);
  prep.mandibles.forEach((g, c) => {
    g.userData.shared = true;
    nodes.get(`rig_jaw_${c}`)!.add(noJelly(new THREE.Mesh(g, fleshMat(hard, 0.35))));
  });
  if (prep.mouth && rig.mouth) {
    prep.mouth.hole.userData.shared = true;
    prep.mouth.lip.userData.shared = true;
    const holder = nodes.get('rig_mouth')!;
    holder.add(noJelly(new THREE.Mesh(prep.mouth.hole, new THREE.MeshStandardMaterial({ color: rig.mouth.color ?? '#1a0a24', roughness: 0.9 }))));
    holder.add(noJelly(new THREE.Mesh(prep.mouth.lip, fleshMat(rig.mouth.lip ?? lighten(color, 0.35), 0.45))));
  }
  return prep.clips;
}

/** The bone layout of a rig, for tests: names in skeleton order, then the plain nodes. */
export function rigBoneNames(inner: THREE.Object3D): string[] {
  const out: string[] = [];
  inner.traverse((o) => o.name.startsWith('rig_') && o.name !== 'rig_flesh' && out.push(o.name));
  return out;
}
