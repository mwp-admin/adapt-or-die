import type { Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { registerHitstop, registerSfx, registerShake, registerVfx } from './feel';
import { registerArc } from './arc';
import { registerLob, registerZone } from './lob';
import { registerRockfall } from './rockfall';
import { registerHitbox, registerProjectile, registerRing } from './projectile';
import { registerDamageSelf, registerStatus } from './status';
import { registerSummon } from './summon';
import { registerShockwave, registerSwing } from './swing';

/** ivy's effect building blocks. Add new types here, never as special cases in skills. */
export function registerCombatEffects(reg: Registry, combat: CombatWorld): void {
  registerSwing(reg, combat);
  registerShockwave(reg, combat);
  registerHitstop(reg, combat);
  registerShake(reg, combat);
  registerVfx(reg, combat);
  registerSfx(reg, combat);
  registerStatus(reg, combat);
  registerDamageSelf(reg);
  registerProjectile(reg, combat);
  registerHitbox(reg, combat);
  registerRing(reg, combat);
  registerArc(reg, combat);
  registerLob(reg, combat);
  registerZone(reg, combat);
  registerRockfall(reg, combat);
  registerSummon(reg, combat);
}
