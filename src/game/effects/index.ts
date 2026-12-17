import type { Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { registerHitstop, registerShake } from './feel';
import { registerDamageSelf, registerPlaceholderEffects } from './stubs';
import { registerShockwave, registerSwing } from './swing';

/** ivy's effect building blocks. Add new types here, never as special cases in skills. */
export function registerCombatEffects(reg: Registry, combat: CombatWorld): void {
  registerSwing(reg, combat);
  registerShockwave(reg, combat);
  registerHitstop(reg);
  registerShake(reg, combat);
  registerDamageSelf(reg);
  registerPlaceholderEffects(reg);
}
