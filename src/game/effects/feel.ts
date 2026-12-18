import { num, type Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HealthComponent } from '../combat/HealthComponent';
import { HitstopComponent } from '../combat/HitstopComponent';
import { weightedHitstop, weightedShake } from '../combat/hitWeight';

/** `hitstop`: freezes the owner and (as an onHit child) the victim, never global time. */
export function registerHitstop(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('hitstop', {
    spawn(ctx, def) {
      const written = num((def.time as number | undefined) ?? 0.05, ctx.vars);
      // a hit's weight (onHit children) stretches the written time; a freeze that is not on a hit stays as written
      const time = ctx.origin?.weight === undefined ? written : weightedHitstop(combat.hitFeel(), written, ctx.origin.weight);
      ctx.ch.find(HitstopComponent)?.freeze(time);
      // a victim that just died keeps the written time: its death reaction must not wait on a heavier freeze
      const victim = ctx.origin?.target;
      victim?.find(HitstopComponent)?.freeze(victim.find(HealthComponent)?.alive === false ? written : time);
    },
  });
}

/** `shake`: screen shake; the camera decides how to show `amount`. */
export function registerShake(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shake', {
    spawn: (ctx, def) => {
      const written = num((def.amount as number | undefined) ?? 0.2, ctx.vars);
      combat.feel.shake(ctx.origin?.weight === undefined ? written : weightedShake(combat.hitFeel(), written, ctx.origin.weight));
    },
  });
}

/** `vfx`: a named look on the owner (flash, swell, pop, streak, dust, telegraph). The renderer knows how to draw it. */
export function registerVfx(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('vfx', {
    spawn: (ctx, def) => {
      // a live telegraph re-reads its radius (and the charge) from the action every frame, and lasts until the `until` state starts
      const live = def.live === true && def.radius !== undefined
        ? {
            radiusOf: () => num(def.radius as number, ctx.vars),
            progressOf: () => ctx.vars.charge ?? 1,
            ended: () => {
              const at = ctx.action?.def.states.findIndex((st) => st.name === def.until) ?? -1;
              return at >= 0 && (ctx.action?.stateIndex ?? 0) >= at;
            },
          }
        : {};
      combat.feel.fx(def.vfx as string, ctx.ch, {
        ...live,
        duration: def.duration === undefined ? undefined : num(def.duration as number, ctx.vars),
        color: def.color as string | undefined,
        radius: def.radius === undefined ? undefined : num(def.radius as number, ctx.vars),
        arc: def.arc === undefined ? undefined : num(def.arc as number, ctx.vars),
        width: def.width === undefined ? undefined : num(def.width as number, ctx.vars),
        length: def.length === undefined ? undefined : num(def.length as number, ctx.vars),
        inner: def.inner === undefined ? undefined : num(def.inner as number, ctx.vars),
        outer: def.outer === undefined ? undefined : num(def.outer as number, ctx.vars),
        shape: def.shape as string | undefined,
        part: def.part as string | undefined,
        tier: def.tier as string | undefined,
        size: def.size === undefined ? undefined : num(def.size as number, ctx.vars),
        count: def.count === undefined ? undefined : num(def.count as number, ctx.vars),
        spread: def.spread === undefined ? undefined : num(def.spread as number, ctx.vars),
      });
    },
  });
}

/** `sfx`: plays a preset from tuning/sfx.json (`{"type":"sfx","sfx":"hit","pitch":1.2}`). As an `onHit` child it sounds only when the strike lands. */
export function registerSfx(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('sfx', {
    spawn: (ctx, def) =>
      combat.feel.sfx(def.sfx as string, {
        pitch: def.pitch === undefined ? undefined : num(def.pitch as number, ctx.vars),
        volume: def.volume === undefined ? undefined : num(def.volume as number, ctx.vars),
      }),
  });
}
