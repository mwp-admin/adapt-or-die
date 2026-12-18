import { type Character, type EffectContext, type EffectDef, num, type Registry } from '../../core';
import type { HitFeelTuning } from '../../core/content/schema';
import { hitWeight } from '../combat/hitWeight';
import { HealthComponent } from '../combat/HealthComponent';
import { type AttackShape, inShape, shapeRadius } from '../combat/geometry';
import type { CombatWorld } from '../combat/CombatWorld';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

/** The numbers a sector strike reads from its def; the effect type picks the defaults. */
export type StrikeDefaults = { damage: number; radius: number; arc: number; knockback: number; vfx: string };

/**
 * The shape a def asks for: `shape` arc | circle | rect plus its numbers (`radius` + `arc`, `radius`, `length` + `width`).
 * Without `shape` it is an arc (a full 360 is a circle), or a rect when it has a `width`.
 */
export function shapeOf(def: EffectDef, d: Pick<StrikeDefaults, 'radius' | 'arc'>, vars: EffectContext['vars']): AttackShape {
  const n = (k: string, fallback: number) => (def[k] === undefined ? fallback : num(def[k] as number, vars));
  const kind = (def.shape as string | undefined) ?? (def.width !== undefined ? 'rect' : 'arc');
  if (kind === 'rect') return { kind: 'rect', length: n('length', n('radius', d.radius)), width: n('width', 1) };
  const radius = n('radius', d.radius);
  const arc = n('arc', d.arc);
  return kind === 'circle' || arc >= 360 ? { kind: 'circle', radius } : { kind: 'arc', radius, arc };
}

/**
 * True when `target` passes through this effect: it has the `invulnerable` tag (dash i-frames, hurt i-frames, slam armor), unless the
 * effect is `self` damage (a cost, not a hit). Hit loops skip such a target WITHOUT marking it hit, so a shot or wave that is still
 * there when the tag ends can still land; and a skipped target gets no knockback, stagger, status or slow either.
 */
export function passesThrough(ctx: EffectContext, target: Character): boolean {
  return target.tags.has('invulnerable') && !ctx.tags.includes('self');
}

/** One hit on one target: damage, knockback (beaten by the target's poise), `hitTarget` (exitOn), `hit`/`kill` for adaptations, then `onHit` children. */
export function landHit(ctx: EffectContext, def: EffectDef, target: Character, dir: { x: number; z: number }, damage: number, knockback: number, hitFeel: HitFeelTuning): void {
  if (passesThrough(ctx, target)) return;
  const owner = ctx.ch;
  const trb = target.get(RigidbodyComponent);
  const health = target.get(HealthComponent);
  // Poise: a hit must out-knock it to stagger or push at all.
  const stagger = health.poise <= 0 || knockback > health.poise;
  const push = stagger ? knockback : 0;
  const dealt = damage * (owner.find(HealthComponent)?.damageMul ?? 1); // a deep leg's germs hit harder
  health.damage(dealt, { source: owner, dir, tags: ctx.tags, stagger });
  const weight = hitWeight(hitFeel, dealt, !health.alive);
  trb.shove(dir, push * trb.stats.knockScale);
  owner.events.emit('hitTarget', { target });
  const at = { x: trb.position.x, y: trb.position.y, z: trb.position.z };
  const along = { x: dir.x, y: 0, z: dir.z };
  ctx.emit('hit', { target, pos: at, dir: along });
  if (!target.get(HealthComponent).alive) ctx.emit('kill', { target, pos: at, dir: along });
  if (def.onHit) ctx.spawn(def.onHit, { target, pos: at, dir: along, weight });
}

/** Hit every enemy (or everyone, with `targets: "all"`) once in the sector in front of the owner: damage, knockback, `hitTarget`, then `onHit`. */
export function strike(combat: CombatWorld, ctx: EffectContext, def: EffectDef, defaults: StrikeDefaults, at?: { x: number; y: number; z: number }): void {
  const owner = ctx.ch;
  const rb = owner.get(RigidbodyComponent);
  const mover = owner.get(MoverComponent);
  const facing = mover.facing;
  const stat = (k: 'damage' | 'knockback') => (def[k] === undefined ? defaults[k] : num(def[k] as number, ctx.vars));
  const [damage, knockback] = [stat('damage'), stat('knockback')];
  const shape = shapeOf(def, defaults, ctx.vars);
  const origin = at ?? rb.position;
  // A rect lane is drawn as the thin wedge that covers it.
  const arc = shape.kind === 'arc' ? shape.arc : shape.kind === 'rect' ? (2 * Math.atan2(shape.width / 2, shape.length) * 180) / Math.PI : 360;
  const radius = shapeRadius(shape);
  const look = def.vfx ?? defaults.vfx;
  if (look !== 'none') combat.feel.vfx(look, origin, { radius, arc, yaw: mover.facingAngle, color: def.color }); // 'none': the hit area leaves no decal
  combat.onStrike?.({ owner, origin, radius, arc, facing });

  for (const target of def.targets === 'all' ? combat.othersOf(owner) : combat.enemiesOf(owner)) {
    const trb = target.get(RigidbodyComponent);
    if (!inShape(shape, origin, facing, trb.position, trb.radius)) continue;
    const dx = trb.position.x - origin.x;
    const dz = trb.position.z - origin.z;
    const len = Math.hypot(dx, dz);
    // Dead-centre hits fall back to the swing direction.
    const dir = len > 1e-6 ? { x: dx / len, z: dz / len } : { x: facing.x, z: facing.y };
    const mul = def.playerDamageMul !== undefined && target.get(HealthComponent).team === 'player' ? def.playerDamageMul : 1;
    landHit(ctx, def, target, dir, damage * mul, knockback, combat.hitFeel());
  }
}

/**
 * `swing`: an instant sector hit in front of the owner (the strike frame of a melee state).
 * Hits every enemy once, emits `hitTarget` on the owner (exitOn), then spawns `onHit` per target.
 */
export function registerSwing(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('swing', {
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 2, arc: 120, knockback: 0, vfx: 'swing' }),
  });
}

/** `shockwave`: the same strike, all the way around (slam impacts). Adaptations match it by its `aoe` tag. */
export function registerShockwave(reg: Registry, combat: CombatWorld): void {
  reg.registerEffect('shockwave', {
    // A proc's shockwave goes off where the proc says (on the hit germ); a skill's at the owner.
    spawn: (ctx, def) => strike(combat, ctx, def, { damage: 1, radius: 3, arc: 360, knockback: 0, vfx: 'shockwave' }, ctx.origin?.pos),
  });
}
