// The germ pack of each chamber, rolled when the level is made (so the same seed is the same level, fights included).
// Pure: germ costs, weights and caps are data/tuning/packs.json; the generator hands over where each chamber sits on the path.
import type { PacksTuning } from '../../core/content/schema';
import type { LevelDef, Slot } from '../../world/level';

export interface PackSpec {
  chamber: string;
  /** germ ids, one entry per germ */
  germs: string[];
  /** what the germs cost in all */
  cost: number;
  /** max-HP multiplier the germs spawn with */
  hpMul: number;
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function weighted<T extends { weight: number }>(items: readonly T[], rand: () => number): T {
  let at = rand() * items.reduce((n, i) => n + i.weight, 0);
  for (const i of items) {
    at -= i.weight;
    if (at < 0) return i;
  }
  return items[items.length - 1]!;
}

/**
 * One pack: `section` (0..1, how far along the path) sets the budget and which germs may appear (`from`). One germ of each
 * kind the section allows is not forced; the budget is spent by weight until nothing else fits, then topped up to `minGerms`.
 */
export function rollPack(tune: PacksTuning, chamber: string, section: number, branch: boolean, rand: () => number): PackSpec {
  let budget = lerp(tune.budget.start, tune.budget.boss, section) * (branch ? tune.branchMul : 1);
  const pool = Object.entries(tune.pool)
    .filter(([, g]) => g.from <= section)
    .map(([id, g]) => ({ id, ...g }))
    .sort((a, b) => a.id.localeCompare(b.id)); // stable order, so a seeded roll is stable
  const counts = new Map<string, number>();
  const germs: string[] = [];
  let cost = 0;
  const add = (g: (typeof pool)[number]): void => {
    germs.push(g.id);
    counts.set(g.id, (counts.get(g.id) ?? 0) + 1);
    budget -= g.cost;
    cost += g.cost;
  };
  const fits = (g: (typeof pool)[number]): boolean => g.cost <= budget && (counts.get(g.id) ?? 0) < g.cap && germs.length < tune.maxGerms;
  for (;;) {
    const fit = pool.filter(fits);
    if (fit.length === 0) break;
    add(weighted(fit, rand));
  }
  while (germs.length < Math.min(tune.minGerms, tune.maxGerms)) {
    const cheap = pool.filter((g) => (counts.get(g.id) ?? 0) < g.cap).sort((a, b) => a.cost - b.cost)[0];
    if (!cheap) break;
    add(cheap);
  }
  return { chamber, germs, cost, hpMul: lerp(1, tune.hpMulAtBoss, section) };
}

/**
 * A pack for every chamber that holds a fight (not the start, not the boss). `extra` more packs (a full roll each) stand in
 * the same chamber on top: the deeper legs of a chained run. Extra rolls come after the first, so depth 1 rolls what it always did.
 */
export function rollPacks(tune: PacksTuning, level: LevelDef, rand: () => number, extra = 0): Map<string, PackSpec> {
  const out = new Map<string, PackSpec>();
  const fights = level.chambers.filter((c) => c.kind === 'combat' || c.kind === 'branch');
  for (const c of fights) out.set(c.id, rollPack(tune, c.id, c.section, c.kind === 'branch', rand));
  // the extra packs are rolled after every first pack, so the first ones are the same at any depth
  for (let i = 0; i < extra; i++) {
    for (const c of fights) {
      const more = rollPack(tune, c.id, c.section, c.kind === 'branch', rand);
      const pack = out.get(c.id)!;
      pack.germs.push(...more.germs);
      pack.cost += more.cost;
    }
  }
  return out;
}

export interface Placed {
  id: string;
  x: number;
  z: number;
}

/**
 * Where each germ of a pack stands: its own spawn slot, preferring slots at least `minDist` from the player. More germs than
 * slots: the extras stand beside a slot (`free` rejects spots that are not floor).
 */
export function placePack(germs: readonly string[], slots: readonly Slot[], player: { x: number; z: number }, minDist: number, free: (x: number, z: number) => boolean, rand: () => number): Placed[] {
  const dist = (s: { x: number; z: number }) => Math.hypot(s.x - player.x, s.z - player.z);
  // far slots first (in random order), then the near ones, nearest-last
  const far = slots.filter((s) => dist(s) >= minDist);
  const near = slots.filter((s) => dist(s) < minDist).sort((a, b) => dist(b) - dist(a));
  const order = [...far.sort(() => rand() - 0.5), ...near];
  const out: Placed[] = [];
  germs.forEach((id, i) => {
    const slot = order[i % Math.max(1, order.length)];
    if (!slot) return;
    if (i < order.length) return void out.push({ id, x: slot.x, z: slot.z });
    for (let t = 0; t < 12; t++) {
      const a = rand() * Math.PI * 2;
      const r = 1.2 + rand() * 1.6;
      const p = { x: slot.x + Math.cos(a) * r, z: slot.z + Math.sin(a) * r };
      if (free(p.x, p.z) && dist(p) >= Math.min(minDist, dist(slot))) return void out.push({ id, ...p });
    }
    out.push({ id, x: slot.x, z: slot.z });
  });
  return out;
}
