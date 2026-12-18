// ?stylescene: the B1 art test bench. Rebuilds art/concept/scene_room.png in engine: its own scene (no game systems),
// the game's camera angles (data/tuning/camera.json), flat toon + ink outline, GLBs from public/models/style.
// Query: ?stylescene[&still][&dist=<m>][&w=1344&h=768]. `window.__stylescene.ready` flips once everything is drawn.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import cameraJson from '../../data/tuning/camera.json';
import { cameraOffset } from '../game/camera/IsoCamera';
import { buildDoor, buildSword, buildDoorVoid, buildDroplet, buildFloor, buildHitVfx, buildLump, buildPillar, buildRibArch, buildShadow, buildVeins, buildWalls } from './kit';
import { CONCEPT_H, CONCEPT_W, KNIGHT_FACING_SCREEN, MODEL_FILES, ROOM, SPOTS, rng } from './layout';
import { addToonLights, outline, PAL, toon, toToon } from './toon';

const q = new URLSearchParams(location.search);
const base = import.meta.env.BASE_URL;
const W = Number(q.get('w') ?? 0) || innerWidth;
const H = Number(q.get('h') ?? 0) || innerHeight;

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(q.has('w') ? 1 : Math.min(devicePixelRatio, 2));
renderer.setSize(W, H);
renderer.toneMapping = THREE.NoToneMapping;
renderer.setClearColor(PAL.space);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
addToonLights(scene);

const camera = new THREE.PerspectiveCamera(cameraJson.fov, W / H, 0.5, 200);
const dist = Number(q.get('dist') ?? 0) || 17;
const focus = new THREE.Vector3(Number(q.get('fx') ?? 0), 0, Number(q.get('fz') ?? 0.2));
camera.position.copy(cameraOffset(cameraJson.pitchDeg, cameraJson.yawDeg, dist)).add(focus);
camera.lookAt(focus);
camera.updateMatrixWorld();

const ray = new THREE.Raycaster();
const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
/** The floor point under a pixel of the 1344x768 concept (cropped/stretched the same way the compare image is). */
function floorAt(px: readonly [number, number]): THREE.Vector3 {
  const ndc = new THREE.Vector2((px[0] / CONCEPT_W) * 2 - 1, -((px[1] / CONCEPT_H) * 2 - 1));
  ray.setFromCamera(ndc, camera);
  return ray.ray.intersectPlane(floorPlane, new THREE.Vector3()) ?? new THREE.Vector3();
}

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
async function load(files: readonly string[]): Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[]; file: string } | null> {
  for (const f of files) {
    try {
      const gltf = await loader.loadAsync(base + f);
      return { scene: gltf.scene, animations: gltf.animations, file: f };
    } catch {
      /* next candidate */
    }
  }
  console.warn('stylescene: none of these loaded', files);
  return null;
}

/** Scale a loaded model to `height` metres, feet on y = 0, centred on its footprint. */
function fit(model: THREE.Object3D, height: number): THREE.Group {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  const k = height / Math.max(1e-6, box.max.y - box.min.y);
  model.scale.multiplyScalar(k);
  model.updateMatrixWorld(true);
  const b2 = new THREE.Box3().setFromObject(model, true);
  const c = b2.getCenter(new THREE.Vector3());
  model.position.set(model.position.x - c.x, model.position.y - b2.min.y, model.position.z - c.z);
  const g = new THREE.Group();
  g.add(model);
  return g;
}

const used: Record<string, string> = {};
const faceCamera = (o: THREE.Object3D, extra = 0): void => {
  o.rotation.y = Math.atan2(camera.position.x - o.position.x, camera.position.z - o.position.z) + extra;
};

/** `?ink=0` leaves the ink hull off the GLBs (a Meshy texture may already carry a painted outline); `?procedural` swaps the props back to the kit's own. */
const GLB_INK = q.get('ink') !== '0';
const GLB_PROPS = !q.has('procedural');

async function build(): Promise<void> {
  const floor = buildFloor();
  scene.add(floor);
  const { mesh: walls, ring } = buildWalls();
  scene.add(walls);
  outline(walls, 0.05);
  scene.add(buildVeins(ring));

  const names = ['knight', 'chaser', 'spiker', 'crystal', 'pillar', 'arch', 'door', 'blob'] as const;
  const got = await Promise.all(names.map((n) => (n === 'pillar' || n === 'arch' || n === 'door' || n === 'blob') && !GLB_PROPS ? null : load(MODEL_FILES[n])));
  const m = Object.fromEntries(names.map((n, i) => [n, got[i]!])) as Record<(typeof names)[number], Awaited<ReturnType<typeof load>>>;
  for (const n of names) used[n] = m[n]?.file ?? (GLB_PROPS || !['pillar', 'arch', 'door', 'blob'].includes(n) ? '-' : 'procedural');

  const place = (src: THREE.Object3D | undefined, height: number, at: THREE.Vector3, shadow: [number, number] | null, tint?: number, plain = false): THREE.Group | null => {
    if (!src) return null;
    const model = src.clone(true);
    toToon(model, tint);
    const g = fit(model, height);
    if (GLB_INK) outline(g, 0.03);
    const root = new THREE.Group();
    root.add(g);
    if (shadow) root.add(buildShadow(...shadow));
    root.position.copy(at);
    if (!plain) faceCamera(root);
    scene.add(root);
    return root;
  };

  // door on the -x wall (faces +x), pillar, rib arch on the -z wall, tissue lumps: the Meshy prop where there is one, else the kit's own
  const doorAt = new THREE.Vector3(-ROOM.hx + 0.35, 0, -0.4);
  const door = m.door ? place(m.door.scene, 2.7, doorAt, null, PAL.yellow, true) : null;
  if (door) {
    door.rotation.y = Math.PI / 2;
    const hole = buildDoorVoid(1.05, 2.15); // the Meshy frame is an open arch: the black void goes behind it
    hole.position.set(-ROOM.hx + 0.1, 0, -0.4);
    hole.rotation.y = Math.PI / 2;
    scene.add(hole);
  } else scene.add(buildDoor(-0.4));

  const pillarAt = floorAt(SPOTS.pillar.px);
  if (!place(m.pillar?.scene, 2.8, pillarAt, [0.8, 0.6], undefined, true)) {
    const pillar = buildPillar();
    pillar.position.copy(pillarAt);
    scene.add(pillar);
  }
  const archAt = new THREE.Vector3(1.8, 0, -ROOM.hz + 1.0);
  if (!place(m.arch?.scene, 3.7, archAt, null, undefined, true)) {
    const arch = buildRibArch(5.4, 3.7);
    arch.position.copy(archAt);
    scene.add(arch);
  }
  for (const [spot, size, seed] of [[SPOTS.blobBig.px, 1.1, 3], [SPOTS.blobSmall.px, 0.5, 9]] as const) {
    const at = floorAt(spot);
    const g = place(m.blob?.scene, size * 1.45, at, null, undefined, true);
    if (g) g.rotation.y = seed;
    else {
      const lump = buildLump(seed, size);
      lump.position.copy(at);
      scene.add(lump);
    }
  }

  const rand = rng(21);
  for (let i = 0; i < 9; i++) {
    const d = buildDroplet(0.1 + rand() * 0.05);
    d.position.set((rand() * 2 - 1) * (ROOM.hx - 1.2), 0.05, (rand() * 2 - 1) * (ROOM.hz - 1.2));
    scene.add(d);
  }

  const kn = m.knight;
  const ch = m.chaser;
  const sp = m.spiker;
  const cr = m.crystal;

  const knightAt = floorAt(SPOTS.knight.px);
  const heading0 = Math.atan2((KNIGHT_FACING_SCREEN.x + KNIGHT_FACING_SCREEN.y) * Math.SQRT1_2, (-KNIGHT_FACING_SCREEN.x + KNIGHT_FACING_SCREEN.y) * Math.SQRT1_2);
  const knight = place(kn?.scene, 2.1, knightAt, [0.55, 0.38], undefined, true);
  if (knight) {
    // screen right = world (+x, -z), screen down (toward the camera) = world (+x, +z)
    const sx = KNIGHT_FACING_SCREEN.x;
    const sy = KNIGHT_FACING_SCREEN.y;
    const wx = (sx + sy) * Math.SQRT1_2;
    const wz = (-sx + sy) * Math.SQRT1_2;
    // the Meshy knight's front is local -z, not the +z the ingest tool promises (told the art-tools owner)
    knight.rotation.y = Math.atan2(wx, wz) + Math.PI + (Number(q.get('kyaw') ?? 0) * Math.PI) / 180;
    // the sword, out to the front-right at chest height, pointing along the heading and up a little
    const heading = Math.atan2(wx, wz);
    const sword = buildSword(1.6);
    sword.rotation.set(-0.95, heading, 0, 'YXZ');
    sword.position.copy(knightAt).add(new THREE.Vector3(Math.sin(heading) * 0.25, 0.95, Math.cos(heading) * 0.25));
    scene.add(sword);
  }
  const fallbackTint = (file: string | undefined, tint?: number): number | undefined => (file?.startsWith('models/style/') ? undefined : tint);
  SPOTS.chasers.forEach((s) => place(ch?.scene, 1.3, floorAt(s.px), [0.55, 0.4], fallbackTint(ch?.file, MODEL_TINT.chaser)));
  SPOTS.spikers.forEach((s) => place(sp?.scene, 1.3, floorAt(s.px), [0.55, 0.4], fallbackTint(sp?.file, MODEL_TINT.spiker)));

  if (cr) {
    const c = place(cr.scene, 1.8, floorAt(SPOTS.crystal.px), [0.5, 0.36], undefined, true);
    if (c) c.rotation.y = 0.6;
  }

  // hit vfx at the sword tip: a little in front of the knight, at chest height
  const vfx = buildHitVfx();
  const tip = knightAt.clone().add(new THREE.Vector3(Math.sin(heading0) * 1.5, 2.2, Math.cos(heading0) * 1.5));
  vfx.burst.position.copy(tip);
  vfx.burst.scale.setScalar(1.15);
  vfx.burst.quaternion.copy(camera.quaternion);
  scene.add(vfx.burst);
  vfx.slash.position.copy(knightAt).add(new THREE.Vector3(0, 1.1, 0));
  vfx.slash.scale.setScalar(1.15);
  vfx.slash.rotation.set(-Math.PI / 2.6, 0, -0.9, 'YXZ');
  scene.add(vfx.slash);
  vfx.star.position.copy(knightAt).add(new THREE.Vector3(-0.2, 2.2, -1.5));
  vfx.star.quaternion.copy(camera.quaternion);
  vfx.star.scale.setScalar(1.4);
  scene.add(vfx.star);
  for (let i = 0; i < 6; i++) {
    const d = new THREE.Mesh(new THREE.CircleGeometry(0.06 + rand() * 0.04, 10), new THREE.MeshBasicMaterial({ color: PAL.yellow, depthTest: false }));
    d.position.copy(tip).add(new THREE.Vector3((rand() - 0.5) * 2.4, (rand() - 0.3) * 1.2, (rand() - 0.5) * 2.4));
    d.quaternion.copy(camera.quaternion);
    d.renderOrder = 9;
    scene.add(d);
  }
}

/** The germs' base colours when the GLB is today's (untextured-jelly) model; Meshy GLBs carry their own flat colours. */
const MODEL_TINT: { chaser?: number; spiker?: number } = { spiker: 0x20b8e0 };

/** Pose the knight mid-swing if the GLB has a swing clip (frozen at its middle). */
function swing(m: { scene: THREE.Group; animations: THREE.AnimationClip[] }, root: THREE.Group): void {
  const clip = m.animations.find((c) => /swing_?1|attack_?1|slash/i.test(c.name));
  if (!clip) return;
  const target = root.children[0]!;
  const mixer = new THREE.AnimationMixer(target);
  mixer.clipAction(clip).play();
  mixer.setTime(clip.duration * 0.45);
}

function draw(): void {
  renderer.render(scene, camera);
}

await build();
draw();
addEventListener('resize', () => {
  const w = q.has('w') ? W : innerWidth;
  const h = q.has('h') ? H : innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  draw();
});
(window as unknown as { __stylescene: unknown }).__stylescene = { ready: true, used, draw, camera, scene, renderer, floorAt };
document.title = 'Adapt or Die: style scene';
