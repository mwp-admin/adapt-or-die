// DNA economy: drops on the floor, magnet + pickup, the pouch (a currency spent at the Gene Shaper), and the card pool.
// Pure (no three, no DOM): main.ts feeds it positions and shows the result. All numbers
// come from tuning/dna.json, read through a getter so hot reload applies.
import type { AdaptationDef, Character, CharacterDef, Tuning, Vec3 } from '../../core';

export type DnaTuning = Tuning['dna'];

export interface DnaDrop extends Vec3 {
  value: number;
  /** the germ's body colour, so the orb shows what it is made of */
  color?: string;
}

export interface Owned {
  id: string;
  rank: number;
}

export class DnaSystem {
  readonly drops: DnaDrop[] = [];
  /** DNA in the pouch: the run's currency, spent at the Gene Shaper */
  balance = 0;
  /** total collected, for the HUD / retro */
  collected = 0;
  /** what a pickup is worth (a Gym perk: 1.25 = +25%); the remainder carries over so small orbs still add up */
  gainMul = 1;
  private carry = 0;

  constructor(
    private tuning: () => DnaTuning,
    private random: () => number = Math.random,
  ) {}

  /** New run: no drops, an empty pouch. */
  reset(): void {
    this.drops.length = 0;
    this.balance = this.collected = 0;
    this.carry = 0;
  }

  drop(at: Vec3, value: number, color?: string): void {
    if (value > 0) this.drops.push({ x: at.x, y: at.y, z: at.z, value, ...(color ? { color } : {}) });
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
    if (got > 0 && this.gainMul !== 1) {
      const scaled = got * this.gainMul + this.carry;
      got = Math.floor(scaled + 1e-9);
      this.carry = scaled - got;
    }
    if (got > 0) this.add(got);
    return got;
  }

  /** Adds DNA to the pouch. */
  add(amount: number): void {
    this.collected += amount;
    this.balance += amount;
  }

  canAfford(price: number): boolean {
    return this.balance >= price;
  }

  /** Pays `price` out of the pouch. False (and nothing taken) if it is short. */
  spend(price: number): boolean {
    if (price < 0 || this.balance < price) return false;
    this.balance -= price;
    return true;
  }

  /** Up to `offer.choices` adaptations that can still gain a rank, at most `maxRisky` of them risky.
   *  The order is a uniform shuffle: what the germs were made of never changes what is offered.
   *  While any adaptation is unowned, at least one of the offered is new (rank-ups fill the rest). */
  offer(all: Iterable<AdaptationDef>, owned: readonly Owned[]): AdaptationDef[] {
    const t = this.tuning().offer;
    const rank = new Map(owned.map((o) => [o.id, o.rank]));
    const pool = [...all].filter((a) => a.offered && (rank.get(a.id) ?? 0) < a.maxRank);
    const key = new Map(pool.map((a) => [a, this.random()]));
    pool.sort((a, b) => key.get(b)! - key.get(a)!);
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

/** Germs (any team but the player's) leave `def.dna` where they die, unless `skip` says the killing was not the player's doing (a boss's adds dying with it). Returns the unsubscribe. */
export function dropOnDeath(dna: DnaSystem, ch: Character, def: Pick<CharacterDef, 'id' | 'team' | 'dna'> & { model?: { color: string } }, position: () => Vec3, skip?: (killer: Character | null) => boolean): () => void {
  return ch.events.on('death', ({ source }) => {
    if (def.team === 'player' || def.dna <= 0 || skip?.(source)) return;
    const p = position();
    dna.drop({ x: p.x, y: p.y + 0.4, z: p.z }, def.dna, def.model?.color);
  });
}
