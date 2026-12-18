import type { Character, EffectContext, EffectDef, Registry } from '../../core';
import type { CombatWorld } from '../combat/CombatWorld';
import { HealthComponent } from '../combat/HealthComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { originOf, stat } from './projectile';
import { landHit, passesThrough } from './swing';

/** How high above the floor a bolt is drawn. */
const BOLT_HEIGHT = 0.8;

interface Point {
  x: number;
  z: number;
}

/**
 * `arc`: an instant bolt from where it is triggered to the NEAREST germ in `range`, then on to the nearest germ it has not hit within
 * `jumpRange`, `chain` times. `arcs` bolts leave the trigger point at once, each to its own germ (the nearest, the second nearest ...),
 * and no germ is hit twice by one effect. Every hit is a normal `hit` (and `kill`) with the effect's tags, so a rule can hang another
 * effect on it; a jump also emits `hop`. `variant` picks the look and the debuff each hit leaves (data/tuning/arc.json).
 */
export function registerArc(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('arc', {
    defaults: { chain: 0, arcs: 1 },
    spawn: (ctx, def) => {
      const tune = combat.arcTune();
      const variant = tune.variants[def.variant ?? tune.fallback] ?? tune.variants[tune.fallback]!;
      const origin = originOf(ctx).pos;
      const range = stat(def, ctx, 'range', tune.range);
      const bolts = Math.max(1, Math.round(stat(def, ctx, 'arcs', 1)));
      const jumps = Math.max(0, Math.round(stat(def, ctx, 'chain', 0)));
      const damage = stat(def, ctx, 'damage', 1);
      const knockback = stat(def, ctx, 'knockback', 0);
      const where = (c: Character): Point => {
        const p = c.get(RigidbodyComponent).position;
        return { x: p.x, z: p.z };
      };
      const near = (from: Point, skip: ReadonlySet<Character>, reach: number): Character | null => {
        let best: Character | null = null;
        let bestD = reach;
        for (const e of combat.enemiesOf(ctx.ch)) {
          if (skip.has(e) || passesThrough(ctx, e)) continue;
          const p = where(e);
          const d = Math.hypot(p.x - from.x, p.z - from.z);
          if (d <= bestD) [best, bestD] = [e, d];
        }
        return best;
      };
      // the germs the bolts leave for, nearest first; they are held back from the jumps of the other bolts until their own bolt arrives
      const firsts: Character[] = [];
      for (let i = 0; i < bolts; i++) {
        const next = near(origin, new Set(firsts), range);
        if (!next) break;
        firsts.push(next);
      }
      const done = new Set<Character>();
      for (const first of firsts) {
        let from: Point = origin;
        let target: Character | null = first;
        for (let jump = 0; target; jump++) {
          const at = where(target);
          strike(combat, ctx, def, variant, target, from, at, damage, knockback);
          if (jump > 0) ctx.emit('hop', { target, pos: { x: at.x, y: 0, z: at.z } });
          done.add(target);
          from = at;
          target = jump < jumps ? near(from, new Set([...done, ...firsts]), tune.jumpRange) : null;
        }
      }
    },
  });
}

/** One bolt segment: draw it, hit the germ at its end (`hit`, `kill`, `onHit`), leave the variant's debuff on it. */
function strike(combat: CombatWorld, ctx: EffectContext, def: EffectDef, variant: ReturnType<CombatWorld['arcTune']>['variants'][string], target: Character, from: Point, at: Point, damage: number, knockback: number): void {
  const dx = at.x - from.x;
  const dz = at.z - from.z;
  const length = Math.hypot(dx, dz);
  const dir = length > 1e-6 ? { x: dx / length, z: dz / length } : { x: 0, z: 1 };
  const color = def.color ?? variant.color;
  combat.feel.vfx('arc_bolt', { x: from.x, y: BOLT_HEIGHT, z: from.z }, { radius: length, arc: 0, yaw: Math.atan2(dir.x, dir.z), color });
  if (variant.sfx) combat.feel.sfx(variant.sfx, {});
  combat.feel.vfx('arc_hit', { x: at.x, y: 0, z: at.z }, { radius: 0, arc: 0, yaw: 0, color });
  landHit(ctx, def, target, dir, damage, knockback, combat.hitFeel());
  if (variant.status && target.find(HealthComponent)?.alive) ctx.spawn({ type: 'status', status: variant.status }, { target, pos: { x: at.x, y: 0, z: at.z }, dir: { x: dir.x, y: 0, z: dir.z } });
}
