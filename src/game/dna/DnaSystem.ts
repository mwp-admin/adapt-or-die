// DNA economy: drops on the floor, magnet + pickup, the meter, and the "pick 1 of 3" offer.
// Pure (no three, no DOM): main.ts feeds it positions and shows the result. All numbers
// come from tuning/dna.json, read through a getter so hot reload applies.
import type { AdaptationDef, Character, CharacterDef, Tuning, Vec3 } from '../../core';

export type DnaTuning = Tuning['dna'];

export interface DnaDrop extends Vec3 {
  value: number;
}

export interface Owned {
  id: string;
  rank: number;
}

export class DnaSystem {
  readonly drops: DnaDrop[] = [];
  /** DNA toward the next pick */
  dna = 0;
  /** picks already earned (0 = none yet) */
  level = 0;
  /** picks earned but not chosen yet */
  pending = 0;
  /** total collected, for the HUD / retro */
  collected = 0;

  constructor(
    private tuning: () => DnaTuning,
    private random: () => number = Math.random,
  ) {}

  /** DNA needed for the next pick. */
  get threshold(): number {
    const t = this.tuning();
    return Math.max(1, Math.round(t.firstPick * t.growth ** this.level));
  }

  /** New run: no drops, no progress. */
  reset(): void {
    this.drops.length = 0;
    this.dna = this.level = this.pending = this.collected = 0;
  }

  get fill(): number {
    return Math.min(1, this.dna / this.threshold);
  }

  drop(at: Vec3, value: number): void {
    if (value > 0) this.drops.push({ x: at.x, y: at.y, z: at.z, value });
  }

  /** Magnets drops toward `to` and collects the ones that reach it. Returns the DNA picked up this step. */
  step(dt: number, to: Vec3): number {
    const t = this.tuning();
    let got = 0;
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      const dx = to.x - d.x;
      const dy = to.y - d.y;
      const dz = to.z - d.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist <= t.pickupRadius) {
        got += d.value;
        this.drops.splice(i, 1);
      } else if (dist <= t.magnetRadius) {
        const move = Math.min(dist, t.magnetSpeed * dt);
        d.x += (dx / dist) * move;
        d.y += (dy / dist) * move;
        d.z += (dz / dist) * move;
      }
    }
    if (got > 0) this.add(got);
    return got;
  }

  /** Adds DNA; every full meter earns one pick (leftover carries over). */
  add(amount: number): void {
    this.collected += amount;
    this.dna += amount;
    while (this.dna >= this.threshold) {
      this.dna -= this.threshold;
      this.level++;
      this.pending++;
    }
  }

  /** Spends one earned pick. False if there was none. */
  consume(): boolean {
    if (this.pending <= 0) return false;
    this.pending--;
    return true;
  }

  /** Up to `offer.choices` adaptations that can still gain a rank, at most `maxRisky` of them risky.
   *  While any adaptation is unowned, at least one of the offered is new (rank-ups fill the rest). */
  offer(all: Iterable<AdaptationDef>, owned: readonly Owned[]): AdaptationDef[] {
    const t = this.tuning().offer;
    const rank = new Map(owned.map((o) => [o.id, o.rank]));
    const pool = [...all].filter((a) => a.offered && (rank.get(a.id) ?? 0) < a.maxRank);
    // Fisher-Yates, so every candidate is equally likely.
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(this.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    // Float one unowned adaptation to the front so every offer shows breadth.
    const firstNew = pool.findIndex((a) => !rank.has(a.id) && (a.risk !== 'risky' || t.maxRisky > 0));
    if (firstNew > 0) pool.unshift(...pool.splice(firstNew, 1));
    const out: AdaptationDef[] = [];
    let risky = 0;
    for (const a of pool) {
      if (out.length >= t.choices) break;
      if (a.risk === 'risky') {
        if (risky >= t.maxRisky) continue;
        risky++;
      }
      out.push(a);
    }
    return out;
  }
}

/** Germs (any team but the player's) leave `def.dna` where they die. Returns the unsubscribe. */
export function dropOnDeath(dna: DnaSystem, ch: Character, def: Pick<CharacterDef, 'team' | 'dna'>, position: () => Vec3): () => void {
  return ch.events.on('death', () => {
    if (def.team === 'player' || def.dna <= 0) return;
    const p = position();
    dna.drop({ x: p.x, y: p.y + 0.4, z: p.z }, def.dna);
  });
}
