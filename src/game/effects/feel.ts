import { num, type Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HitstopComponent } from '../combat/HitstopComponent';
import type { HitContext } from './context';

/** `hitstop`: freezes the owner and (as an onHit child) the victim, never global time. */
export function registerHitstop(reg: Registry): void {
  reg.registerEffect('hitstop', {
    spawn(ctx, def) {
      const time = num((def.time as number | undefined) ?? 0.05, ctx.vars);
      ctx.ch.find(HitstopComponent)?.freeze(time);
      (ctx as HitContext).target?.find(HitstopComponent)?.freeze(time);
    },
  });
}

/** `shake`: screen shake; the camera decides how to show `amount`. */
export function registerShake(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shake', {
    spawn: (ctx, def) => combat.feel.shake(num((def.amount as number | undefined) ?? 0.2, ctx.vars)),
  });
}
