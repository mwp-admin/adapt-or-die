// A Gym perk in a run: the one upgrade the player picked at the Gym changes one stat of the knight until the run is over.
// Pure numbers on the player's own components (no three, no DOM): main.ts calls `applyBonuses` when a run begins and when it ends.
import type { SlotController } from '../core';
import type { Bonuses } from '../meta';
import type { HealthComponent } from './combat/HealthComponent';
import type { DnaSystem } from './dna/DnaSystem';
import type { MovementStats } from './stats';

/** What a perk changes, and the plain numbers it changes them from. */
export interface PerkRig {
  health: HealthComponent;
  stats: MovementStats;
  slots: SlotController;
  dna: DnaSystem;
  base: { maxHp: number; moveSpeed: number };
}

/** The skill whose uses the Cilia perk adds to. */
export const DASH = 'dash';

/** Sets every perk-driven stat from the plain numbers: no bonuses = the knight as the data defines it. HP is refilled by the run's own restart. */
export function applyBonuses(rig: PerkRig, b: Bonuses): void {
  rig.health.maxHp = rig.base.maxHp + b.maxHp;
  rig.health.hp = Math.min(rig.health.hp, rig.health.maxHp);
  rig.health.takenMul = Math.max(0, 1 + b.damageTaken);
  rig.stats.moveSpeed = rig.base.moveSpeed * (1 + b.moveSpeed);
  rig.slots.setCharges(DASH, 1 + b.dashCharges);
  rig.slots.attackSpeed = 1 + b.attackSpeed;
  rig.dna.gainMul = 1 + b.dnaGain;
}
