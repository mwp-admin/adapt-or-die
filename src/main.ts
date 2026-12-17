import * as THREE from 'three';
import { BUILD, buildLabel } from './build';
import { type CharacterDef, ContentStore, formatError, registry, type SkillAction } from './core';
import { dataFiles } from './core/content/dataFiles';
import { installDebugPanel } from './debug';
import { IsoCamera } from './game/camera/IsoCamera';
import { FixedLoop } from './game/FixedLoop';
import { AIInput } from './game/input/AIInput';
import type { InputComponent } from './game/input/Input';
import { PlayerInput } from './game/input/PlayerInput';
import { buildWorld } from './game/room';
import { type Body, spawnCharacter } from './game/spawn';
import { registerMovementTags } from './game/tags/movement';

registerMovementTags(registry);
// TEMP until ivy's effect types land: effects spawn nothing yet.
for (const type of ['vfx', 'swing', 'projectile', 'shockwave', 'ring', 'shake', 'hitstop']) {
  registry.registerEffect(type, { spawn: () => {} });
}

const { store, errors } = ContentStore.load(dataFiles);
if (!store) throw new Error(`data/ failed to load:\n${errors.map(formatError).join('\n')}`);
const content = store.content;
const debug = installDebugPanel({ store, files: dataFiles });
const room = content.rooms.get('blockout')!;
const cameraJson = content.tuning.camera;
const configJson = content.config;

const world = buildWorld(room);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x2a2d34);
scene.add(new THREE.HemisphereLight(0xffffff, 0x404050, 1.4));
const sun = new THREE.DirectionalLight(0xffffff, 1.6);
sun.position.set(8, 20, 6);
scene.add(sun);

const iso = new IsoCamera(innerWidth / innerHeight, cameraJson);

// --- Room (grey box) ----------------------------------------------------
const [fw, fd] = room.floor.size;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(fw, fd), new THREE.MeshStandardMaterial({ color: 0x6b6f78 }));
floor.rotation.x = -Math.PI / 2;
floor.position.y = room.floor.y;
scene.add(floor);
const grid = new THREE.GridHelper(Math.max(fw, fd), Math.max(fw, fd) / 2, 0x575a62, 0x5f636b);
grid.position.y = room.floor.y + 0.01;
scene.add(grid);
const kindColor: Record<string, number> = { wall: 0x8a8e98, step: 0xa3a7b0, pillar: 0x7d818b };
for (const b of room.boxes) {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(...b.size),
    new THREE.MeshStandardMaterial({ color: kindColor[b.kind] ?? 0x999999 }),
  );
  m.position.set(...b.pos);
  scene.add(m);
}

// --- Characters ---------------------------------------------------------
interface Actor extends Body {
  view: THREE.Group;
  shadow: THREE.Mesh;
}
const actors: Actor[] = [];
const shadowMat = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.35, depthWrite: false });

function spawn(def: CharacterDef, input: InputComponent, at: THREE.Vector3): Actor {
  const body = spawnCharacter(def, content, registry, input, world, at);
  const r = body.rb.radius;
  const view = new THREE.Group();
  const cell = new THREE.Mesh(
    new THREE.SphereGeometry(r, 24, 16),
    new THREE.MeshStandardMaterial({ color: def.model?.color ?? '#cccccc', roughness: 0.4 }),
  );
  cell.position.y = r;
  // Nucleus shows which way the body faces.
  const nucleus = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.35, 12, 8),
    new THREE.MeshStandardMaterial({ color: 0x7a5cff }),
  );
  nucleus.position.set(0, r, r * 0.75);
  view.add(cell, nucleus);
  scene.add(view);

  const shadow = new THREE.Mesh(new THREE.CircleGeometry(r * 0.95, 20), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  scene.add(shadow);

  const actor = { ...body, view, shadow };
  actors.push(actor);
  return actor;
}

const ndc = new THREE.Vector2();
let cursorSeen = false;
renderer.domElement.addEventListener('mousemove', (e) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  cursorSeen = true;
});

const playerInput = new PlayerInput({
  element: renderer.domElement,
  cameraYaw: () => iso.yaw,
  cursorGround: () => (cursorSeen ? iso.groundPoint(ndc, player.rb.position.y) : null),
});
const player = spawn(content.characters.get('player')!, playerInput, new THREE.Vector3(...room.spawn));
// Dummies: chasers with no brain yet (stand still, get pushed around later).
for (const d of room.dummies) spawn(content.characters.get('chaser')!, new AIInput(), new THREE.Vector3(...d));
iso.snapTo(player.rb.position);
debug.setPlayer(player.ch);

// Exposed for the Playwright smoke test and the debug panel.
declare global {
  interface Window {
    __game?: { player: { x: number; z: number }; actors: Actor[] };
  }
}
window.__game = { player: { x: player.rb.position.x, z: player.rb.position.z }, actors };

const buildEl = document.getElementById('build');
if (buildEl) buildEl.textContent = buildLabel(BUILD);

// --- Loop ---------------------------------------------------------------
const loop = new FixedLoop(configJson.fixedHz, (dt) => {
  for (const a of actors) a.ch.update(dt);
});

const hud = document.createElement('div');
hud.style.cssText =
  'position:fixed;left:8px;top:8px;font:12px/1.4 ui-monospace,monospace;color:#ddd;pointer-events:none;white-space:pre';
document.body.appendChild(hud);

const lerped = new THREE.Vector3();
let last = performance.now();

function frame(now: number) {
  const frameDt = Math.min(0.25, (now - last) / 1000);
  last = now;
  const alpha = loop.advance(frameDt);

  for (const a of actors) {
    lerped.lerpVectors(a.rb.prevPosition, a.rb.position, alpha);
    a.view.position.copy(lerped);
    a.view.rotation.y = a.mover.facingAngle;
    const ground = world.surfaceBelow(lerped);
    a.shadow.position.set(lerped.x, ground + 0.02, lerped.z);
    a.shadow.scale.setScalar(Math.max(0.4, 1 - (lerped.y - ground) * 0.12));
  }

  lerped.lerpVectors(player.rb.prevPosition, player.rb.position, alpha);
  iso.update(frameDt, lerped, playerInput.axis('aim'));
  renderer.render(scene, iso.camera);

  const g = window.__game!;
  g.player.x = player.rb.position.x;
  g.player.z = player.rb.position.z;

  const v = player.rb.velocity;
  const action = player.ac.current as SkillAction | null;
  hud.textContent =
    `WASD move · Space jump · Shift dash · mouse aim (gamepad works too)\n` +
    `speed ${Math.hypot(v.x, v.z).toFixed(1)}  vy ${v.y.toFixed(1)}  ${action ? `${action.id}:${action.state?.name ?? ''}` : ''}\n` +
    `tags ${player.ch.tags.list().join(' ')}`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

addEventListener('resize', () => {
  renderer.setSize(innerWidth, innerHeight);
  iso.camera.aspect = innerWidth / innerHeight;
  iso.camera.updateProjectionMatrix();
});
