import type { Character, EffectContext, EffectDef, Registry } from '../../core';

/** An effect context that also knows who it hit (set for `onHit` children). */
export interface HitContext extends EffectContext {
  target?: Character;
}

/** Spawn child effects (`onHit`). The adaptation runtime will wrap this for mods; for now it calls the registry. */
export function spawnChildren(reg: Registry, defs: readonly EffectDef[] | undefined, ctx: HitContext): void {
  for (const def of defs ?? []) {
    const type = reg.effects.get(def.type);
    if (!type) throw new Error(`effect type "${def.type}" is not registered`);
    type.spawn({ ...ctx, tags: [...new Set([def.type, ...(def.tags ?? []), ...ctx.tags])] }, def);
  }
}
