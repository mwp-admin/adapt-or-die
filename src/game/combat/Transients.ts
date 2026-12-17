import type { Character, EffectContext, EffectDef } from '../../core';
import { landHit } from '../effects/swing';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

type Dir = { x: number; z: number };

/** Everything that hits on its own after the effect that made it is gone. Each one carries the context it was spawned with. */
interface Transient {
  ctx: EffectContext;
  def: EffectDef;
  damage: number;
  knockback: number;
  /** targets already hit; nothing hits the same character twice */
  hit: Set<Character>;
}

export interface Projectile extends Transient {
  kind: 'projectile';
  x: number;
  y: number;
  z: number;
  dir: Dir;
  speed: number;
  size: number;
  /** distance left to travel */
  range: number;
  /** extra targets it may jump to after a hit */
  chain: number;
  /** sine path: sideways swing in metres (0 = straight) and cycles per second */
  wobble: number;
  wobbleHz: number;
  /** radians per second it may turn toward the nearest enemy (0 = never) */
  homing: number;
  /** seconds since it left */
  age: number;
  /** current sideways offset from the straight line (so the swing can be taken off and put back each step) */
  lateral: number;
  /** tail length and width relative to data/tuning/trails.json */
  trailLife: number;
  trailWidth: number;
  color?: string;
}

/** A circle that follows its owner for `time` seconds and hits whatever it touches once. */
export interface Hitbox extends Transient {
  kind: 'hitbox';
  radius: number;
  /** metres in front of the owner */
  offset: number;
  time: number;
}

/** A flat wave that expands from a point and hits each enemy once when its front reaches them. */
export interface Ring extends Transient {
  kind: 'ring';
  x: number;
  y: number;
  z: number;
  radius: number;
  speed: number;
  /** seconds before it starts expanding (staggers `count` rings) */
  delay: number;
  front: number;
  color?: string;
}

const CHAIN_RANGE = 8;
/** Homing shots only see enemies this close. */
const HOMING_RANGE = 14;

/** Steps projectiles, hitboxes and rings. The renderer reads the lists to draw them. */
export class Transients {
  readonly projectiles: Projectile[] = [];
  readonly hitboxes: Hitbox[] = [];
  readonly rings: Ring[] = [];

  constructor(
    private readonly enemiesOf: (owner: Character) => Character[],
    /** a sound by name (a projectile's `impactSfx` plays where it lands) */
    private readonly sound: (name: string) => void = () => {},
  ) {}

  /** Drop everything in flight (room restart). */
  clear(): void {
    this.projectiles.length = this.hitboxes.length = this.rings.length = 0;
  }

  step(dt: number): void {
    this.stepProjectiles(dt);
    this.stepHitboxes(dt);
    this.stepRings(dt);
  }

  private stepProjectiles(dt: number): void {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i]!;
      if (p.homing > 0) this.steer(p, dt);
      const move = Math.min(p.speed * dt, p.range);
      // the swing is a sideways offset on top of the straight line: take last step's off, move, put the new one on
      const sx = -p.dir.z;
      const sz = p.dir.x;
      p.age += dt;
      const lateral = p.wobble > 0 ? p.wobble * Math.sin(p.age * p.wobbleHz * Math.PI * 2) : 0;
      p.x += p.dir.x * move + sx * (lateral - p.lateral);
      p.z += p.dir.z * move + sz * (lateral - p.lateral);
      p.lateral = lateral;
      p.range -= move;
      let done = p.range <= 1e-6;
      for (const target of this.enemiesOf(p.ctx.ch)) {
        if (p.hit.has(target)) continue;
        const trb = target.get(RigidbodyComponent);
        if (Math.hypot(trb.position.x - p.x, trb.position.z - p.z) > p.size + trb.radius) continue;
        p.hit.add(target);
        landHit(p.ctx, p.def, target, p.dir, p.damage, p.knockback);
        if (typeof p.def.impactSfx === 'string') this.sound(p.def.impactSfx);
        if (p.chain > 0 && this.redirect(p, target)) {
          p.chain--;
        } else {
          done = true;
        }
        break;
      }
      if (done) this.projectiles.splice(i, 1);
    }
  }

  /** Turn a homing projectile toward the nearest enemy it has not hit, at most `homing` rad/s. */
  private steer(p: Projectile, dt: number): void {
    let best: { x: number; z: number } | null = null;
    let bestD = HOMING_RANGE;
    for (const e of this.enemiesOf(p.ctx.ch)) {
      if (p.hit.has(e)) continue;
      const pos = e.get(RigidbodyComponent).position;
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (d < bestD) [best, bestD] = [pos, d];
    }
    if (!best) return;
    const want = Math.atan2(best.x - p.x, best.z - p.z);
    const have = Math.atan2(p.dir.x, p.dir.z);
    const diff = Math.atan2(Math.sin(want - have), Math.cos(want - have));
    const a = have + Math.max(-p.homing * dt, Math.min(p.homing * dt, diff));
    p.dir = { x: Math.sin(a), z: Math.cos(a) };
  }

  /** Aim a projectile at the nearest enemy it has not hit yet; false when there is none in range. */
  private redirect(p: Projectile, from: Character): boolean {
    let best: Character | null = null;
    let bestD = CHAIN_RANGE;
    for (const e of this.enemiesOf(p.ctx.ch)) {
      if (p.hit.has(e) || e === from) continue;
      const pos = e.get(RigidbodyComponent).position;
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (d < bestD) [best, bestD] = [e, d];
    }
    if (!best) return false;
    const pos = best.get(RigidbodyComponent).position;
    p.dir = { x: (pos.x - p.x) / bestD, z: (pos.z - p.z) / bestD };
    p.range = Math.max(p.range, bestD + 1);
    return true;
  }

  private stepHitboxes(dt: number): void {
    for (let i = this.hitboxes.length - 1; i >= 0; i--) {
      const h = this.hitboxes[i]!;
      const owner = h.ctx.ch;
      const orb = owner.find(RigidbodyComponent);
      h.time -= dt;
      if (!orb || h.time < -1e-6) {
        this.hitboxes.splice(i, 1);
        continue;
      }
      const f = h.ctx.origin?.dir ?? { x: Math.sin(owner.get(MoverComponent).facingAngle), z: Math.cos(owner.get(MoverComponent).facingAngle) };
      const cx = orb.position.x + f.x * h.offset;
      const cz = orb.position.z + f.z * h.offset;
      for (const target of this.enemiesOf(owner)) {
        if (h.hit.has(target)) continue;
        const trb = target.get(RigidbodyComponent);
        if (Math.hypot(trb.position.x - cx, trb.position.z - cz) > h.radius + trb.radius) continue;
        h.hit.add(target);
        const dx = trb.position.x - orb.position.x;
        const dz = trb.position.z - orb.position.z;
        const len = Math.hypot(dx, dz);
        landHit(h.ctx, h.def, target, len > 1e-6 ? { x: dx / len, z: dz / len } : { x: f.x, z: f.z }, h.damage, h.knockback);
      }
      if (h.time <= 1e-6) this.hitboxes.splice(i, 1);
    }
  }

  private stepRings(dt: number): void {
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i]!;
      if (r.delay > 0) {
        r.delay -= dt;
        continue;
      }
      r.front = Math.min(r.radius, r.front + r.speed * dt);
      for (const target of this.enemiesOf(r.ctx.ch)) {
        if (r.hit.has(target)) continue;
        const trb = target.get(RigidbodyComponent);
        const dx = trb.position.x - r.x;
        const dz = trb.position.z - r.z;
        const dist = Math.hypot(dx, dz);
        if (dist - trb.radius > r.front) continue;
        r.hit.add(target);
        landHit(r.ctx, r.def, target, dist > 1e-6 ? { x: dx / dist, z: dz / dist } : { x: 0, z: 1 }, r.damage, r.knockback);
      }
      if (r.front >= r.radius) this.rings.splice(i, 1);
    }
  }
}
