import { num, type Registry } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';

/** `damageSelf`: the owner hurts itself (adaptation drawbacks). No source, so it never counts as a kill credit. */
export function registerDamageSelf(reg: Registry): void {
  reg.registerEffect('damageSelf', {
    spawn(ctx, def) {
      const hp = ctx.ch.find(HealthComponent);
      hp?.damage(num((def.damage as number | undefined) ?? 1, ctx.vars), { source: null, dir: { x: 0, z: 0 }, tags: ctx.tags });
    },
  });
}

/** Effect types the data already references but that have no behaviour yet. Replace each with a real one, don't special-case. */
export function registerPlaceholderEffects(reg: Registry): void {
  for (const type of ['hitbox', 'status']) reg.registerEffect(type, { spawn: () => {} });
}
