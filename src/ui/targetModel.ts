// The last-hit enemy bar's brain: which germ the player damaged last, and for how long the bar stays up. No DOM, no clock of its own:
// the game calls step(dt) once a frame, so a paused game keeps the bar where it is.

/** What the bar reads each frame (a HealthComponent has these two). */
export interface TargetHealth {
  hp: number;
  maxHp: number;
}

export interface TargetView {
  name: string;
  /** 0..1 of its health, read live */
  frac: number;
  dead: boolean;
}

/** the bar goes this long after the last hit */
export const TARGET_HOLD = 3;
/** a dead target's bar stays this long, drained to 0, before it goes */
export const TARGET_DEATH_LINGER = 0.8;

export class TargetTracker {
  private cur: { id: unknown; name: string; health: TargetHealth; idle: number; dead: number } | null = null;

  constructor(
    private readonly hold = TARGET_HOLD,
    private readonly linger = TARGET_DEATH_LINGER,
  ) {}

  /** The player landed a hit on `id`: it is the target now, and the hold starts over. */
  hit(id: unknown, name: string, health: TargetHealth): void {
    const c = this.cur;
    if (c && c.id === id) c.idle = 0;
    else this.cur = { id, name, health, idle: 0, dead: 0 };
  }

  step(dt: number): void {
    const c = this.cur;
    if (!c) return;
    c.idle += dt;
    if (c.health.hp <= 0) c.dead += dt;
    else c.dead = 0; // the dummy refills, and a revived germ is a target again
    if (c.idle >= this.hold || c.dead >= this.linger) this.cur = null;
  }

  /** the target to show now, or null */
  view(): TargetView | null {
    const c = this.cur;
    if (!c) return null;
    const { hp, maxHp } = c.health;
    return { name: c.name, frac: maxHp > 0 ? Math.max(0, Math.min(1, hp / maxHp)) : 0, dead: hp <= 0 };
  }

  clear(): void {
    this.cur = null;
  }
}
