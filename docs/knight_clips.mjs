// Usage (needs @gltf-transform/{core,extensions,functions}, meshoptimizer, three): BASE=<the knight file with its 8 service clips> node knight_clips.mjs [out.glb]
// adds keyframed clips to the knight's existing Meshy skeleton (no new rig, no new mesh).
// Input: $BASE (the knight file with its 8 service clips). Output: the same file + the clips authored in knight_poses.mjs.
// A pose is a list of WORLD-space (character-space: +x = the knight's left, +y up, +z forward) euler deltas in degrees, applied
// on top of the idle pose from the top of the hierarchy down, so a child's delta rides on its parent's. `hips: [dx,dy,dz]` moves the
// hips (cm). Between keys the pose eases; the file gets rotation tracks for every bone plus hips translation, sampled at 30 fps.
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, dedup, resample, meshopt } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import * as THREE from 'three';
import { CLIPS } from './knight_poses.mjs';

await MeshoptDecoder.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(process.env.BASE ?? 'knight_base.glb');
const root = doc.getRoot();
const skin = root.listSkins()[0];
const joints = skin.listJoints();
const byName = new Map(joints.map((j) => [j.getName(), j]));
const parentOf = new Map();
for (const j of joints) for (const c of j.listChildren()) if (byName.has(c.getName())) parentOf.set(c.getName(), j.getName());
const order = []; // parents before children
const seen = new Set();
const visit = (n) => { if (seen.has(n)) return; if (parentOf.has(n)) visit(parentOf.get(n)); seen.add(n); order.push(n); };
for (const j of joints) visit(j.getName());

// the idle pose at t = 0 is every clip's starting stance
const idle = root.listAnimations().find((a) => a.getName() === 'idle');
const sample = (anim, path, node, t) => {
  const ch = anim.listChannels().find((c) => c.getTargetNode() === node && c.getTargetPath() === path);
  if (!ch) return null;
  const s = ch.getSampler(), inp = s.getInput(), out = s.getOutput();
  const n = inp.getCount(); const size = path === 'rotation' ? 4 : 3;
  let i = 0; while (i < n - 1 && inp.getElement(i + 1, [0])[0] <= t) i++;
  const a = out.getElement(i, new Array(size)), b = out.getElement(Math.min(i + 1, n - 1), new Array(size));
  const t0 = inp.getElement(i, [0])[0], t1 = inp.getElement(Math.min(i + 1, n - 1), [0])[0];
  const k = t1 > t0 ? Math.min(1, Math.max(0, (t - t0) / (t1 - t0))) : 0;
  if (path === 'rotation') return new THREE.Quaternion(...a).slerp(new THREE.Quaternion(...b), k);
  return new THREE.Vector3(...a).lerp(new THREE.Vector3(...b), k);
};
const baseRot = new Map(order.map((n) => [n, sample(idle, 'rotation', byName.get(n), 0) ?? new THREE.Quaternion(...byName.get(n).getRotation())]));
const baseHips = sample(idle, 'translation', byName.get('Hips'), 0);
// bone translations in the service clips are the bind ones: check, so tracks for them can be left out
for (const n of order) {
  if (n === 'Hips') continue;
  const tr = sample(idle, 'translation', byName.get(n), 0);
  const bind = new THREE.Vector3(...byName.get(n).getTranslation());
  if (tr && tr.distanceTo(bind) > 0.05) console.warn('translation differs from bind:', n, tr.toArray(), bind.toArray());
}

const deg = Math.PI / 180;
const eulerQ = (e) => new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0] * deg, e[1] * deg, e[2] * deg, 'XYZ'));

/** local rotations of every bone for a pose: base local, world delta at the bone on top of its (already posed) parent */
// where each weapon's own axis (grip to tip) lies in the hand bone's frame: the game's `held.rot` (data/meta/weapons), YXZ euler
const GRIPS = { sword: [90, -45, 0], spear: [90, -45, 0], bow: [180, 0, 0] };
const gripAxis = (g) => new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(GRIPS[g][0] * deg, GRIPS[g][1] * deg, GRIPS[g][2] * deg, 'YXZ')));
function solve(pose, grip) {
  const world = new Map(), local = new Map();
  for (const n of order) {
    const p = parentOf.get(n);
    // the legs ignore the hips' delta: the pelvis turns and leans with the body, the legs are posed on their own (the stance)
    const parentW = !p ? new THREE.Quaternion() : n.endsWith('UpLeg') ? baseRot.get('Hips').clone() : world.get(p); // Armature/char1 carry no rotation
    const d = pose[n] ? eulerQ(pose[n]) : new THREE.Quaternion();
    // W' = d * (parentW' * L)   =>   L' = parentW'^-1 * d * parentW' * L
    let w = d.clone().multiply(parentW.clone().multiply(baseRot.get(n)));
    // `Bone>`: [x,y,z], the bone points that way (world; every bone's own +Y runs to its child), after its delta
    const dv = pose[n + '>'];
    if (dv) {
      const to = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0).applyQuaternion(w), new THREE.Vector3(dv[0], dv[1], dv[2]).normalize()).multiply(w);
      w = w.clone().slerp(to, dv[3] ?? 1); // the 4th number is how much of the way: a key without it leaves the bone to the pose it had
    }
    // `aim`: the held weapon's tip points this way (world), whatever the arm did: a hand turned by the minimal rotation
    if (n === 'RightHand' && pose.aim && grip) {
      const axis = gripAxis(grip).applyQuaternion(w);
      const to = new THREE.Vector3(...pose.aim).normalize();
      w = new THREE.Quaternion().setFromUnitVectors(axis, to).multiply(w);
      if (pose.roll) w = new THREE.Quaternion().setFromAxisAngle(to, pose.roll * deg).multiply(w); // spin about the weapon's own axis
    }
    world.set(n, w);
    local.set(n, parentW.clone().invert().multiply(w));
  }
  return local;
}

const ease = { lin: (x) => x, in: (x) => x * x, out: (x) => 1 - (1 - x) * (1 - x), io: (x) => x * x * (3 - 2 * x), snap: (x) => x * x * x };
const mix = (a, b, k) => { const o = {}; for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) { if (n === 'hips' || n === 'aim' || n === 'roll' || n.endsWith('>')) continue; const x = a[n] ?? [0, 0, 0], y = b[n] ?? [0, 0, 0]; o[n] = x.map((v, i) => v + (y[i] - v) * k); } const ha = a.hips ?? [0, 0, 0], hb = b.hips ?? [0, 0, 0]; o.hips = ha.map((v, i) => v + (hb[i] - v) * k); const aa = a.aim ?? b.aim, ab = b.aim ?? a.aim; if (aa) o.aim = aa.map((v, i) => v + (ab[i] - v) * k); for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if (n.endsWith('>')) { const x = a[n] ?? [...b[n].slice(0, 3), 0], y = b[n] ?? [...a[n].slice(0, 3), 0]; const wx = x[3] ?? 1, wy = y[3] ?? 1; o[n] = [x[0] + (y[0] - x[0]) * k, x[1] + (y[1] - x[1]) * k, x[2] + (y[2] - x[2]) * k, wx + (wy - wx) * k]; } const ra = a.roll ?? 0, rb = b.roll ?? 0; o.roll = ra + (rb - ra) * k; return o; };

const FPS = 30;
const buffer = root.listBuffers()[0];
const mk = (arr, type) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buffer);
for (const a of root.listAnimations()) if (CLIPS[a.getName()]) a.dispose(); // regenerate
const only = process.env.ONLY?.split(',');
for (const [name, spec] of Object.entries(CLIPS)) {
  if (only && !only.includes(name)) continue;
  const keys = spec.keys; // [{t, pose, ease}]
  const end = keys[keys.length - 1].t;
  const times = [];
  for (let t = 0; t < end - 1e-6; t += 1 / FPS) times.push(+t.toFixed(5));
  times.push(end);
  const quats = new Map(order.map((n) => [n, []]));
  const hips = [];
  for (const t of times) {
    let i = 0; while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
    const a = keys[i], b = keys[Math.min(i + 1, keys.length - 1)];
    const k = b.t > a.t ? Math.min(1, Math.max(0, (t - a.t) / (b.t - a.t))) : 1;
    const pose = mix(a.pose, b.pose, (ease[b.ease ?? 'io'] ?? ease.io)(k));
    const loc = solve(pose, spec.grip);
    for (const n of order) quats.get(n).push(...loc.get(n).toArray());
    const h = pose.hips ?? [0, 0, 0];
    hips.push(baseHips.x + h[0], baseHips.y + h[1], baseHips.z + h[2]);
  }
  const anim = doc.createAnimation(name);
  const inp = mk(new Float32Array(times), 'SCALAR');
  const skip = (n) => spec.upper && (n === 'Hips' || /Leg|Foot|Toe/.test(n)); // an overlay clip leaves the hips and legs to the clip under it
  for (const n of order) {
    if (skip(n)) continue;
    const s = doc.createAnimationSampler().setInput(inp).setOutput(mk(new Float32Array(quats.get(n)), 'VEC4')).setInterpolation('LINEAR');
    anim.addSampler(s).addChannel(doc.createAnimationChannel().setTargetNode(byName.get(n)).setTargetPath('rotation').setSampler(s));
  }
  if (!spec.upper) {
  const sh = doc.createAnimationSampler().setInput(inp).setOutput(mk(new Float32Array(hips), 'VEC3')).setInterpolation('LINEAR');
  anim.addSampler(sh).addChannel(doc.createAnimationChannel().setTargetNode(byName.get('Hips')).setTargetPath('translation').setSampler(sh));
  }
  console.log(name, times.length, 'frames', end.toFixed(2) + 's');
}
await doc.transform(prune(), dedup(), resample({ tolerance: 0.0003 }), meshopt({ encoder: MeshoptEncoder, level: 'high' }));
const out = process.argv[2] ?? '../public/models/knight_3d.glb';
await io.write(out, doc);
console.log('wrote', out);
