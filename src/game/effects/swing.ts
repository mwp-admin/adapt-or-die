import { type EffectDef, num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { inSector } from '../combat/geometry';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { type HitContext, spawnChildren } from './context';

/** Defaults live here, not in skills: a swing with no numbers is a short poke. */
const DEFAULTS = { damage: 1, radius: 2, arc: 120, knockback: 0 };

/**
 * `swing`: an instant sector hit in front of the owner (the strike frame of a melee state).
 * Hits every enemy once, emits `hitTarget` on the owner (exitOn), then spawns `onHit` per target.
 */
export function registerSwing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('swing', {
    spawn(ctx, def: EffectDef) {
      const owner = ctx.ch;
      const rb = owner.get(RigidbodyComponent);
      const facing = owner.get(MoverComponent).facing;
      const stat = (k: keyof typeof DEFAULTS) => (def[k] === undefined ? DEFAULTS[k] : num(def[k] as number, ctx.vars));
      const [damage, radius, arc, knockback] = [stat('damage'), stat('radius'), stat('arc'), stat('knockback')];
      const origin = rb.position;
      combat.feel.vfx(def.vfx ?? 'swing', origin, { radius, arc, yaw: owner.get(MoverComponent).facingAngle, color: def.color });

      for (const target of combat.enemiesOf(owner)) {
        const trb = target.get(RigidbodyComponent);
        if (!inSector(origin, facing, radius, arc, trb.position, trb.radius)) continue;
        const dx = trb.position.x - origin.x;
        const dz = trb.position.z - origin.z;
        const len = Math.hypot(dx, dz);
        // Dead-centre hits fall back to the swing direction.
        const dir = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: facing.x, z: facing.y };

        target.get(HealthComponent).damage(damage, { source: owner, dir, tags: ctx.tags });
        trb.velocity.x += dir.x * knockback;
        trb.velocity.z += dir.z * knockback;
        owner.events.emit('hitTarget', { target });
        spawnChildren(reg, def.onHit, { ...ctx, target } satisfies HitContext);
      }
    },
  });
}
