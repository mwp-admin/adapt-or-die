// charview.html: the S1 character on its own. No game systems, no rooms, no post FX; only a plain floor and the game's run camera.
// Query: ?set=v3 shows the unarmed bean + three weapons with labels. ?w=<px>&h=<px> renders at a fixed size (screenshots). `window.__charview.ready` flips once every model is drawn.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import cameraJson from '../../data/tuning/camera.json';
import { IsoCamera } from '../game/camera/IsoCamera';
import { FLOOR, MODELS, MODELS_V3, SPACING, type ViewModel } from './layout';

const q = new URLSearchParams(location.search);
const V3 = q.get('set') === 'v3';
const LIST = V3 ? MODELS_V3 : MODELS;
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
const iso = new IsoCamera(W / H, cameraJson);
iso.snapTo(new THREE.Vector3(0, 0.9, 0));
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
  const model = gltf.scene;
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model, true);
  model.scale.multiplyScalar(m.height / Math.max(1e-6, box.max.y - box.min.y));
  model.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(model, true);
  const c = b.getCenter(new THREE.Vector3());
  model.position.set(model.position.x - c.x, model.position.y - b.min.y, model.position.z - c.z);
  const g = new THREE.Group();
  g.add(model);
  g.position.copy(right).multiplyScalar((i - (LIST.length - 1) / 2) * SPACING);
  g.rotation.y = faceY + m.turn;
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    mat.metalness = 0;
    mat.roughness = 1;
  });
  scene.add(g);
  if (m.label) addLabel(m.label, g.position, model);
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
  el.textContent = `${text} · ${(tris / 1000).toFixed(1)}k tris`;
  document.body.appendChild(el);
  labels.push({ el, at: at.clone() });
}
const tmp = new THREE.Vector3();
function placeLabels(): void {
  for (const l of labels) {
    tmp.copy(l.at).project(camera);
    l.el.style.left = `${((tmp.x + 1) / 2) * 100}%`;
    l.el.style.top = `calc(${((1 - tmp.y) / 2) * 100}% + 14px)`;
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
    renderer.setAnimationLoop(() => {
      renderer.render(scene, camera);
      placeLabels();
    });
  });
