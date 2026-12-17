import * as THREE from 'three';
import { BUILD, buildLabel } from './build';

// M0 placeholder: a spinning cube you can move with WASD/arrows.
// ivy replaces this with the real character/camera/arena.

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x1a1a22);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 200);
camera.position.set(0, 10, 12);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xffffff, 0x333344, 1.2));
const sun = new THREE.DirectionalLight(0xffffff, 1.5);
sun.position.set(5, 10, 4);
scene.add(sun);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 30),
  new THREE.MeshStandardMaterial({ color: 0x555560 }),
);
floor.rotation.x = -Math.PI / 2;
scene.add(floor);

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1, 1, 1),
  new THREE.MeshStandardMaterial({ color: 0xf2f2ff }),
);
cube.position.y = 0.5;
scene.add(cube);

const held = new Set<string>();
window.addEventListener('keydown', (e) => held.add(e.code));
window.addEventListener('keyup', (e) => held.delete(e.code));

function axis(neg: string[], pos: string[]): number {
  return (pos.some((k) => held.has(k)) ? 1 : 0) - (neg.some((k) => held.has(k)) ? 1 : 0);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = buildLabel(BUILD);

// Exposed for the Playwright smoke test.
declare global {
  interface Window {
    __game?: { player: { x: number; z: number } };
  }
}
window.__game = { player: { x: 0, z: 0 } };

const SPEED = 6;
const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.1);
  cube.position.x += axis(['KeyA', 'ArrowLeft'], ['KeyD', 'ArrowRight']) * SPEED * dt;
  cube.position.z += axis(['KeyW', 'ArrowUp'], ['KeyS', 'ArrowDown']) * SPEED * dt;
  cube.rotation.y += dt;
  if (window.__game) {
    window.__game.player.x = cube.position.x;
    window.__game.player.z = cube.position.z;
  }
  renderer.render(scene, camera);
});
