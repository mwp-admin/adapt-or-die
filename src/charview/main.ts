// charview.html: the S1 character on its own. No game systems, no rooms, no post FX; only a plain floor and the game's run camera.
// Query: ?set=v3 shows the unarmed bean + three weapons with labels. ?set=v4 shows the rigged bean twice, IDLE and RUN looping. ?set=v5 is a 3x2 grid of that bean holding the v3 weapons (rows sword / spear / bow, columns idle / run). ?w=<px>&h=<px> renders at a fixed size (screenshots). `window.__charview.ready` flips once every model is drawn.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import cameraJson from '../../data/tuning/camera.json';
import { IsoCamera } from '../game/camera/IsoCamera';
import { FLOOR, MODELS, MODELS_V3, MODELS_V4, MODELS_V5, ROW_SPACING, SPACING, WEAPONS, type ViewModel, type WeaponSpec } from './layout';

const q = new URLSearchParams(location.search);
const V3 = q.get('set') === 'v3';
const V4 = q.get('set') === 'v4';
const V5 = q.get('set') === 'v5';
const RIGGED = V4 || V5;
// ?only=sword|spear|bow shows just that row, centred (for tuning a grip close up).
const ONLY = q.get('only');
const LIST = V5 ? MODELS_V5.filter((m) => !ONLY || m.weapon === ONLY).map((m) => (ONLY && m.cell ? { ...m, cell: { ...m.cell, row: 1 } } : m)) : V4 ? MODELS_V4 : V3 ? MODELS_V3 : MODELS;
const W = Number(q.get('w') ?? 0) || innerWidth;
const H = Number(q.get('h') ?? 0) || innerHeight;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(q.has('w') ? 1 : Math.min(devicePixelRatio, 2));
renderer.setSize(W, H);
renderer.toneMapping = THREE.NoToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.setClearColor(FLOOR);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.add(new THREE.HemisphereLight(0xffffff, 0xb0a8a0, 1.5));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(-4, 9, 6);
scene.add(sun);

const floor = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshBasicMaterial({ color: FLOOR }));
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

// The run camera, as the game builds it: IsoCamera with data/tuning/camera.json, zoom 1, fixed on the focus.
// Debug views: ?pitch=<deg> ?yaw=<deg> ?zoom=<x> change the camera, ?t=<s> freezes every clip at that time, ?only=<weapon> (v5), ?turn=<deg> spins every model.
const iso = new IsoCamera(W / H, {
  ...cameraJson,
  pitchDeg: Number(q.get('pitch') ?? cameraJson.pitchDeg),
  yawDeg: Number(q.get('yaw') ?? cameraJson.yawDeg),
});
// The v5 grid is 3 rows deep, so the view is framed on it (zoom is the camera director's own multiplier).
if (V5) iso.zoom = Number(q.get('zoom') ?? 0.8);
iso.snapTo(new THREE.Vector3(0, V5 ? 0.6 : 0.9, 0));
const camera = iso.camera;
addEventListener('resize', () => {
  if (q.has('w')) return;
  renderer.setSize(innerWidth, innerHeight);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
});

// Screen-right on the floor for the camera's yaw; the three characters stand along it and face the camera.
const yaw = iso.yaw;
const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
const faceY = Math.atan2(iso.towardCamera.x, iso.towardCamera.z);

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function place(m: ViewModel, i: number): Promise<void> {
  const gltf = await loader.loadAsync(import.meta.env.BASE_URL + m.file);
  const model = RIGGED ? cloneSkinned(gltf.scene) : gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  model.scale.multiplyScalar(m.height / Math.max(1e-6, box.max.y - box.min.y));
  model.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(model, true);
  const c = b.getCenter(new THREE.Vector3());
  model.position.set(model.position.x - c.x, model.position.y - b.min.y, model.position.z - c.z);
  const g = new THREE.Group();
  g.add(model);
  if (m.cell) {
    const toward = new THREE.Vector3(iso.towardCamera.x, 0, iso.towardCamera.z);
    g.position.copy(right).multiplyScalar((m.cell.col - 0.5) * SPACING).addScaledVector(toward, (m.cell.row - 1) * ROW_SPACING);
  } else g.position.copy(right).multiplyScalar((i - (LIST.length - 1) / 2) * SPACING);
  g.rotation.y = faceY + m.turn + THREE.MathUtils.degToRad(Number(q.get('turn') ?? 0));
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.metalness = 0;
    mat.roughness = 1;
  });
  scene.add(g);
  if (m.weapon) {
    // The grip is set against the idle clip's first frame (the hand at rest), the same for every clip.
    const rest = new THREE.AnimationMixer(model);
    const idle = gltf.animations.find((c) => c.name === 'idle');
    if (idle) rest.clipAction(idle).play();
    rest.setTime(0);
    model.updateMatrixWorld(true);
    await wield(g, model, WEAPONS[m.weapon]);
    rest.stopAllAction();
    rest.uncacheRoot(model);
  }
  if (m.clip) playClip(gltf.animations, model, m.clip);
  if (m.label) addLabel(m.label, g.position, model);
}

// ?set=v5: parent a v3 weapon to a hand bone. The grip pose is written in the bean's own frame at the hand's resting pose (metres), then converted to the bone's local space once (at the idle clip's first frame); the bone carries it through every clip.
async function wield(g: THREE.Group, model: THREE.Object3D, w: WeaponSpec): Promise<void> {
  // Tuning: ?rot=x,y,z ?off=x,y,z ?grip=<0..1> override the table in layout.ts.
  const nums = (k: string): number[] | undefined => q.get(k)?.split(',').map(Number);
  w = { ...w, rot: (nums('rot') as WeaponSpec['rot']) ?? w.rot, offset: (nums('off') as WeaponSpec['offset']) ?? w.offset, grip: Number(q.get('grip') ?? w.grip) };
  const hand = model.getObjectByName(w.hand);
  if (!hand) throw new Error(`bone "${w.hand}" not in the bean`);
  const gltf = await loader.loadAsync(import.meta.env.BASE_URL + w.file);
  const weapon = gltf.scene;
  weapon.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(weapon);
  weapon.scale.multiplyScalar(w.height / Math.max(1e-6, box.max.y - box.min.y));
  weapon.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(weapon);
  const c = b.getCenter(new THREE.Vector3());
  weapon.position.sub(new THREE.Vector3(c.x, b.min.y + (b.max.y - b.min.y) * w.grip, c.z));
  weapon.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.metalness = 0;
    mat.roughness = 1;
  });
  const pivot = new THREE.Group();
  pivot.add(weapon);
  g.updateMatrixWorld(true);
  const handAt = hand.getWorldPosition(new THREE.Vector3());
  g.worldToLocal(handAt);
  const e = w.rot.map((d) => THREE.MathUtils.degToRad(d));
  const inBean = new THREE.Matrix4().compose(
    handAt.add(new THREE.Vector3(...w.offset)),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2])),
    new THREE.Vector3(1, 1, 1),
  );
  const local = hand.matrixWorld.clone().invert().multiply(g.matrixWorld).multiply(inBean);
  local.decompose(pivot.position, pivot.quaternion, pivot.scale);
  hand.add(pivot);
  if (w.upright) uprights.push({ pivot, hand, g, facing: new THREE.Quaternion().setFromEuler(new THREE.Euler(e[0], e[1], e[2])) });
}

// ?set=v4: each copy loops one clip. The root bone keeps its bob but is pinned in x/z so a run plays in place.
const mixers: THREE.AnimationMixer[] = [];
const uprights: { pivot: THREE.Object3D; hand: THREE.Object3D; g: THREE.Group; facing: THREE.Quaternion }[] = [];
const handQ = new THREE.Quaternion();
/** After the clips moved the bones: turn each `upright` weapon back to its bean-frame orientation. Its position (the grip in the hand) is left alone. */
function holdUpright(): void {
  for (const u of uprights) {
    u.hand.getWorldQuaternion(handQ).invert();
    u.pivot.quaternion.copy(handQ).multiply(u.g.quaternion).multiply(u.facing);
  }
}
function playClip(clips: THREE.AnimationClip[], model: THREE.Object3D, name: string): void {
  const src = clips.find((c) => c.name === name);
  if (!src) throw new Error(`clip "${name}" not in the GLB (${clips.map((c) => c.name).join(', ')})`);
  const clip = src.clone();
  for (const t of clip.tracks) {
    if (!/^(Hips|hips|root|Root)\.position$/.test(t.name)) continue;
    const v = t.values;
    const x = v[0] ?? 0;
    const z = v[2] ?? 0;
    for (let i = 3; i < v.length; i += 3) {
      v[i] = x;
      v[i + 2] = z;
    }
  }
  const mixer = new THREE.AnimationMixer(model);
  mixer.clipAction(clip).play();
  if (q.has('t')) {
    mixer.setTime(Number(q.get('t')));
    scene.updateMatrixWorld(true);
    holdUpright();
  }
  else mixers.push(mixer);
}
let last = performance.now();
function tick(): void {
  const now = performance.now();
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;
  for (const m of mixers) m.update(dt);
  scene.updateMatrixWorld(true);
  holdUpright();
  renderer.render(scene, camera);
  placeLabels();
}

// ?set=v3 captions: a DOM label under each model, tracked to its feet every frame.
const labels: { el: HTMLElement; at: THREE.Vector3 }[] = [];
function addLabel(text: string, at: THREE.Vector3, model: THREE.Object3D): void {
  let tris = 0;
  model.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if ((o as THREE.Mesh).isMesh && g) tris += (g.index ? g.index.count : (g.attributes.position?.count ?? 0)) / 3;
  });
  const el = document.createElement('div');
  el.className = 'label';
  el.textContent = RIGGED ? text : `${text} · ${(tris / 1000).toFixed(1)}k tris`;
  document.body.appendChild(el);
  labels.push({ el, at: at.clone() });
}
const tmp = new THREE.Vector3();
function placeLabels(): void {
  for (const l of labels) {
    tmp.copy(l.at).project(camera);
    l.el.style.left = `${((tmp.x + 1) / 2) * 100}%`;
    l.el.style.top = `calc(${((1 - tmp.y) / 2) * 100}% + ${V5 ? 30 : 14}px)`;
  }
}

(window as unknown as { __charview: { ready: boolean; error?: string } }).__charview = { ready: false };
Promise.all(LIST.map(place))
  .catch((e) => {
    console.error('charview: a model did not load', e);
    (window as unknown as { __charview: { error?: string } }).__charview.error = String(e);
  })
  .finally(() => {
    renderer.render(scene, camera);
    placeLabels();
    (window as unknown as { __charview: { ready: boolean } }).__charview.ready = true;
    renderer.setAnimationLoop(tick);
  });
