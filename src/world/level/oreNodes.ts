// Where the ore goes: a few nodes per chamber, each holding one of the run's resources. Pure, seeded (same seed, same nodes).
import type { OreTuning } from '../../core/content/schema';
import { between, shuffle } from './rng';
import type { Chamber } from './generate';

/** A breakable ore node: solid until `hp` swings have landed. `resource` is an id in data/meta/resources. */
export interface OreNodeDef {
  id: string;
  x: number;
  z: number;
  chamber: string;
  resource: string;
  size: number;
  hp: number;
}

/** What the generator needs to place ore: the numbers, and the resources the run may hold (empty = no nodes). */
export interface OreSpec {
  tune: OreTuning;
  resources: readonly string[];
}

/**
 * `blocked(x, z, pad)` says whether a footprint of radius `pad` at (x, z) touches a lane, obstacle, hazard or cyst; `avoid` are
 * spots to keep clear of (the player's spawn, the germ spawn points).
 */
export function placeOre(
  chambers: readonly Chamber[],
  spec: OreSpec,
  rand: () => number,
  blocked: (x: number, z: number, pad: number) => boolean,
  avoid: readonly { x: number; z: number; r: number }[],
): OreNodeDef[] {
  const { place } = spec.tune;
  if (!spec.resources.length) return [];
  const spots: Omit<OreNodeDef, 'resource' | 'id'>[] = [];
  for (const c of chambers) {
    const want = between(rand, place.perChamber[c.kind]);
    const mine: typeof spots = [];
    for (let n = 0; n < want; n++) {
      for (let t = 0; t < place.tries; t++) {
        const x = c.cx + (rand() * 2 - 1) * (c.halfX - place.edge);
        const z = c.cz + (rand() * 2 - 1) * (c.halfZ - place.edge);
        const r = place.size / 2;
        if (blocked(x, z, r + 0.8)) continue;
        if (avoid.some((a) => Math.hypot(a.x - x, a.z - z) < a.r + r)) continue;
        if ([...mine, ...spots].some((s) => Math.hypot(s.x - x, s.z - z) < place.gap)) continue;
        mine.push({ x, z, chamber: c.id, size: place.size, hp: place.hp });
        break;
      }
    }
    spots.push(...mine);
  }
  // a bag of the run's resources, reshuffled when it runs dry: every resource shows up before any repeats
  let bag: string[] = [];
  return spots.map((s, i) => {
    if (!bag.length) bag = shuffle(spec.resources, rand);
    return { ...s, id: `ore${i}`, resource: bag.pop()! };
  });
}
