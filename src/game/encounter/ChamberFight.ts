// The fight in one chamber: a spawn ring per germ, the germ appears when its ring runs out, the chamber is cleared when none are left.
// Pure (no three, no DOM): main.ts passes `spawn` and `alive` and draws `pending` as rings on the floor.
import type { Placed } from './packs';

export interface Pending extends Placed {
  /** seconds until the germ appears */
  left: number;
  hpMul: number;
}

export interface FightHooks {
  /** Puts a germ in the world. */
  spawn(id: string, x: number, z: number, hpMul: number): void;
  /** Germs alive now (spawned ones, not rings). */
  alive(): number;
  /** False while the run is over or paused. */
  active(): boolean;
  started?(chamber: string, germs: number): void;
  cleared?(chamber: string): void;
}

export class ChamberFight {
  /** the chamber being fought, null between fights */
  chamber: string | null = null;
  /** rings on the floor, waiting to become germs */
  readonly pending: Pending[] = [];

  constructor(
    private tell: () => number,
    private hooks: FightHooks,
  ) {}

  get fighting(): boolean {
    return this.chamber !== null;
  }

  /** Back to no fight (run restart). Germs are removed by the caller. */
  reset(): void {
    this.chamber = null;
    this.pending.length = 0;
  }

  start(chamber: string, germs: readonly Placed[], hpMul: number): void {
    this.chamber = chamber;
    for (const g of germs) this.pending.push({ ...g, left: this.tell(), hpMul });
    this.hooks.started?.(chamber, germs.length);
  }

  /** Call once per fixed step. */
  update(dt: number): void {
    if (!this.hooks.active() || this.chamber === null) return;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      p.left -= dt;
      if (p.left > 0) continue;
      this.pending.splice(i, 1);
      this.hooks.spawn(p.id, p.x, p.z, p.hpMul);
    }
    if (this.pending.length === 0 && this.hooks.alive() === 0) {
      const done = this.chamber;
      this.chamber = null;
      this.hooks.cleared?.(done);
    }
  }
}
