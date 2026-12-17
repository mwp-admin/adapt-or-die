// The adapt moment: the beat after a card is picked. Pure timeline (no three, no DOM): `step` runs on real time
// and says how fast the world should run (slow-mo, easing back) and for how long the cell can't be hurt.
// main.ts feeds the time scale to the loop; the part animation and the rings are CellLook.play and Fx.adaptBurst.
import type { Character } from '../core';
import type { AdaptTuning } from '../core/content/schema';

/**
 * 0 -> 1 with an elastic overshoot: a damped swing around 1 that starts at 0 and lands on exactly 1 at t = 1.
 * `peak` is the height of the first overshoot (1.4 = 40% past 1); `wobbles` is how many swings follow it.
 */
export function elastic(t: number, peak: number, wobbles: number): number {
  if (t <= 0) return 0;
  if (t >= 1) return 1;
  const over = peak - 1;
  if (over <= 0) return 1 - (1 - t) * (1 - t);
  const w = (wobbles + 0.25) * Math.PI * 2; // cos(w) = 0, so t = 1 lands on 1
  const peakAt = Math.PI / w;
  const k = -Math.log(Math.min(over, 0.999)) / peakAt;
  return 1 - Math.exp(-k * t) * Math.cos(w * t);
}

/** Scale of a part during a rank-up pulse: 1 -> `peak` -> 1 (t 0..1). */
export function pulse(t: number, peak: number): number {
  if (t <= 0 || t >= 1) return 1;
  return 1 + (peak - 1) * Math.sin(Math.PI * t) * (1 - 0.35 * t);
}

/** What a pick looks and sounds like: the adaptation's colour, and whether it is the dirty kind. */
export interface AdaptInfo {
  color: string;
  risky: boolean;
}

export class AdaptMoment {
  /** seconds since the pick; null when idle */
  private age: number | null = null;
  private release: (() => void)[] = [];

  constructor(
    private ch: Character,
    private tuning: () => AdaptTuning,
  ) {}

  get active(): boolean {
    return this.age !== null;
  }

  /** A pick was confirmed. Restarts the timeline if one is already running. */
  start(): void {
    this.end();
    const t = this.tuning();
    this.age = 0;
    if (t.invulnerable.duration > 0) {
      this.release.push(this.ch.tags.add(t.invulnerable.tag), this.ch.tags.add(t.invulnerable.steadyTag));
    }
  }

  /** The speed the world should run at right now: 1 when idle. */
  timeScale(): number {
    if (this.age === null) return 1;
    const { scale, hold, recover } = this.tuning().slowmo;
    if (this.age < hold) return scale;
    if (recover <= 0 || this.age >= hold + recover) return 1;
    const k = (this.age - hold) / recover;
    return scale + (1 - scale) * k * k * (3 - 2 * k);
  }

  /** `dt` is real frame time. */
  step(dt: number): void {
    if (this.age === null) return;
    this.age += dt;
    const t = this.tuning();
    if (this.age >= t.invulnerable.duration) this.dropTags();
    if (this.age >= t.slowmo.hold + t.slowmo.recover && !this.release.length) this.age = null;
  }

  /** Drops everything at once (restart, death). */
  end(): void {
    this.dropTags();
    this.age = null;
  }

  private dropTags(): void {
    for (const r of this.release) r();
    this.release = [];
  }
}
