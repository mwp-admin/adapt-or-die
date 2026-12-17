import type { Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { registerHitstop, registerShake } from './feel';
import { registerPlaceholderEffects } from './stubs';
import { registerDamageSelf, registerStatus } from './status';
import { registerShockwave, registerSwing } from './swing';

/** ivy's effect building blocks. Add new types here, never as special cases in skills. */
export function registerCombatEffects(reg: Registry, combat: CombatWorld): void {
  registerSwing(reg, combat);
  registerShockwave(reg, combat);
  registerHitstop(reg);
  registerShake(reg, combat);
  registerStatus(reg);
  registerDamageSelf(reg);
  registerPlaceholderEffects(reg);
}
