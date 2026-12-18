import { type EffectContext, type EffectDef, num, type Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

export const stat = (def: EffectDef, ctx: EffectContext, key: string, fallback: number): number =>
  def[key] === undefined ? fallback : num(def[key] as number, ctx.vars);

/** Where the effect starts and which way it points: the proc's origin, else the owner's feet and facing. */
export function originOf(ctx: EffectContext) {
  const rb = ctx.ch.get(RigidbodyComponent);
  const f = ctx.ch.get(MoverComponent).facing;
  const pos = ctx.origin?.pos ?? rb.position;
  const d = ctx.origin?.dir;
  const dir = d && Math.hypot(d.x, d.z) > 1e-6 ? { x: d.x, z: d.z } : { x: f.x, z: f.y };
  return { pos, dir };
}

/** Degrees between arrows when several fly with no spread of their own (e.g. the multishot upgrade on a bow). */
export const DEFAULT_FAN_DEG = 10;

/** Degrees between a split arrow and the one before it when the def gives no `splitSpread`. */
export const DEFAULT_SPLIT_DEG = 20;

/** How high above the owner's feet a shot flies: the height walls are tested at. */
export const PROJECTILE_HEIGHT = 0.6;

/** The angle (radians) of each of `count` shots from the aim line: `spread` degrees apart, or `DEFAULT_FAN_DEG` when several fly with none. The bow's aim preview draws the same fan. */
export function fanAngles(count: number, spreadDeg: number): number[] {
  const step = (spreadDeg > 0 || count < 2 ? spreadDeg : DEFAULT_FAN_DEG) * (Math.PI / 180);
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * step);
}

/**
 * `projectile`: `count` shots fanned `spread` degrees apart, each flying `speed` m/s for `range` m.
 * Hits each germ once; `chain` jumps it on to the nearest germ it has not hit; `pierce` lets it fly through that many germs (99 = all); `split` sends that many more arrows out of its first germ hit (see `splitShot`). Mods add to `count`, `chain`, `spread`, `homing`. With `count` > 1 and no spread the shots fan `DEFAULT_FAN_DEG` apart so they never stack.
 * Looks and flight are data: `path: "sine"` swings it `wobble` m sideways `wobbleHz` times a second, `homing` (deg/s) bends it
 * toward the nearest enemy, `trailLife`/`trailWidth` scale its tail.
 */
export function registerProjectile(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('projectile', {
    defaults: { count: 1, chain: 0, pierce: 0, pull: 0 },
    spawn: (ctx, def) => {
      const { pos, dir } = originOf(ctx);
      const count = Math.max(1, Math.round(stat(def, ctx, 'count', 1)));
      const spreadDeg = stat(def, ctx, 'spread', 0);
      const base = Math.atan2(dir.x, dir.z);
      for (const off of fanAngles(count, spreadDeg)) {
        const a = base + off;
        combat.transients.projectiles.push({
          kind: 'projectile',
          ctx,
          def,
          x: pos.x,
          y: pos.y + PROJECTILE_HEIGHT,
          z: pos.z,
          dir: { x: Math.sin(a), z: Math.cos(a) },
          speed: stat(def, ctx, 'speed', 12),
          size: stat(def, ctx, 'size', 0.3),
          range: stat(def, ctx, 'range', 12),
          chain: Math.round(stat(def, ctx, 'chain', 0)),
          pierce: Math.round(stat(def, ctx, 'pierce', 0)),
          wobble: def.path === 'sine' ? stat(def, ctx, 'wobble', 0.6) : 0,
          wobbleHz: stat(def, ctx, 'wobbleHz', 1.5),
          homing: stat(def, ctx, 'homing', 0) * (Math.PI / 180),
          age: 0,
          lateral: 0,
          trailLife: stat(def, ctx, 'trailLife', 1),
          trailWidth: stat(def, ctx, 'trailWidth', 1),
          damage: stat(def, ctx, 'damage', 1),
          knockback: stat(def, ctx, 'knockback', 0),
          pull: stat(def, ctx, 'pull', 0),
          split: Math.round(stat(def, ctx, 'split', 0)),
          splitSpread: stat(def, ctx, 'splitSpread', DEFAULT_SPLIT_DEG),
          splitDamage: stat(def, ctx, 'splitDamage', 1),
          color: def.color as string | undefined,
          hit: new Set(),
        });
      }
    },
  });
}

/** `hitbox`: a circle in front of the owner that follows it for `duration` s and hits each germ once (bites, lunges). */
export function registerHitbox(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('hitbox', {
    spawn: (ctx, def) => {
      const radius = stat(def, ctx, 'radius', 1);
      combat.transients.hitboxes.push({
        kind: 'hitbox',
        ctx,
        def,
        radius,
        offset: stat(def, ctx, 'offset', radius * 0.6),
        time: stat(def, ctx, 'duration', 0.1),
        damage: stat(def, ctx, 'damage', 1),
        knockback: stat(def, ctx, 'knockback', 0),
        hit: new Set(),
      });
    },
  });
}

/** `ring`: a wave along the floor from the spawn point out to `radius`. `count` rings leave 0.25 s apart. With `height` the wave is a wall that tall (a slam's shockwave); whoever it reaches is hit once, unless a dash's i-frames carry them through. */
export function registerRing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('ring', {
    defaults: { count: 1 },
    spawn: (ctx, def) => {
      const { pos } = originOf(ctx);
      const count = Math.max(1, Math.round(stat(def, ctx, 'count', 1)));
      for (let i = 0; i < count; i++) {
        combat.transients.rings.push({
          kind: 'ring',
          ctx,
          def,
          x: pos.x,
          y: pos.y,
          z: pos.z,
          radius: stat(def, ctx, 'radius', 5),
          speed: stat(def, ctx, 'speed', 10),
          delay: i * 0.25,
          front: 0,
          height: stat(def, ctx, 'height', 0),
          damage: stat(def, ctx, 'damage', 1),
          knockback: stat(def, ctx, 'knockback', 0),
          color: def.color as string | undefined,
          hit: new Set(),
        });
      }
    },
  });
}
