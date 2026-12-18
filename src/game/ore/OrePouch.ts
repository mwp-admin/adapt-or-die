// The run's ore: pickups on the floor (a magnet draws them in) and the pouch they land in. Pure (no three, no DOM).
// What a break gives comes from the resource's `drop` range (data/meta/resources); the tuning numbers from data/tuning/ore.json.
import type { OreTuning } from '../../core/content/schema';
import { oreYield } from '../fever';

export interface OreDrop {
  x: number;
  y: number;
  z: number;
  resource: string;
  /** where the break threw it from, and the seconds since: it cannot be picked up until it has landed */
  from: { x: number; y: number; z: number };
  age: number;
}

/** What the pouch needs to know of a resource. */
export interface OreResource {
  drop: readonly [number, number];
  color: string;
}

export class OrePouch {
  readonly drops: OreDrop[] = [];
  private readonly held = new Map<string, number>();
  /** pickups collected per resource, before the yield: the pouch holds `oreYield(taken, yieldMul)` */
  private readonly taken = new Map<string, number>();
  /** ore yield multiplier of the run (the Heart's Fever); 1 = every pickup is one ore */
  yieldMul = 1;

  constructor(
    private readonly tuning: () => OreTuning,
    private readonly resource: (id: string) => OreResource | undefined,
    private readonly random: () => number = Math.random,
  ) {}

  /** New run: nothing on the floor, nothing carried. */
  reset(): void {
    this.drops.length = 0;
    this.held.clear();
    this.taken.clear();
  }

  /** The next leg of a chained run: what is on the floor stays behind, what is carried comes along. */
  clearFloor(): void {
    this.drops.length = 0;
  }

  /** What is carried, per resource (only the ones above zero). */
  get carried(): Record<string, number> {
    return Object.fromEntries(this.held);
  }

  count(resource: string): number {
    return this.held.get(resource) ?? 0;
  }

  /** A node of `resource` broke at (x, z): scatter its pickups round it. Returns them (the view throws each out of the node). */
  breakNode(node: { x: number; z: number; size: number; resource: string }): OreDrop[] {
    const def = this.resource(node.resource);
    if (!def) return [];
    const [lo, hi] = def.drop;
    const n = lo + Math.floor(this.random() * (hi - lo + 1));
    const { launch } = this.tuning().pickup;
    const out: OreDrop[] = [];
    const turn = this.random() * Math.PI * 2;
    for (let i = 0; i < n; i++) {
      const a = turn + (i / n) * Math.PI * 2;
      const r = node.size / 2 + launch.spread * (0.55 + 0.45 * this.random());
      const drop: OreDrop = { x: node.x + Math.cos(a) * r, y: 0.45, z: node.z + Math.sin(a) * r, resource: node.resource, from: { x: node.x, y: node.size * 0.5, z: node.z }, age: 0 };
      this.drops.push(drop);
      out.push(drop);
    }
    return out;
  }

  /** Magnets the landed pickups toward `to` and pockets the ones that reach it. Returns what went into the pouch this step. */
  step(dt: number, to: { x: number; z: number }): { resource: string; at: { x: number; y: number; z: number }; /** ore this pickup added to the pouch (rounding can make it 0, 1 or 2 at x1.5) */ amount: number }[] {
    const t = this.tuning().pickup;
    const got: { resource: string; at: { x: number; y: number; z: number }; amount: number }[] = [];
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      d.age += dt;
      if (d.age < t.launch.time) continue;
      const dx = to.x - d.x;
      const dz = to.z - d.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= t.pickupRadius) {
        const taken = (this.taken.get(d.resource) ?? 0) + 1;
        this.taken.set(d.resource, taken);
        const before = this.held.get(d.resource) ?? 0;
        const now = oreYield(taken, this.yieldMul);
        this.held.set(d.resource, now);
        got.push({ resource: d.resource, at: { x: d.x, y: d.y, z: d.z }, amount: now - before });
        this.drops.splice(i, 1);
      } else if (dist <= t.magnetRadius) {
        const move = Math.min(dist, t.magnetSpeed * dt);
        d.x += (dx / dist) * move;
        d.z += (dz / dist) * move;
      }
    }
    return got;
  }
}
