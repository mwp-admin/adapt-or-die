// Run sites: what a body part offers when you go into it on the body map. Each site is a run with its own resources, boss and size.
// Pure and seeded (no DOM, no Three): the same seed and data always roll the same sites, so tests can pin them.
import type { Rng } from './town';
import type { IncursionDef, SiteDef } from './schema';

/** Most sites a body part shows: the zoomed map has this many spots (body_map.layout.json `siteSlots`). */
export const MAX_SITES = 6;

/** 32-bit seed from a string and a number (FNV-1a), so each part rolls from its own stream of one visit's seed. */
export function seedOf(text: string, seed: number): number {
  let h = 0x811c9dc5 ^ seed;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

export function seededRng(seed: number): Rng {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const between = ([lo, hi]: readonly [number, number], rng: Rng): number => lo + Math.floor(rng() * (hi - lo + 1));

function shuffled<T>(list: readonly T[], rng: Rng): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

/** The resource ids a site of this body part can carry. */
export function resourcePool(inc: IncursionDef): string[] {
  return inc.sites.resources ?? Object.keys(inc.loot);
}

/**
 * Roll the sites of one body part. `bosses` is the part's unlocked boss pool. On the part's first visit the first site
 * fights `firstBoss`, whatever the roll. At most `slots` sites come back (the zoomed map has that many spots).
 * `sites.names[i]` is the name of the map spot `i` (body_map.shapes.json, same order), so a site takes the name of the
 * spot it sits on: the roll picks distinct spots and each site's `slot` is its spot.
 */
export function rollSites(inc: IncursionDef, bosses: readonly string[], slots: number, rng: Rng, firstVisit = false): SiteDef[] {
  const cfg = inc.sites;
  const pool = resourcePool(inc);
  const count = Math.min(slots, between(cfg.count, rng));
  const per: [number, number] = [Math.min(cfg.perSite[0], pool.length), Math.min(cfg.perSite[1], pool.length)];
  const spots = shuffled(
    cfg.names.map((_, i) => i),
    rng,
  );
  const out: SiteDef[] = [];
  for (let i = 0; i < count; i++) {
    const boss = (firstVisit && i === 0 ? inc.firstBoss : undefined) ?? bosses[Math.min(bosses.length - 1, Math.floor(rng() * bosses.length))];
    if (!boss) break;
    const slot = spots[i] ?? i;
    out.push({
      id: `${inc.id}_${i + 1}`,
      region: inc.id,
      name: cfg.names[slot] ?? `Site ${String.fromCharCode(65 + (i % 26))}`,
      slot,
      resources: shuffled(pool, rng).slice(0, between(per, rng)),
      boss,
      size: cfg.sizeSpread ? between([-cfg.sizeSpread, cfg.sizeSpread], rng) : 0,
    });
  }
  return out;
}

/** The incursion's level, made smaller or bigger by a site's `size`: chambers move by `size`, branches by half of it, packs by two per step. */
export function siteLevel(level: NonNullable<IncursionDef['level']>, size: number): NonNullable<IncursionDef['level']> {
  const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));
  const half = Math.trunc(size / 2);
  return {
    chambers: [clamp(level.chambers[0] + size, 2, 8), clamp(level.chambers[1] + size, 2, 8)],
    branches: [clamp(level.branches[0] + half, 0, 3), clamp(level.branches[1] + half, 0, 3)],
    ...(level.packs === undefined ? {} : { packs: clamp(level.packs + size * 2, 1, 30) }),
  };
}
