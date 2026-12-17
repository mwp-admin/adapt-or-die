// "You become what you eat": every adaptation the cell owns grows a procedural part on its body
// (data/adaptations/*.json `look`, rolled ones get theirs from tuning/gen.json). Ranks grow the part.
// A new look is a JSON entry; a new kind of part is one builder in PARTS + its name in LOOK_PARTS.
import * as THREE from 'three';
import { resolveRank, type AdaptationDef } from '../../core';
import type { AdaptTuning, LookDef } from '../../core/content/schema';
import { elastic, pulse } from '../adaptMoment';

type Part = LookDef['part'];
type At = NonNullable<LookDef['at']>;

/** A look with its rank applied: plain numbers, ready to build. */
export interface ResolvedLook {
  part: Part;
  color: string;
  count: number;
  size: number;
  at: At;
  /** how many looks of this part came before (so two halos nest instead of overlapping) */
  index: number;
  /** 0..1 from the adaptation id: each one starts at its own angle and phase */
  seed: number;
  from: string;
  /** the owning adaptation's rank (the tint follows the highest) */
  rank: number;
}

const MAX_COUNT = 24;
const MAX_SIZE = 3;
const DEFAULTS: Record<Part, { count: number; at: At }> = {
  spikes: { count: 6, at: 'around' },
  bumps: { count: 4, at: 'top' },
  halo: { count: 1, at: 'around' },
  tail: { count: 1, at: 'back' },
  orbs: { count: 2, at: 'around' },
  glow: { count: 1, at: 'around' },
};

/** A per-rank array picks its entry for `rank`; a plain number is `grown` per extra rank. */
const atRank = (v: number | number[], rank: number, grown: (n: number) => number): number =>
  Array.isArray(v) ? (resolveRank(v, rank) as unknown as number) : grown(v);

function hash01(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10000) / 10000;
}

/** What the cell should look like for what it owns. Per-rank arrays pick by rank; plain numbers grow by `grow` per extra rank. */
export function resolveLooks(
  owned: readonly { id: string; rank: number }[],
  defs: { get(id: string): AdaptationDef | undefined },
): ResolvedLook[] {
  const out: ResolvedLook[] = [];
  const seen: Partial<Record<Part, number>> = {};
  for (const { id, rank } of owned) {
    for (const look of defs.get(id)?.look ?? []) {
      const d = DEFAULTS[look.part];
      const extra = Math.max(0, rank - 1);
      const count = look.count ?? d.count;
      const size = look.size ?? 1;
      const index = seen[look.part] ?? 0;
      seen[look.part] = index + 1;
      out.push({
        part: look.part,
        color: look.color,
        count: Math.min(MAX_COUNT, Math.round(atRank(count, rank, (n) => n * (1 + look.grow * extra)))),
        size: Math.min(MAX_SIZE, atRank(size, rank, (n) => n * (1 + look.grow * 0.4 * extra))),
        at: look.at ?? d.at,
        index,
        seed: hash01(id),
        from: id,
        rank,
      });
    }
  }
  return out;
}

/** What a builder hands back: the thing to add, and how it moves (if it does). */
interface Built {
  obj: THREE.Object3D;
  update?(time: number): void;
}
type Builder = (look: ResolvedLook, r: number) => Built;

const Y = new THREE.Vector3(0, 1, 0);
const GOLDEN = Math.PI * (3 - Math.sqrt(5));
/** The lowest elevation (rad) a `top` part reaches. */
const TOP_LOW = 0.35;
/** How far the body colour moves toward the dominant adaptation's colour. */
const TINT = 0.35;

/** `n` unit directions spread over the part of the body `at` names. */
export function layout(n: number, at: At, seed: number): THREE.Vector3[] {
  const dirs: THREE.Vector3[] = [];
  const phase = seed * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const t = n === 1 ? 0 : i / (n - 1) - 0.5; // -0.5..0.5 across the arc
    let yaw: number;
    let elev: number;
    if (at === 'front') {
      yaw = t * 2.2;
      elev = i % 2 ? 0.45 : 0.1;
    } else if (at === 'back') {
      yaw = Math.PI + t * 2.2;
      elev = i % 2 ? 0.45 : 0.1;
    } else if (at === 'top') {
      // Golden-angle spiral over the upper cap: evenly spread in height and angle, so a pile of bumps covers the top instead of ringing it.
      yaw = phase + i * GOLDEN;
      elev = n === 1 ? Math.PI / 2 : Math.asin(1 - ((i + 0.5) / n) * (1 - Math.sin(TOP_LOW)));
    } else {
      yaw = phase + (i / n) * Math.PI * 2;
      elev = i % 2 ? 0.4 : 0;
    }
    dirs.push(new THREE.Vector3(Math.sin(yaw) * Math.cos(elev), Math.sin(elev), Math.cos(yaw) * Math.cos(elev)));
  }
  return dirs;
}

const solid = (color: string) => new THREE.MeshStandardMaterial({ color, roughness: 0.5 });
const light = (color: string, opacity = 1, additive = true) =>
  new THREE.MeshBasicMaterial({ color, transparent: opacity < 1, opacity, depthWrite: opacity >= 1, blending: opacity < 1 && additive ? THREE.AdditiveBlending : THREE.NormalBlending });

export const PARTS: Record<Part, Builder> = {
  spikes(look, r) {
    const g = new THREE.Group();
    const len = 0.85 * r * look.size;
    const geo = new THREE.ConeGeometry(0.2 * r * Math.sqrt(look.size), len, 6);
    const mat = solid(look.color);
    for (const dir of layout(look.count, look.at, look.seed)) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(dir).multiplyScalar(r * 0.9 + len / 2).y += r;
      m.quaternion.setFromUnitVectors(Y, dir);
      g.add(m);
    }
    return { obj: g };
  },
  bumps(look, r) {
    const g = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.27 * r * look.size, 10, 8);
    const mat = solid(look.color);
    for (const dir of layout(look.count, look.at, look.seed)) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(dir).multiplyScalar(r * 0.97).y += r;
      g.add(m);
    }
    return { obj: g };
  },
  orbs(look, r) {
    const g = new THREE.Group();
    const geo = new THREE.SphereGeometry(0.2 * r * look.size, 10, 8);
    const mat = light(look.color);
    const reach = r * (1.45 + 0.25 * look.index);
    for (let i = 0; i < look.count; i++) {
      const a = (i / look.count) * Math.PI * 2;
      const m = new THREE.Mesh(geo, mat);
      m.position.set(Math.sin(a) * reach, r * (1 + 0.25 * (i % 2)), Math.cos(a) * reach);
      g.add(m);
    }
    const dir = look.index % 2 ? -1 : 1;
    return { obj: g, update: (t) => (g.rotation.y = look.seed * 6 + t * 1.8 * dir) };
  },
  halo(look, r) {
    const R = r * (1.2 + 0.22 * look.index) * look.size;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(R, 0.1 * r, 8, 40), light(look.color));
    ring.position.y = r;
    return {
      obj: ring,
      update(t) {
        ring.rotation.x = Math.PI / 2 + 0.18 * Math.sin(t * 2 + look.seed * 6);
        ring.rotation.z = 0.18 * Math.cos(t * 2.3 + look.seed * 6);
      },
    };
  },
  tail(look, r) {
    const g = new THREE.Group();
    const SEGS = 8;
    const mat = solid(look.color);
    const tails: THREE.Mesh[][] = [];
    for (let k = 0; k < look.count; k++) {
      const segs: THREE.Mesh[] = [];
      for (let i = 0; i < SEGS; i++) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(0.27 * r * look.size * (1 - i * 0.09), 8, 6), mat);
        g.add(m);
        segs.push(m);
      }
      tails.push(segs);
    }
    const place = (t: number) =>
      tails.forEach((segs, k) => {
        const spread = (k - (tails.length - 1) / 2) * r * 0.55;
        segs.forEach((m, i) => {
          const along = i / SEGS;
          m.position.set(spread * (1 + along) + Math.sin(t * 6 - i * 0.8 + k + look.seed * 6) * r * 0.22 * along, r * (0.9 - 0.12 * along), -(r * 0.9 + i * r * 0.3 * look.size));
        });
      });
    place(0);
    return { obj: g, update: place };
  },
  glow(look, r) {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(r * (1.07 + 0.05 * look.index), 20, 14), light(look.color, 0.3, false));
    shell.position.y = r;
    const base = Math.min(0.5, 0.3 * look.size);
    return { obj: shell, update: (t) => ((shell.material as THREE.MeshBasicMaterial).opacity = base * (0.7 + 0.3 * Math.sin(t * 3 + look.seed * 6))) };
  },
};

/** The colour of the adaptation held at the highest rank (later picks win ties), or null with no looks. */
export function dominantColor(looks: readonly ResolvedLook[]): string | null {
  let best: ResolvedLook | null = null;
  for (const l of looks) if (!best || l.rank >= best.rank) best = l;
  return best?.color ?? null;
}

/** The parts on one cell. `set` rebuilds them all from what the cell owns now. */
export class CellLook {
  private group = new THREE.Group();
  private updaters: ((time: number) => void)[] = [];
  private time = 0;
  private looks: ResolvedLook[] = [];
  /** each adaptation's parts, scaled about the body's centre by `play` */
  private pivots = new Map<string, THREE.Object3D[]>();
  private playing: { id: string; kind: 'grow' | 'pulse'; age: number }[] = [];

  /** `parent` is the body's inner group (feet at its origin), so squash and facing carry over. */
  constructor(
    parent: THREE.Object3D,
    private radius: number,
    /** the body's material: tinted toward the dominant adaptation's colour, so the whole cell changes */
    private body?: THREE.MeshStandardMaterial,
  ) {
    this.group.name = 'cellLook';
    this.baseColor = body?.color.clone() ?? null;
    parent.add(this.group);
  }

  private baseColor: THREE.Color | null;

  get current(): readonly ResolvedLook[] {
    return this.looks;
  }

  /** Meshes currently on the body (tests, debug). */
  get meshCount(): number {
    let n = 0;
    this.group.traverse((o) => o instanceof THREE.Mesh && n++);
    return n;
  }

  set(looks: ResolvedLook[]): void {
    this.clear();
    this.looks = looks;
    if (this.body && this.baseColor) {
      const c = dominantColor(looks);
      this.body.color.copy(this.baseColor);
      if (c) this.body.color.lerp(new THREE.Color(c), TINT);
    }
    for (const look of looks) {
      const built = PARTS[look.part](look, this.radius);
      // The pivot sits at the body's centre, so scaling a part swells it out of the cell instead of off the floor.
      const pivot = new THREE.Group();
      pivot.position.y = this.radius;
      const inner = new THREE.Group();
      inner.position.y = -this.radius;
      inner.add(built.obj);
      pivot.add(inner);
      this.group.add(pivot);
      const list = this.pivots.get(look.from) ?? [];
      list.push(pivot);
      this.pivots.set(look.from, list);
      if (built.update) {
        built.update(this.time);
        this.updaters.push(built.update);
      }
    }
    this.animate();
  }

  /** Animate what adaptation `id` put on the cell: a new part grows in from nothing, a rank-up pulses. Call after `set`. */
  play(id: string, kind: 'grow' | 'pulse', cfg: () => AdaptTuning): void {
    this.cfg = cfg;
    this.playing = this.playing.filter((p) => p.id !== id);
    this.playing.push({ id, kind, age: 0 });
    this.animate();
  }

  update(dt: number): void {
    this.time += dt;
    for (const u of this.updaters) u(this.time);
    for (const p of this.playing) p.age += dt;
    this.animate();
  }

  private cfg: (() => AdaptTuning) | null = null;

  /** Scales the parts of everything playing; drops what has finished. */
  private animate(): void {
    const cfg = this.cfg?.();
    if (!cfg) return;
    this.playing = this.playing.filter((p) => {
      const { duration } = p.kind === 'grow' ? cfg.grow : cfg.pulse;
      const t = p.age / duration;
      const s = t >= 1 ? 1 : p.kind === 'grow' ? elastic(t, cfg.grow.peak, cfg.grow.wobbles) : pulse(t, cfg.pulse.scale);
      for (const o of this.pivots.get(p.id) ?? []) o.scale.setScalar(Math.max(1e-4, s));
      return t < 1;
    });
  }

  dispose(): void {
    this.clear();
    if (this.body && this.baseColor) this.body.color.copy(this.baseColor);
    this.group.removeFromParent();
  }

  private clear(): void {
    const mats = new Set<THREE.Material>();
    const geos = new Set<THREE.BufferGeometry>();
    this.group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geos.add(o.geometry);
      mats.add(o.material as THREE.Material);
    });
    geos.forEach((g) => g.dispose());
    mats.forEach((m) => m.dispose());
    this.group.clear();
    this.pivots.clear();
    this.updaters = [];
    this.looks = [];
  }
}
