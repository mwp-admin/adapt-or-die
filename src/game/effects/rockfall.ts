import type { EffectContext, EffectDef, Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { stat } from './projectile';

/** A rock's landing, before it is a lob: where, and how long to wait before it starts to fall. */
export interface RockSpot {
  x: number;
  z: number;
  delay: number;
}

export interface RockPlan {
  /** floor the rocks land on */
  arena: { x0: number; x1: number; z0: number; z1: number };
  /** rocks spread over the arena, and rocks put round each of `targets` */
  count: number;
  near: number;
  targets: readonly { x: number; z: number }[];
  /** the rock's hit radius: no two circles are closer than `lane` m edge to edge, so there is always a gap to run through */
  radius: number;
  lane: number;
  /** near rocks land between `nearMin` and `nearMax` m from the target, and start first */
  nearMin: number;
  nearMax: number;
  /** the spread rocks start over this many seconds */
  stagger: number;
  rng: () => number;
}

const TRIES = 40;

/**
 * Where a rock rain lands. Near rocks first (round the targets, they start in the first third of the stagger so they
 * hit where the target stood when the slam came), then the rest spread over the arena. A rock that cannot find a spot
 * with a gap to its neighbours is dropped: fewer rocks, never a wall of them.
 */
export function planRocks(p: RockPlan): RockSpot[] {
  const spots: RockSpot[] = [];
  const apart = 2 * p.radius + p.lane;
  const { x0, x1, z0, z1 } = p.arena;
  const margin = p.radius * 0.6;
  const inside = (x: number, z: number) => x >= x0 + margin && x <= x1 - margin && z >= z0 + margin && z <= z1 - margin;
  const free = (x: number, z: number) => inside(x, z) && spots.every((s) => Math.hypot(s.x - x, s.z - z) >= apart);

  for (const t of p.targets) {
    for (let i = 0; i < p.near; i++) {
      for (let k = 0; k < TRIES; k++) {
        const a = p.rng() * Math.PI * 2;
        const d = p.nearMin + p.rng() * (p.nearMax - p.nearMin);
        const x = t.x + Math.cos(a) * d;
        const z = t.z + Math.sin(a) * d;
        if (!free(x, z)) continue;
        spots.push({ x, z, delay: (p.stagger / 3) * p.rng() });
        break;
      }
    }
  }
  for (let i = 0; i < p.count; i++) {
    for (let k = 0; k < TRIES; k++) {
      const x = x0 + margin + p.rng() * (x1 - x0 - 2 * margin);
      const z = z0 + margin + p.rng() * (z1 - z0 - 2 * margin);
      if (!free(x, z)) continue;
      spots.push({ x, z, delay: (p.stagger / 3) * p.rng() + ((p.stagger * 2) / 3) * p.rng() });
      break;
    }
  }
  return spots;
}

/** An effect field that depends on a tag the owner carries: `more: { tag, count, near }` replaces `count` / `near` while the tag is on. */
function pick(ctx: EffectContext, def: EffectDef, key: 'count' | 'near', fallback: number): number {
  const more = def.more as { tag?: string; count?: number; near?: number } | undefined;
  if (more?.tag && ctx.ch.tags.has(more.tag) && more[key] !== undefined) return more[key]!;
  return Math.round(stat(def, ctx, key, fallback));
}

/** Height a rock starts its fall from. */
const SKY = 16;

/**
 * `rockfall`: rocks come down from the sky over the arena. Each rock is a `lob` that falls straight down (`time` s after it
 * starts, which is how long its circle warns on the floor) and spawns the `onGround` effects where it lands: put a
 * `shockwave` there and its radius is both the circle you see and the area that hurts, damage only at the impact.
 * `count` rocks are spread over the arena (`combat.arena`, else `spread` m round the owner), `near` more round each enemy;
 * `more: { tag, count, near }` swaps the numbers in while the owner has that tag (the boss's second phase).
 */
export function registerRockfall(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('rockfall', {
    spawn: (ctx, def) => {
      const owner = ctx.ch.get(RigidbodyComponent).position;
      const onGround = (def.onGround ?? []) as EffectDef[];
      const radius = Math.max(0.5, ...onGround.map((e) => (typeof e.radius === 'number' ? e.radius : 0)));
      const spread = stat(def, ctx, 'spread', 12);
      const arena = combat.arena?.() ?? { x0: owner.x - spread, x1: owner.x + spread, z0: owner.z - spread, z1: owner.z + spread };
      const plan: RockPlan = {
        arena,
        count: pick(ctx, def, 'count', 6),
        near: pick(ctx, def, 'near', 2),
        targets: combat.enemiesOf(ctx.ch).map((e) => combat.position(e)),
        radius,
        lane: stat(def, ctx, 'lane', 2.4),
        nearMin: stat(def, ctx, 'nearMin', 1),
        nearMax: stat(def, ctx, 'nearMax', 3.5),
        stagger: stat(def, ctx, 'stagger', 1.4),
        rng: combat.random,
      };
      const time = Math.max(0.1, stat(def, ctx, 'time', 0.9));
      const size = stat(def, ctx, 'size', 0.8);
      for (const s of planRocks(plan)) {
        combat.transients.lobs.push({
          kind: 'lob',
          ctx,
          def,
          x: s.x,
          y: owner.y + SKY,
          z: s.z,
          from: { x: s.x, y: owner.y + SKY, z: s.z },
          to: { x: s.x, y: owner.y, z: s.z },
          dir: { x: 0, z: 1 },
          time,
          age: 0,
          arc: 0,
          size,
          delay: s.delay,
          trailLife: stat(def, ctx, 'trailLife', 1),
          trailWidth: stat(def, ctx, 'trailWidth', 1),
          color: def.color as string | undefined,
        });
      }
    },
  });
}
