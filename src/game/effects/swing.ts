import { type EffectContext, type EffectDef, num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { inSector } from '../combat/geometry';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { type HitContext, spawnChildren } from './context';

/** The numbers a sector strike reads from its def; the effect type picks the defaults. */
export type StrikeDefaults = { damage: number; radius: number; arc: number; knockback: number; vfx: string };

/** Hit every enemy once in the sector in front of the owner: damage, knockback, `hitTarget`, then `onHit`. */
export function strike(reg: Registry, combat: CombatWorld, ctx: EffectContext, def: EffectDef, defaults: StrikeDefaults): void {
  const owner = ctx.ch;
  const rb = owner.get(RigidbodyComponent);
  const mover = owner.get(MoverComponent);
  const facing = mover.facing;
  const stat = (k: 'damage' | 'radius' | 'arc' | 'knockback') => (def[k] === undefined ? defaults[k] : num(def[k] as number, ctx.vars));
  const [damage, radius, arc, knockback] = [stat('damage'), stat('radius'), stat('arc'), stat('knockback')];
  const origin = rb.position;
  combat.feel.vfx(def.vfx ?? defaults.vfx, origin, { radius, arc, yaw: mover.facingAngle, color: def.color });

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
}

/**
 * `swing`: an instant sector hit in front of the owner (the strike frame of a melee state).
 * Hits every enemy once, emits `hitTarget` on the owner (exitOn), then spawns `onHit` per target.
 */
export function registerSwing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('swing', {
    spawn: (ctx, def) => strike(reg, combat, ctx, def, { damage: 1, radius: 2, arc: 120, knockback: 0, vfx: 'swing' }),
  });
}

/** `shockwave`: the same strike, all the way around (slam impacts). Adaptations match it by its `aoe` tag. */
export function registerShockwave(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shockwave', {
    spawn: (ctx, def) => strike(reg, combat, ctx, def, { damage: 1, radius: 3, arc: 360, knockback: 0, vfx: 'shockwave' }),
  });
}
