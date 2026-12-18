// ?lineup: every model of the game standing side by side on a grey floor, in the game's light, seen from the game's camera,
// the knight in the middle for scale, idle clips playing. The review gate for art batches: look here before a model goes in.
// ?type=germ,boss  ?batch=2 (knight, germs, boss, town, props or 1-5)  ?id=chaser  ?labels=0  ?fx (full post, as the game does on a GPU)
// Wheel zooms, drag pans. art/contact.mjs takes pictures of it; tests/e2e/lineup.spec.ts checks it loads.
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { ContentStore, formatError } from '../core';
import { dataFiles } from '../core/content/dataFiles';
import type { CharacterDef, SceneTuning } from '../core/content/schema';
import { movementStats } from '../game/stats';
import { WEAPONS } from '../game/weapons';
import { IsoCamera, cameraOffset } from '../game/camera/IsoCamera';
import { Animator } from '../game/render/Animator';
import { ClipPlayer } from '../game/render/ClipPlayer';
import { Environment, wantsLowFx } from '../game/render/Environment';
import { initStyle, skipInk } from '../game/render/StyleLook';
import { HeldWeapon } from '../game/render/HeldWeapon';
import { buildBody, FALLBACK_MODEL, glbScene, primaryMaterial } from '../game/render/Model';
import { glbFiles, loadGlbs } from '../game/render/GlbLoader';
import { loadTownModel } from '../scenes/townGlb';
import town from '../scenes/town.layout.json';
import { applyFilter, arrange, buildCatalog, filterFromQuery, isFiltered, type Entry } from './catalog';
import { packRows } from './layout';

const GREY = '#6c6c70';
const FLOOR_Y = 0.06;
/** a model with no place in the game and no budget class is shown this tall (it says so on its label) */
const RAW_HEIGHT = 1.8;

/** The scene numbers with everything that is not the light taken out: a flat grey ground and sky, no drifting life, no vignette. */
export function sheetTuning(c: SceneTuning): SceneTuning {
  return {
    ...c,
    fog: { ...c.fog, color: GREY, near: 600, far: 1200 },
    life: { ...c.life, cells: 0, specks: 0 },
    motes: { ...c.motes, dust: 0, bokeh: 0 },
    atmosphere: { ...c.atmosphere, drift: { ...c.atmosphere.drift, count: 0 }, bubbles: { ...c.atmosphere.bubbles, count: 0 }, pool: { ...c.atmosphere.pool, edgeDark: 0 } },
    post: { ...c.post, vignette: { ...c.post.vignette, strength: 0 } },
  };
}

interface Item {
  entry: Entry;
  view: THREE.Group;
  tick?: (dt: number) => void;
  /** footprint and height in metres */
  w: number;
  h: number;
  tris: number;
  error?: string;
  /** what the label says about the size (a model shown scaled, or far off its class) */
  note?: string;
  label: HTMLElement;
}

/** A lineup row as the page and the contact-sheet script see it (window.__lineup.items). */
export interface LineupInfo {
  id: string;
  type: string;
  batch: string;
  file: string;
  status?: string;
  w: number;
  h: number;
  tris: number;
  error?: string;
}

declare global {
  interface Window {
    __lineup?: { ready: boolean; items: LineupInfo[]; errors: string[]; triangles: number };
  }
}

const triangles = (root: THREE.Object3D): number => {
  const seen = new Set<THREE.BufferGeometry>();
  let n = 0;
  root.traverse((o) => {
    const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (!g || seen.has(g)) return;
    seen.add(g);
    n += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
  });
  return Math.round(n);
};

let loader: GLTFLoader | null = null;

export async function runLineup(): Promise<void> {
  const q = new URLSearchParams(location.search);
  const api: NonNullable<Window['__lineup']> = { ready: false, items: [], errors: [], triangles: 0 };
  window.__lineup = api;
  const loaded = ContentStore.load(dataFiles);
  if (!loaded.store) throw new Error(`data/ failed to load:\n${loaded.errors.map(formatError).join('\n')}`);
  const content = loaded.store.content;
  initStyle(() => content.tuning.style, location.search); // ?style=b1 shows the sheet in the flat look
  const base = import.meta.env.BASE_URL;

  // ---- what is on the sheet
  const manifests = import.meta.glob('/art/manifest.json', { eager: true, import: 'default' });
  const legacy = import.meta.glob('/art/legacy.json', { eager: true, import: 'default' });
  const budgets = import.meta.glob('/art/budgets.json', { eager: true, import: 'default' });
  const classes = (Object.values(budgets)[0] as { models?: Record<string, { height: number }> } | undefined)?.models ?? {};
  const characters = [...content.characters.values()];
  const all = buildCatalog({
    characters,
    weapons: WEAPONS.map((w) => ({ id: w.id, name: w.name, held: w.held })),
    town: town as never,
    props: content.tuning.dressing.props.map((p) => ({ id: p.id, model: p.model, size: p.size, glow: p.glow, landmark: p.landmark })),
    files: __MODEL_FILES__,
    manifest: Object.values(manifests)[0],
    legacy: Object.keys((Object.values(legacy)[0] as Record<string, unknown> | undefined) ?? {}),
    classHeights: Object.fromEntries(Object.entries(classes).map(([k, v]) => [k, v.height])),
  });
  const filter = filterFromQuery(q);
  // with no filter, files nothing references stay off the sheet unless the manifest names them (they are old experiments)
  const wanted = isFiltered(filter) ? applyFilter(all, filter) : all.filter((e) => e.type !== 'unused' || e.status);
  const entries = arrange(wanted, all.find((e) => e.type === 'knight'));

  // ---- renderer, camera, light
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight);
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  const camCfg = { ...content.tuning.camera };
  const iso = new IsoCamera(innerWidth / innerHeight, camCfg);
  const lowfx = wantsLowFx(location.search, renderer);
  const sceneCfg = sheetTuning(content.tuning.scene);
  const bigRect = { x0: -40, x1: 40, z0: -40, z1: 40 };
  const env = new Environment({ scene, renderer, camera: iso.camera, floor: { y: 0, rects: [bigRect], chambers: [] }, cfg: () => sceneCfg, lowfx });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: GREY, roughness: 0.92, metalness: 0 }));
  floor.position.y = FLOOR_Y - 0.01;
  floor.receiveShadow = true;
  scene.add(floor);

  // ---- bodies
  const charFiles = glbFiles(entries.filter((e) => e.kind === 'character').flatMap((e) => content.characters.get(e.ref!) ?? []));
  const heldFiles = WEAPONS.flatMap((w) => (w.held ? [w.held.file] : []));
  await loadGlbs([...charFiles, ...heldFiles]);
  loader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const labels = document.createElement('div');
  labels.style.cssText = 'position:fixed;inset:0;pointer-events:none;overflow:hidden;font:11px/1.25 ui-monospace,monospace;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000';
  document.body.appendChild(labels);
  const head = document.createElement('div');
  head.style.cssText = 'position:fixed;left:10px;top:8px;font:12px/1.4 ui-monospace,monospace;color:#fff;text-shadow:0 0 3px #000,0 0 3px #000;pointer-events:none';
  document.body.appendChild(head);

  const items: Item[] = [];
  const build = async (entry: Entry): Promise<Item> => {
    const view = new THREE.Group();
    const label = document.createElement('div');
    label.style.cssText = 'position:absolute;transform:translate(-50%,0);text-align:center;white-space:nowrap';
    labels.appendChild(label);
    const item: Item = { entry, view, w: 1, h: 1, tris: 0, label };
    try {
      if (entry.kind === 'character') {
        const def = content.characters.get(entry.ref!) as CharacterDef;
        item.tick = buildCharacter(def, view, entry.type === 'knight');
      } else if (entry.kind === 'weapon') {
        const w = WEAPONS.find((x) => x.id === entry.ref)!;
        const src = glbScene(w.held!.file);
        if (!src) throw new Error(`${w.held!.file} did not load`);
        const mesh = src.clone(true);
        mesh.scale.setScalar(w.held!.scale);
        const box = new THREE.Box3().setFromObject(mesh);
        mesh.position.y = -box.min.y;
        view.add(mesh);
      } else if (entry.kind === 'fit') {
        const m = await loadTownModel(entry.file, entry.fit!.w, entry.fit!.d, base);
        if (!m) throw new Error(`${entry.file} did not load`);
        if (entry.glow) {
          for (const mat of m.materials) {
            mat.emissive.set(0xffffff);
            mat.emissiveMap = mat.map;
            mat.emissiveIntensity = entry.glow;
          }
        }
        view.add(m.root);
      } else {
        const gltf = await loader!.loadAsync(base + entry.file);
        const box = new THREE.Box3().setFromObject(gltf.scene);
        const size = box.getSize(new THREE.Vector3());
        // a model of a budget class is shown as it is (the ingest tool sets its size); any other is scaled to a standard height
        const k = entry.height ? 1 : RAW_HEIGHT / Math.max(0.001, size.y);
        if (!entry.height) item.note = 'scaled';
        else if (Math.abs(size.y / entry.height - 1) > 0.35) item.note = `class ${entry.height} m`;
        const inner = new THREE.Group();
        inner.add(gltf.scene);
        inner.scale.setScalar(k);
        gltf.scene.position.set(-(box.min.x + box.max.x) / 2, -box.min.y, -(box.min.z + box.max.z) / 2);
        const idle = gltf.animations.find((c) => /idle/i.test(c.name));
        if (idle) {
          const mixer = new THREE.AnimationMixer(gltf.scene);
          mixer.clipAction(idle).play();
          item.tick = (dt) => mixer.update(dt);
        }
        skipInk(gltf.scene, entry.file.replace(/^.*\//, '').replace(/\.glb$/, ''));
        view.add(inner);
      }
    } catch (e) {
      item.error = (e as Error).message;
      api.errors.push(`${entry.id}: ${item.error}`);
      view.add(new THREE.Mesh(new THREE.BoxGeometry(0.8, 1.2, 0.8), new THREE.MeshBasicMaterial({ color: 0xcc2222, wireframe: true })).translateY(0.6));
    }
    view.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(view);
    const size = box.getSize(new THREE.Vector3());
    item.w = Math.max(0.6, size.x, size.z);
    item.h = size.y;
    item.tris = triangles(view);
    env.markShadows(view);
    return item;
  };

  /** the arena's actor, without the sim: the Animator's pose and the GLB's idle clip, the knight with the first weapon in hand */
  function buildCharacter(def: CharacterDef, view: THREE.Group, knight: boolean): (dt: number) => void {
    const r = movementStats(def).radius;
    const body3d = new THREE.Group();
    const anim = new Animator(view, body3d, () => content.tuning.anim, def.model?.anim, r, def.stats.moveSpeed ?? 4, 0.3, def.id);
    const cell = buildBody(def.model ?? FALLBACK_MODEL, r, 1, body3d);
    anim.bindNodes();
    anim.bindJelly(cell);
    const ud = cell.userData as { clips?: THREE.AnimationClip[]; clipRoot?: THREE.Object3D; clipNames?: Record<string, string> };
    const clips = ud.clips && ud.clipRoot && new ClipPlayer(ud.clipRoot, ud.clips, () => content.tuning.clips, ud.clipNames, def.model?.glb?.file);
    const glb = def.model?.glb;
    if (knight && ud.clipRoot && glb?.handBone) new HeldWeapon(ud.clipRoot, glb.handBone).set(WEAPONS[0]?.held);
    const mat = primaryMaterial(cell);
    const pulse = def.model?.pulse;
    let t = 0;
    return (dt) => {
      t += dt;
      if (pulse) {
        const s = Math.sin(t * pulse.hz * Math.PI * 2);
        cell.scale.setScalar(1 + pulse.amount * s);
        mat.emissiveIntensity = (pulse.glow ?? 0) * (0.5 + 0.5 * s);
      }
      anim.update(dt, { facing: 0, vx: 0, vy: 0, vz: 0, grounded: true, state: null });
      clips?.update(dt, { speed: 0, grounded: true, skill: null, state: null });
    };
  }

  items.push(...(await Promise.all(entries.map(build))));
  api.triangles = items.reduce((s, i) => s + i.tris, 0);
  api.items = items.map((i) => ({ id: i.entry.id, type: i.entry.type, batch: i.entry.batch, file: i.entry.file, status: i.entry.status, w: +i.w.toFixed(2), h: +i.h.toFixed(2), tris: i.tris, error: i.error }));

  // ---- the sheet: rows on the ground, turned to face the camera
  const yaw = THREE.MathUtils.degToRad(camCfg.yawDeg);
  const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const toward = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  const aspect = () => innerWidth / innerHeight;
  const showLabels = q.get('labels') !== '0';
  /** the label under a model: its id and numbers */
  const note = (i: Item): string => `${i.entry.id}${i.entry.status ? ` [${i.entry.status}]` : ''}\n${i.w.toFixed(1)}x${i.h.toFixed(1)} m${i.note ? ` (${i.note})` : ''} · ${i.tris.toLocaleString('en')} tris${i.error ? `\nFAILED: ${i.error}` : ''}`;
  const labelPx = (i: Item): number => (showLabels ? Math.max(...note(i).split('\n').map((l) => l.length)) * 6.7 + 10 : 0);
  for (const it of items) scene.add(it.view);
  const contacts = items.map((it) => {
    const c = env.contactShadow(Math.max(0.25, it.w * 0.32));
    scene.add(c);
    return c;
  });
  const focus = new THREE.Vector3(0, 0, 0);
  const cam = iso.camera;
  let corners: THREE.Vector3[] = [];
  /** a model never stands closer to its neighbours than its label is wide: `mpp` is how many metres a screen pixel covers */
  const place = (mpp: number): void => {
    const packed = packRows(items.map((i) => ({ w: Math.max(i.w, labelPx(i) * mpp), h: i.h })), aspect() * 0.8, camCfg.pitchDeg, Math.max(0.3, 8 * mpp));
    items.forEach((it, k) => {
      const p = packed.pos[k]!;
      it.view.position.copy(right).multiplyScalar(p.u).addScaledVector(toward, p.v).setY(FLOOR_Y);
      it.view.rotation.y = yaw;
      contacts[k]!.position.set(it.view.position.x, FLOOR_Y + 0.01, it.view.position.z);
    });
    const extent = Math.hypot(packed.width, packed.depth) + 40;
    floor.scale.set(extent * 2, 1, extent * 2);
    const boxes = items.map((it) => new THREE.Box3().setFromObject(it.view));
    corners = boxes.flatMap((b) => [0, 1].flatMap((x) => [0, 1].flatMap((y) => [0, 1].map((z) => new THREE.Vector3(x ? b.max.x : b.min.x, y ? b.max.y : b.min.y, z ? b.max.z : b.min.z)))));
    if (!corners.length) corners.push(new THREE.Vector3());
  };

  // ---- framing: back off until every box fits the window
  const fits = (distance: number): boolean => {
    cam.aspect = aspect();
    cam.updateProjectionMatrix();
    cam.position.copy(focus).add(cameraOffset(camCfg.pitchDeg, camCfg.yawDeg, distance));
    cam.lookAt(focus);
    cam.updateMatrixWorld();
    const v = new THREE.Vector3();
    return corners.every((c) => {
      v.copy(c).project(cam);
      return Math.abs(v.x) < 0.94 && v.y > -0.84 && v.y < 0.92;
    });
  };
  let userZoom = 1;
  const frameAll = (): void => {
    let lo = 4;
    let hi = 400;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (fits(mid)) hi = mid;
      else lo = mid;
    }
    camCfg.distance = hi;
    iso.snapTo(focus);
  };
  /** lay out, frame, and lay out again with the scale the framing gave, until the labels fit under their models */
  const refit = (): void => {
    let mpp = 0.02;
    for (let i = 0; i < 4; i++) {
      place(mpp);
      frameAll();
      mpp = (2 * camCfg.distance * Math.tan(THREE.MathUtils.degToRad(camCfg.fov / 2))) / innerHeight;
    }
  };
  refit();
  iso.zoom = userZoom;

  addEventListener('resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    env.resize(innerWidth, innerHeight);
    refit();
  });
  addEventListener('wheel', (e) => {
    userZoom = THREE.MathUtils.clamp(userZoom * Math.exp(e.deltaY * 0.001), 0.15, 3);
    iso.zoom = userZoom;
    iso.snapTo(focus);
  }, { passive: true });
  let drag: { x: number; y: number } | null = null;
  addEventListener('pointerdown', (e) => (drag = { x: e.clientX, y: e.clientY }));
  addEventListener('pointerup', () => (drag = null));
  addEventListener('pointermove', (e) => {
    if (!drag) return;
    const k = (camCfg.distance * userZoom * 2 * Math.tan(THREE.MathUtils.degToRad(camCfg.fov / 2))) / innerHeight;
    focus.addScaledVector(right, -(e.clientX - drag.x) * k).addScaledVector(toward, -(e.clientY - drag.y) * k * 1.2);
    drag = { x: e.clientX, y: e.clientY };
    iso.snapTo(focus);
  });

  // ---- labels and the frame loop
  const v = new THREE.Vector3();
  for (const i of items) {
    i.label.textContent = note(i);
    i.label.style.whiteSpace = 'pre';
    if (i.error) i.label.style.color = '#ff8080';
    if (i.entry.type === 'unused') i.label.style.opacity = '0.7';
    if (i.entry.type === 'knight') i.label.style.color = '#ffd34d';
    if (!showLabels) i.label.remove();
  }
  const f = [filter.types.length && `type ${filter.types.join(',')}`, filter.batches.length && `batch ${filter.batches.join(',')}`, filter.ids.length && `id ${filter.ids.join(',')}`].filter(Boolean).join(' · ');
  head.textContent = `lineup · ${f || 'all'} · ${items.length} models · ${api.triangles.toLocaleString('en')} tris · ${__COMMIT__}${api.errors.length ? ` · ${api.errors.length} FAILED` : ''}`;

  let last = performance.now();
  const frame = (now: number): void => {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    for (const it of items) it.tick?.(dt);
    env.update(dt, focus);
    env.render();
    for (const it of items) {
      v.copy(it.view.position).project(cam);
      it.label.style.left = `${((v.x + 1) / 2) * innerWidth}px`;
      it.label.style.top = `${((1 - v.y) / 2) * innerHeight + 4}px`;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
  api.ready = true;
}
