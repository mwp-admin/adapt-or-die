// The meshes of a generated level, in the prototype's look: lumpy flesh walls with the vein glow, pillars, the plugs that close a
// chamber, acid pools, spike beds and the cysts. Walls and pillars come from the Environment (its materials, rim light, wall
// shadow and fade); this adds what only a level has.
import * as THREE from 'three';
import type { DressingTuning, LevelTuning } from '../../core/content/schema';
import { puddleTexture } from '../../game/render/Hazards';
import { lumpyBox } from '../../game/render/tissue';
import type { Environment, FloorLayout } from '../../game/render/Environment';
import { scatterDressing } from './dressing';
import type { LevelDef } from './generate';
import { LevelDressing } from './LevelDressing';
import type { Wall } from './walls';

/** A wall or pillar the camera loop fades when it hides the player: the mesh plus the box the fade tests read. */
export interface Fadeable {
  mesh: THREE.Mesh;
  box: { pos: readonly [number, number, number]; size: readonly [number, number, number]; kind: string };
}

const INWARD = { north: [0, 1], south: [0, -1], east: [-1, 0], west: [1, 0] } as const;

/** The floor of a level as the Environment wants it. */
export function floorLayout(level: LevelDef): FloorLayout {
  return {
    y: 0,
    rects: level.floors,
    chambers: level.chambers.map((c) => ({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ })),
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
  private doors: { chamber: string; mesh: THREE.Mesh }[] = [];
  private chests: { mesh: THREE.Mesh; squash: number }[] = [];
  private acid: THREE.MeshBasicMaterial[] = [];
  private bubbles: { mesh: THREE.Mesh; x: number; z: number; phase: number; speed: number }[] = [];
  private disposables: { dispose(): void }[] = [];
  private puddle: THREE.CanvasTexture | null = null;
  /** the props standing in the chambers (none when the level is built without dressing tuning) */
  readonly dressing: LevelDressing | null;

  constructor(
    readonly level: LevelDef,
    private readonly tune: LevelTuning,
    env: Environment,
    lowfx: boolean,
    dressing?: DressingTuning,
  ) {
    const g = this.group;
    let n = 0;

    for (const w of level.walls) this.addBox(env, wallBox(w), n++);
    for (const o of level.obstacles) this.addBox(env, { pos: [o.x, o.h / 2, o.z], size: [o.w, o.h, o.d], kind: 'pillar' }, n++);

    for (const d of level.doors) this.addDoor(d.chamber, d.box, n++, lowfx);
    for (const h of level.hazards) g.add(h.kind === 'acid' ? this.acidPool(h, lowfx) : this.spikeBed(h));
    for (const c of level.chests) this.addChest(c);
    this.dressing = dressing ? new LevelDressing(scatterDressing(level, dressing, lowfx), dressing, env) : null;
    if (this.dressing) g.add(this.dressing.group);
    this.setLocked(() => false);
  }

  private addBox(env: Environment, b: Fadeable['box'] & { inward?: readonly [number, number] }, index: number): void {
    const mesh = env.buildBox(b, index);
    this.group.add(mesh);
    this.fadeables.push({ mesh, box: b });
  }

  /** A plug: a red, glowing slab in the corridor mouth, there only while its chamber is locked. */
  private addDoor(chamber: string, box: { x: number; z: number; hx: number; hz: number }, seed: number, lowfx: boolean): void {
    const { door } = this.tune;
    const geo = lumpyBox([box.hx * 2, door.height, box.hz * 2], 0.12, 0.8, 300 + seed, lowfx ? 1.5 : 3);
    const mat = new THREE.MeshStandardMaterial({ color: door.color, emissive: door.color, emissiveIntensity: door.glow, roughness: 0.5 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(box.x, door.height / 2, box.z);
    this.group.add(mesh);
    this.doors.push({ chamber, mesh });
    // a plug between the camera and the cell fades like a wall does
    this.fadeables.push({ mesh, box: { pos: [box.x, door.height / 2, box.z], size: [box.hx * 2, door.height, box.hz * 2], kind: 'door' } });
    this.disposables.push(geo, mat);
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

  /** A cyst: a swollen, glowing sac that pulses until it is burst. */
  private addChest(c: LevelDef['chests'][number]): void {
    const look = this.tune.chest;
    const geo = new THREE.SphereGeometry(c.size * 0.55, 20, 14);
    const mat = new THREE.MeshStandardMaterial({ color: look.color, emissive: look.color, emissiveIntensity: look.glow, roughness: 0.3 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(c.x, c.size * 0.45, c.z);
    mesh.castShadow = true;
    this.group.add(mesh);
    this.chests.push({ mesh, squash: 0 });
    this.disposables.push(geo, mat);
  }

  /** A swing landed on cyst `index`: it squashes. */
  hitChest(index: number): void {
    const c = this.chests[index];
    if (c) c.squash = 1;
  }

  breakChest(index: number): void {
    const c = this.chests[index];
    if (c) c.mesh.visible = false;
  }

  /** Show the plug of every chamber `locked` says is shut. */
  setLocked(locked: (chamber: string) => boolean): void {
    for (const d of this.doors) d.mesh.visible = locked(d.chamber);
  }

  /** Acid breathes, bubbles rise, cysts pulse and squash. `time` is the scene clock, `dt` the frame. */
  update(time: number, dt: number): void {
    const { acid } = this.tune.hazard;
    const { chest } = this.tune;
    for (const m of this.acid) m.opacity = acid.opacity * (0.9 + 0.1 * Math.sin(time * 2.2));
    for (const b of this.bubbles) {
      const t = (time * b.speed + b.phase) % 1;
      b.mesh.position.set(b.x, 0.08 + t * 0.5, b.z);
      b.mesh.scale.setScalar(Math.sin(t * Math.PI));
    }
    for (const c of this.chests) {
      c.squash = Math.max(0, c.squash - dt * 5);
      const s = 1 + 0.05 * Math.sin(time * chest.pulseHz * Math.PI * 2);
      c.mesh.scale.set(s * (1 + 0.25 * c.squash), s * (1 - 0.3 * c.squash), s * (1 + 0.25 * c.squash));
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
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
