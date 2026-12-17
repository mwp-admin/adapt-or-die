import type { Registry } from '../../core';

/** Effect types the data already references but that have no behaviour yet. Replace each with a real one, don't special-case. */
export function registerPlaceholderEffects(reg: Registry): void {
  for (const type of ['hitbox']) reg.registerEffect(type, { spawn: () => {} });
}
