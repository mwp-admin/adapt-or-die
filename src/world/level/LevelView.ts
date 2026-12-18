// The meshes of a generated level, in the prototype's look: lumpy flesh walls with the vein glow, pillars, the plugs that close a
// chamber, acid pools, spike beds and the cysts. Walls and pillars come from the Environment (its materials, rim light, wall
// shadow and fade); this adds what only a level has.
import * as THREE from 'three';
import type { DressingTuning, InteractTuning, LevelTuning, RoomType } from '../../core/content/schema';
import { puddleTexture } from '../../game/render/Hazards';
import { lumpyBox } from '../../game/render/tissue';
import type { Environment, FloorLayout } from '../../game/render/Environment';
import { DoorClock, type DoorFrame } from './doorAnim';
import { scatterDressing } from './dressing';
import type { Chamber, LevelDef } from './generate';
import { LevelDressing } from './LevelDressing';
import { chamberPalette, roomType } from './roomLook';
import { RoomPalettes } from './roomPalette';
import type { Wall } from './walls';

/** A wall or pillar the camera loop fades when it hides the player: the mesh plus the box the fade tests read. */
export interface Fadeable {
  mesh: THREE.Mesh;
  box: { pos: readonly [number, number, number]; size: readonly [number, number, number]; kind: string };
}

/** What the level asks its caller to play: a plug slamming or opening (the doorway), a cyst bursting. */
export type LevelFx = { kind: 'doorClose' | 'doorOpen'; x: number; z: number; hx: number; hz: number; color: string } | { kind: 'chestBurst'; index: number; x: number; y: number; z: number };

interface DoorView {
  chamber: string;
  halves: [THREE.Mesh, THREE.Mesh];
  mat: THREE.MeshStandardMaterial;
  /** the corridor mouth runs across x (the plug is long in z) */
  alongZ: boolean;
  len: number;
  x: number;
  z: number;
  hx: number;
  hz: number;
  /** unit step out of the chamber, along the corridor */
  out: [number, number];
  clock: DoorClock;
  /** was drawn last frame */
  shown: boolean;
  strip: { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; t: number } | null;
}

interface ChestView {
  group: THREE.Group;
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  core: THREE.Sprite;
  coreMat: THREE.SpriteMaterial;
  ringMat: THREE.MeshBasicMaterial;
  squash: number;
  flash: number;
  state: 'live' | 'swell' | 'gone';
  t: number;
  phase: number;
  size: number;
}

const COLORS = new Map<string, THREE.Color>();
/** A parsed colour, kept (the doors pose every frame; a string parse each time would be garbage). */
const colorOf = (hex: string): THREE.Color => {
  let c = COLORS.get(hex);
  if (!c) COLORS.set(hex, (c = new THREE.Color(hex)));
  return c;
};
/** metres along the corridor from one chevron on the floor strip to the next (a square tile) */
const CHEVRON = 2.2;
const INWARD = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] } as const;

/** The floor of a level as the Environment wants it; with the dressing tuning its chambers take their tissue palettes. */
export function floorLayout(level: LevelDef, dressing?: DressingTuning): FloorLayout {
  const palettes = dressing ? new RoomPalettes(level, dressing) : null;
  return {
    y: 0,
    rects: level.floors,
    chambers: level.chambers.map((c) => ({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ })),
    tintAt: palettes?.floorAt,
    veinTints: palettes?.veinTints(),
  };
}

function roundedRect(w: number, d: number, r: number): THREE.ShapeGeometry {
  const s = new THREE.Shape();
  const [x0, x1, z0, z1] = [-w / 2, w / 2, -d / 2, d / 2];
  s.moveTo(x0 + r, z0);
  s.lineTo(x1 - r, z0);
  s.quadraticCurveTo(x1, z0, x1, z0 + r);
  s.lineTo(x1, z1 - r);
  s.quadraticCurveTo(x1, z1, x1 - r, z1);
  s.lineTo(x0 + r, z1);
  s.quadraticCurveTo(x0, z1, x0, z1 - r);
  s.lineTo(x0, z0 + r);
  s.quadraticCurveTo(x0, z0, x0 + r, z0);
  return new THREE.ShapeGeometry(s, 6).rotateX(-Math.PI / 2); // lies flat, facing up
}

const hashf = (a: number, b: number): number => {
  const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
  return v - Math.floor(v);
};

export class LevelView {
  readonly group = new THREE.Group();
  /** walls and pillars, for the camera-side and line-of-sight fade */
  readonly fadeables: Fadeable[] = [];
  private doors: DoorView[] = [];
  private chests: ChestView[] = [];
  /** the Gene Shaper's machine (null on a level without one) */
  private shaper: { helix: THREE.Mesh; glow: THREE.Sprite; glowMat: THREE.SpriteMaterial; ringMat: THREE.MeshBasicMaterial; hot: number; denied: number } | null = null;
  private tex: THREE.Texture[] = [];
  /** the level's own sound and sparkle cues (a door slamming or peeling, a cyst bursting): the caller plays them */
  onFx: ((e: LevelFx) => void) | null = null;
  private acid: THREE.MeshBasicMaterial[] = [];
  private bubbles: { mesh: THREE.Mesh; x: number; z: number; phase: number; speed: number }[] = [];
  private disposables: { dispose(): void }[] = [];
  private puddle: THREE.CanvasTexture | null = null;
  private glow: THREE.Texture | null = null;
  private chevrons: THREE.CanvasTexture | null = null;
  private fade: THREE.CanvasTexture | null = null;
  /** the props standing in the chambers (none when the level is built without dressing tuning) */
  readonly dressing: LevelDressing | null;
  private readonly palettes: RoomPalettes | null;

  constructor(
    readonly level: LevelDef,
    private readonly tune: LevelTuning,
    private readonly env: Environment,
    lowfx: boolean,
    private readonly interact: () => InteractTuning,
    private readonly dressingTune?: DressingTuning,
  ) {
    const g = this.group;
    const dressing = dressingTune;
    let n = 0;
    this.palettes = dressing ? new RoomPalettes(level, dressing) : null;

    for (const w of level.walls) this.addBox(env, wallBox(w), n++);
    for (const o of level.obstacles) this.addBox(env, { pos: [o.x, o.h / 2, o.z], size: [o.w, o.h, o.d], kind: 'pillar' }, n++);

    for (const d of level.doors) this.addDoor(d.chamber, d.box, n++, lowfx);
    for (const h of level.hazards) g.add(h.kind === 'acid' ? this.acidPool(h, lowfx) : this.spikeBed(h));
    for (const c of level.chests) this.addChest(c);
    if (level.shop) this.addShaper(level.shop);
    this.dressing = dressing ? new LevelDressing(scatterDressing(level, dressing, lowfx), dressing, env) : null;
    if (this.dressing) g.add(this.dressing.group);
    this.setLocked(() => false, true);
  }

  /** What `c` is to the ear: its room type and the id of its tissue palette (the room beds follow these). */
  roomOf(c: Chamber): { type: RoomType; palette: string } {
    const tune = this.dressingTune;
    return { type: roomType(this.level, c), palette: tune ? (tune.palettes[chamberPalette(this.level, tune, c)]?.id ?? '') : '' };
  }

  /** The player walked into `c`: the place leans into its room type's mood and its palette's fog. */
  enter(c: Chamber): void {
    this.env.setMood(roomType(this.level, c));
    const fog = this.palettes?.fogOf(c);
    this.env.setLean(fog?.color ?? null, fog?.mix ?? 0);
  }

  private addBox(env: Environment, b: Fadeable['box'] & { inward?: readonly [number, number] }, index: number): void {
    const mesh = env.buildBox(b, index, this.palettes?.wallLook(b.pos[0], b.pos[2], b.kind === 'wall' ? 1 : 0.6));
    this.group.add(mesh);
    this.fadeables.push({ mesh, box: b });
  }

  /** A plug: two glowing slabs that close the corridor mouth while its chamber is locked and peel apart when it is cleared (doorAnim.ts). */
  private addDoor(chamber: string, box: { x: number; z: number; hx: number; hz: number }, seed: number, lowfx: boolean): void {
    const { door } = this.tune;
    const alongZ = box.hz > box.hx;
    const len = (alongZ ? box.hz : box.hx) * 2;
    const thick = (alongZ ? box.hx : box.hz) * 2;
    const size: [number, number, number] = alongZ ? [thick, door.height, len / 2] : [len / 2, door.height, thick];
    const mat = new THREE.MeshStandardMaterial({ color: door.color, emissive: door.color, emissiveIntensity: door.glow, roughness: 0.5 });
    const half = (k: number): THREE.Mesh => {
      const geo = lumpyBox(size, 0.12, 0.8, 300 + seed + k * 17, lowfx ? 1.5 : 3);
      const mesh = new THREE.Mesh(geo, mat);
      this.group.add(mesh);
      this.disposables.push(geo);
      return mesh;
    };
    const halves: [THREE.Mesh, THREE.Mesh] = [half(0), half(1)];
    // the way out of the chamber: away from its centre along the corridor
    const c = this.level.chambers.find((q) => q.id === chamber);
    const dx = c ? box.x - c.cx : 0;
    const dz = c ? box.z - c.cz : 0;
    const out: [number, number] = alongZ ? [Math.sign(dx) || 1, 0] : [0, Math.sign(dz) || 1];
    const view: DoorView = { chamber, halves, mat, alongZ, len, x: box.x, z: box.z, out, hx: box.hx, hz: box.hz, clock: new DoorClock(() => this.interact().door), shown: true, strip: null };
    this.doors.push(view);
    // a plug between the camera and the cell fades like a wall does (both halves share the one material, so the one mesh stands for the door)
    this.fadeables.push({ mesh: halves[0], box: { pos: [box.x, door.height / 2, box.z], size: [box.hx * 2, door.height, box.hz * 2], kind: 'door' } });
    this.disposables.push(mat);
  }

  /** Poses the two halves for a frame: slid apart and thinned by `peel`, hot or cool, with the slam's overshoot. */
  private poseDoor(d: DoorView, f: DoorFrame): void {
    const { door } = this.tune;
    const { slide, hot, cool } = this.interact().door;
    const half = d.len / 2;
    const sAlong = 1 - 0.85 * f.peel;
    const sUp = (1 - 0.7 * f.peel) * (1 + 0.1 * f.slam);
    const sThick = 1 + 0.35 * f.slam;
    const off = half / 2 + f.peel * slide * half;
    d.halves.forEach((m, k) => {
      const side = k === 0 ? -1 : 1;
      m.visible = f.visible;
      const along = side * off;
      m.position.set(d.x + (d.alongZ ? 0 : along), (door.height * sUp) / 2, d.z + (d.alongZ ? along : 0));
      if (d.alongZ) m.scale.set(sThick, sUp, sAlong);
      else m.scale.set(sAlong, sUp, sThick);
    });
    d.mat.color.copy(colorOf(hot)).lerp(colorOf(cool), f.cool);
    d.mat.emissive.copy(d.mat.color);
    d.mat.emissiveIntensity = f.glow;
  }

  /** Acid: the same soft puddle the lobbers leave, sized to the zone; it breathes, with bubbles rising in it. */
  private acidPool(h: LevelDef['hazards'][number], lowfx: boolean): THREE.Group {
    const look = this.tune.hazard.acid;
    const g = new THREE.Group();
    this.puddle ??= puddleTexture();
    const geo = new THREE.PlaneGeometry(h.w * 1.15, h.d * 1.15).rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({ map: this.puddle, color: look.color, transparent: true, opacity: look.opacity, depthWrite: false });
    const pool = new THREE.Mesh(geo, mat);
    pool.position.set(h.x, 0.05, h.z);
    pool.renderOrder = 2;
    g.add(pool);
    this.acid.push(mat);
    this.disposables.push(geo, mat);
    if (!lowfx) {
      const bubbleGeo = new THREE.SphereGeometry(0.12, 8, 6);
      const bubbleMat = new THREE.MeshBasicMaterial({ color: look.color, transparent: true, opacity: 0.85 });
      this.disposables.push(bubbleGeo, bubbleMat);
      const count = Math.max(2, Math.round((h.w * h.d) / 4));
      for (let i = 0; i < count; i++) {
        const mesh = new THREE.Mesh(bubbleGeo, bubbleMat);
        const x = h.x + (hashf(h.x + i, h.z) - 0.5) * (h.w - 1);
        const z = h.z + (hashf(h.z + i, h.x) - 0.5) * (h.d - 1);
        g.add(mesh);
        this.bubbles.push({ mesh, x, z, phase: hashf(i, h.x * 3 + h.z), speed: 0.35 + hashf(h.z, i) * 0.4 });
      }
    }
    return g;
  }

  /** Spikes: a dark bed with a grid of glowing-tipped cones, so the danger reads from the fixed camera. */
  private spikeBed(h: LevelDef['hazards'][number]): THREE.Group {
    const look = this.tune.hazard.spikes;
    const g = new THREE.Group();
    const baseGeo = roundedRect(h.w, h.d, Math.min(h.w, h.d) * 0.2);
    const baseMat = new THREE.MeshStandardMaterial({ color: look.color, roughness: 0.8 });
    const base = new THREE.Mesh(baseGeo, baseMat);
    base.position.set(h.x, 0.03, h.z);
    g.add(base);
    const cone = new THREE.ConeGeometry(0.17, 0.75, 5);
    const coneMat = new THREE.MeshStandardMaterial({ color: look.color, emissive: look.tip, emissiveIntensity: look.glow, roughness: 0.4 });
    const cols = Math.max(2, Math.round(h.w / 0.75));
    const rows = Math.max(2, Math.round(h.d / 0.75));
    const spikes = new THREE.InstancedMesh(cone, coneMat, cols * rows);
    const m = new THREE.Matrix4();
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const x = h.x - h.w / 2 + ((i + 0.5 + (hashf(i, j + h.x) - 0.5) * 0.4) * h.w) / cols;
        const z = h.z - h.d / 2 + ((j + 0.5 + (hashf(j, i + h.z) - 0.5) * 0.4) * h.d) / rows;
        const s = 0.7 + hashf(i * 7, j * 3) * 0.7;
        m.makeScale(1, s, 1).setPosition(x, 0.375 * s, z);
        spikes.setMatrixAt(i * rows + j, m);
      }
    }
    g.add(spikes);
    this.disposables.push(baseGeo, baseMat, cone, coneMat, spikes);
    return g;
  }

  /** A cyst: a swollen, glowing sac with a light inside it, ringed on the floor, that pulses until it is burst. */
  private addChest(c: LevelDef['chests'][number]): void {
    const look = this.tune.chest;
    const r = c.size * 0.55;
    const geo = new THREE.IcosahedronGeometry(r, 4);
    const pos = geo.attributes.position!;
    for (let i = 0; i < pos.count; i++) {
      // a few soft lumps, so it reads as a swollen sac and not a ball
      const [x, y, z] = [pos.getX(i) / r, pos.getY(i) / r, pos.getZ(i) / r];
      const k = 1 + 0.07 * Math.sin(x * 5 + c.x) * Math.sin(y * 4.3 + c.z) + 0.05 * Math.sin(z * 6.1 + x * 3);
      pos.setXYZ(i, x * r * k, y * r * k, z * r * k);
    }
    geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: look.color, emissive: look.color, emissiveIntensity: look.glow, roughness: 0.3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.castShadow = true;
    const g = new THREE.Group();
    g.position.set(c.x, 0, c.z);
    mesh.position.y = c.size * 0.45;
    // the glow around and through the sac, and a ring on the floor: it asks to be hit
    const glow = this.glowTexture();
    const coreMat = new THREE.SpriteMaterial({ map: glow, color: look.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    const core = new THREE.Sprite(coreMat);
    core.position.y = mesh.position.y;
    const ringGeo = new THREE.RingGeometry(c.size * 0.85, c.size * 1.0, 40).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: look.color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.05;
    g.add(mesh, core, ring);
    this.group.add(g);
    this.chests.push({ group: g, mesh, mat, core, coreMat, ringMat, squash: 0, flash: 0, state: 'live', t: 0, phase: hashf(c.x, c.z) * 6.28, size: c.size });
    this.disposables.push(geo, mat, coreMat, ringGeo, ringMat);
  }

  /** The Gene Shaper: a glass-dark vat on a plinth with a DNA helix turning in it, a glow, and a ring on the floor that marks where E works. */
  private addShaper(at: NonNullable<LevelDef['shop']>): void {
    const color = '#7ff0d4';
    const g = new THREE.Group();
    g.position.set(at.x, 0, at.z);
    const plinthGeo = new THREE.CylinderGeometry(1.1, 1.3, 0.5, 24);
    const plinthMat = new THREE.MeshStandardMaterial({ color: '#2a1626', roughness: 0.6, metalness: 0.2 });
    const plinth = new THREE.Mesh(plinthGeo, plinthMat);
    plinth.position.y = 0.25;
    plinth.castShadow = true;
    const vatGeo = new THREE.CylinderGeometry(0.75, 0.75, 2.2, 24, 1, true);
    const vatMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.25, transparent: true, opacity: 0.18, side: THREE.DoubleSide, depthWrite: false });
    const vat = new THREE.Mesh(vatGeo, vatMat);
    vat.position.y = 1.6;
    const helixGeo = new THREE.TorusKnotGeometry(0.38, 0.09, 96, 10, 2, 5);
    const helixMat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 1.1, roughness: 0.35 });
    const helix = new THREE.Mesh(helixGeo, helixMat);
    helix.position.y = 1.6;
    helix.scale.set(1, 1.5, 1);
    const glowMat = new THREE.SpriteMaterial({ map: this.glowTexture(), color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.6 });
    const glow = new THREE.Sprite(glowMat);
    glow.position.y = 1.6;
    glow.scale.setScalar(4);
    const ringGeo = new THREE.RingGeometry(2.4, 2.6, 48).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.4 });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.05;
    // the sign over the vat: the room reads as a shop from across the chamber
    const signTex = this.signTexture('GENE SHAPER', color);
    const signMat = new THREE.SpriteMaterial({ map: signTex, transparent: true, depthWrite: false });
    const sign = new THREE.Sprite(signMat);
    sign.position.y = 3.1;
    sign.scale.set(3.2, 0.8, 1);
    g.add(plinth, vat, helix, glow, ring, sign);
    this.group.add(g);
    this.shaper = { helix, glow, glowMat, ringMat, hot: 0, denied: 0 };
    this.disposables.push(plinthGeo, plinthMat, vatGeo, vatMat, helixGeo, helixMat, glowMat, ringGeo, ringMat, signMat);
  }

  /** The machine flares for a moment (a card was bought). */
  flareShaper(): void {
    if (this.shaper) this.shaper.hot = 1;
  }

  /** The machine flickers red for a moment (a card was too dear). */
  denyShaper(): void {
    if (this.shaper) this.shaper.denied = 1;
  }

  /** A sign: `text` in `color` on a dark plate, for a sprite. */
  private signTexture(text: string, color: string): THREE.Texture {
    const c = document.createElement('canvas');
    c.width = 512;
    c.height = 128;
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(20,8,16,0.78)';
    g.beginPath();
    g.roundRect(6, 6, 500, 116, 18);
    g.fill();
    g.strokeStyle = color;
    g.lineWidth = 4;
    g.stroke();
    g.fillStyle = color;
    g.font = '700 58px ui-monospace, monospace';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 256, 68);
    const tex = new THREE.CanvasTexture(c);
    this.tex.push(tex);
    return tex;
  }

  /** A swing landed on cyst `index`: it squashes and flares, and shakes a little. */
  hitChest(index: number): void {
    const c = this.chests[index];
    if (c && c.state === 'live') c.squash = c.flash = 1;
  }

  /** The cyst's last hit: it swells and flares white, then bursts (the `chestBurst` cue, at the end of the swell). */
  breakChest(index: number): void {
    const c = this.chests[index];
    if (c && c.state === 'live') {
      c.state = 'swell';
      c.t = 0;
    }
  }

  /** Slam or open the plug of every chamber `locked` says is shut or open. `snap` sets them without the animation (a new level). */
  setLocked(locked: (chamber: string) => boolean, snap = false): void {
    for (const d of this.doors) {
      const want = locked(d.chamber);
      if (snap) {
        d.clock.snap(want);
        this.poseDoor(d, d.clock.step(0).frame);
      } else if (want) d.clock.lock();
      else d.clock.unlock();
    }
  }

  /** Acid breathes, bubbles rise, cysts pulse and squash, doors slam and peel. `time` is the scene clock, `dt` the frame. */
  update(time: number, dt: number): void {
    const { acid } = this.tune.hazard;
    const { chest } = this.tune;
    const it = this.interact();
    for (const m of this.acid) m.opacity = acid.opacity * (0.9 + 0.1 * Math.sin(time * 2.2));
    for (const b of this.bubbles) {
      const t = (time * b.speed + b.phase) % 1;
      b.mesh.position.set(b.x, 0.08 + t * 0.5, b.z);
      b.mesh.scale.setScalar(Math.sin(t * Math.PI));
    }
    if (this.shaper) {
      const m = this.shaper;
      m.hot = Math.max(0, m.hot - dt * 2);
      m.helix.rotation.y = time * 0.9;
      m.helix.position.y = 1.6 + Math.sin(time * 1.4) * 0.06;
      m.glowMat.opacity = 0.45 + 0.15 * Math.sin(time * 2) + m.hot * 0.5;
      m.glow.scale.setScalar(4 + m.hot * 1.5);
      m.ringMat.opacity = 0.3 + 0.15 * Math.sin(time * 2.6) + m.hot * 0.4;
      // a denied buy flickers the ring and glow red, then they settle back to the vat's colour
      m.denied = Math.max(0, m.denied - dt * 2.5);
      const flick = m.denied > 0 && Math.sin(m.denied * 40) > 0 ? m.denied : 0;
      m.ringMat.color.set(flick ? '#ff4a4a' : '#7ff0d4');
      m.glowMat.color.set(flick ? '#ff4a4a' : '#7ff0d4');
    }
    for (const c of this.chests) {
      if (c.state === 'gone') continue;
      c.squash = Math.max(0, c.squash - dt * 5);
      c.flash = Math.max(0, c.flash - dt * 6);
      const beat = 0.5 + 0.5 * Math.sin(time * chest.pulseHz * Math.PI * 2 + c.phase);
      const s = 1 + 0.05 * Math.sin(time * chest.pulseHz * Math.PI * 2);
      let k = 0; // 0..1 toward the burst
      if (c.state === 'swell') {
        c.t += dt;
        k = Math.min(1, c.t / it.chest.swell);
        if (k >= 1) {
          c.state = 'gone';
          c.group.visible = false;
          this.onFx?.({ kind: 'chestBurst', index: this.chests.indexOf(c), x: c.group.position.x, y: c.size * 0.45, z: c.group.position.z });
          continue;
        }
      }
      const grow = 1 + (it.chest.swellScale - 1) * (1 - (1 - k) ** 2);
      const sq = c.squash;
      c.mesh.scale.set(s * grow * (1 + 0.25 * sq), s * grow * (1 - 0.3 * sq), s * grow * (1 + 0.25 * sq));
      c.mesh.position.x = Math.sin(time * 70) * 0.05 * c.flash;
      const white = Math.max(c.flash, k);
      c.mat.emissive.copy(colorOf(chest.color)).lerp(colorOf(it.chest.flash), white);
      c.mat.emissiveIntensity = chest.glow + white * 1.8;
      c.coreMat.opacity = it.chest.core.opacity * (0.6 + 0.4 * beat + c.flash + k);
      c.core.scale.setScalar(it.chest.core.size * (1 + 0.3 * k));
      c.ringMat.opacity = 0.25 + 0.25 * beat;
    }
    // the plugs
    let scrolled = false;
    for (const d of this.doors) {
      const { frame, landed } = d.clock.step(dt);
      if (frame.visible || d.shown) this.poseDoor(d, frame); // a door that is gone stays posed as it was
      d.shown = frame.visible;
      const at = { x: d.x, z: d.z, hx: d.hx, hz: d.hz };
      if (landed) this.onFx?.({ kind: 'doorClose', ...at, color: it.door.hot });
      if (frame.peelStarts) {
        this.onFx?.({ kind: 'doorOpen', ...at, color: it.door.cool });
        this.startStrip(d);
      }
      if (d.strip) scrolled = this.stepStrip(d.strip, dt, it.door.path) || scrolled;
    }
    if (scrolled && this.chevrons) this.chevrons.offset.x -= dt * 0.6;
  }

  /** The soft round glow every sac and strip shares. */
  private glowTexture(): THREE.Texture {
    if (this.glow) return this.glow;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.35, 'rgba(255,255,255,0.35)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.glow = new THREE.CanvasTexture(c);
    this.tex.push(this.glow);
    return this.glow;
  }

  /** The chevron strip a door leaves on the floor, pointing out of the chamber and fading (the first time a door opens builds the textures). */
  private startStrip(d: DoorView): void {
    const { path, cool } = this.interact().door;
    if (path.time <= 0) return;
    if (!this.chevrons) {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const g = c.getContext('2d')!;
      g.strokeStyle = '#fff';
      g.lineWidth = 14;
      g.lineCap = g.lineJoin = 'round';
      g.shadowColor = '#fff';
      g.shadowBlur = 12;
      g.beginPath();
      g.moveTo(40, 26);
      g.lineTo(84, 64);
      g.lineTo(40, 102);
      g.stroke();
      this.chevrons = new THREE.CanvasTexture(c);
      this.chevrons.wrapS = THREE.RepeatWrapping;
      this.chevrons.wrapT = THREE.RepeatWrapping;
      this.chevrons.repeat.set(path.length / CHEVRON, d.len / CHEVRON);
      const a = document.createElement('canvas');
      a.width = 128;
      a.height = 4;
      const ag = a.getContext('2d')!;
      const grad = ag.createLinearGradient(0, 0, 128, 0);
      grad.addColorStop(0, '#fff');
      grad.addColorStop(1, '#000');
      ag.fillStyle = grad;
      ag.fillRect(0, 0, 128, 4);
      this.fade = new THREE.CanvasTexture(a);
      this.tex.push(this.chevrons, this.fade);
    }
    if (!d.strip) {
      const geo = new THREE.PlaneGeometry(path.length, d.len).rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({ map: this.chevrons, alphaMap: this.fade, color: cool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.rotation.y = Math.atan2(-d.out[1], d.out[0]);
      mesh.position.set(d.x + (d.out[0] * path.length) / 2, 0.06, d.z + (d.out[1] * path.length) / 2);
      mesh.renderOrder = 2;
      this.group.add(mesh);
      this.disposables.push(geo, mat);
      d.strip = { mesh, mat, t: 0 };
    }
    d.strip.t = 0;
    d.strip.mesh.visible = true;
  }

  /** Fades the strip in, holds, out. True while it still shows. */
  private stepStrip(s: NonNullable<DoorView['strip']>, dt: number, path: InteractTuning['door']['path']): boolean {
    if (!s.mesh.visible) return false;
    s.t += dt;
    const u = s.t / path.time;
    if (u >= 1) {
      s.mesh.visible = false;
      return false;
    }
    s.mat.opacity = path.opacity * Math.min(1, s.t / 0.25) * Math.min(1, (1 - u) / 0.35);
    return true;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    for (const t of this.tex) t.dispose();
    this.puddle?.dispose();
    this.dressing?.dispose();
    // a wall's or pillar's material and rim light belong to the Environment, which drops them in disposeBoxes; a door's are in `disposables`
    for (const f of this.fadeables) if (f.box.kind !== 'door') f.mesh.geometry.dispose();
    this.group.removeFromParent();
  }
}

function wallBox(w: Wall): Fadeable['box'] & { inward: readonly [number, number] } {
  const { box, height } = w;
  return { pos: [box.x, height / 2, box.z], size: [box.hx * 2, height, box.hz * 2], kind: 'wall', inward: INWARD[w.side] };
}
