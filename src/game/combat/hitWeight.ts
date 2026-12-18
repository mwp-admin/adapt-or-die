import type { HitFeelTuning } from '../../core/content/schema';

/** The shipped numbers (data/tuning/hitfeel.json), for a world built without data. */
export const DEFAULT_HIT_FEEL: HitFeelTuning = {
  id: 'hitfeel',
  weight: { ref: 14, min: 0.6, max: 2, killMul: 1.4 },
  caps: { hitstop: 0.2, shake: 0.7 },
  squash: { amount: 0.22, max: 0.45, time: 0.16 },
  player: { hitstop: 0.05, edge: { color: '#ff2038', peak: 0.7, time: 0.35 } },
};

/** How hard a hit reads: damage over the reference hit, clamped, and heavier when it kills. 1 = a hit of `ref` damage. */
export function hitWeight(t: HitFeelTuning, damage: number, killed = false): number {
  const w = Math.min(t.weight.max, Math.max(t.weight.min, damage / t.weight.ref));
  return killed ? w * t.weight.killMul : w;
}

/** A skill's written hitstop (s) for a hit of this weight, under the cap. */
export function weightedHitstop(t: HitFeelTuning, time: number, weight: number): number {
  return Math.min(t.caps.hitstop, time * weight);
}

/** A skill's written shake for a hit of this weight, under the cap. */
export function weightedShake(t: HitFeelTuning, amount: number, weight: number): number {
  return Math.min(t.caps.shake, amount * weight);
}

/** How long the player's own cell freezes when hit: `player.hitstop` for a hit of this weight, under the same cap as every other hitstop. */
export function playerHitstop(t: HitFeelTuning, weight: number): number {
  return Math.min(t.caps.hitstop, t.player.hitstop * weight);
}

/** Body squash for a hit of this weight. */
export function squashAmount(t: HitFeelTuning, weight: number): number {
  return Math.min(t.squash.max, t.squash.amount * weight);
}
