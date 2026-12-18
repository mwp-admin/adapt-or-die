// A chained run: after a boss falls the player may enter the bloodstream and fight on in another site, each leg harder than the last.
// Pure (no three, no DOM): the numbers are data/tuning/chain.json; main.ts runs the legs.
import type { ChainTuning } from '../core/content/schema';

/** What depth `depth` multiplies. Depth 1 is the plain numbers. */
export interface DepthScale {
  germHp: number;
  germDamage: number;
  bossHp: number;
  bossDamage: number;
  /** extra germ packs in every fighting chamber */
  extraPacks: number;
}

export function depthScale(tune: ChainTuning, depth: number): DepthScale {
  const legs = Math.max(0, Math.floor(depth) - 1);
  return {
    germHp: 1 + tune.germHp * legs,
    germDamage: 1 + tune.germDamage * legs,
    bossHp: 1 + tune.bossHp * legs,
    bossDamage: 1 + tune.bossDamage * legs,
    extraPacks: Math.min(tune.extraPacksCap, Math.floor(tune.extraPacks * legs)),
  };
}

/** A boss that fell in the chain: what the town pays out for it when the run is settled. */
export interface BeatenBoss {
  incursion: string;
  boss: string;
}

/** Where a run is in its chain: the depth, and the legs it has already won. */
export class Chain {
  depth = 1;
  /** one entry per leg that visited a site (the leg being fought included) */
  visited: string[] = [];
  /** the bosses beaten so far, in order */
  beaten: BeatenBoss[] = [];
  /** fighting chambers in the legs before this one (the recap counts across the chain) */
  chambersBefore = 0;

  /** A new run: depth 1, nothing beaten. `incursion` is where it starts (null for a run that did not come from the map). */
  reset(incursion: string | null): void {
    this.depth = 1;
    this.visited = incursion ? [incursion] : [];
    this.beaten = [];
    this.chambersBefore = 0;
  }

  /** The boss of the leg being fought has fallen. */
  beat(incursion: string | null, boss: string): void {
    if (incursion) this.beaten.push({ incursion, boss });
  }

  /** On to the next leg, in `incursion`; `chambers` is how many fighting chambers the leg just ended had. */
  next(incursion: string, chambers: number): void {
    this.depth++;
    this.visited.push(incursion);
    this.chambersBefore += chambers;
  }
}
