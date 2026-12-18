import type { Character, EffectContext, EffectDef } from '../../core';
import { PROJECTILE_HEIGHT } from '../effects/projectile';
import { StatusComponent, type StatusHost } from '../effects/status';
import { landHit, passesThrough } from '../effects/swing';
import type { HitFeelTuning } from '../../core/content/schema';
import { DEFAULT_HIT_FEEL } from './hitWeight';
import { HealthComponent } from './HealthComponent';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';

type Dir = { x: number; z: number };

/** A solid box shots stop at: the level's wall boxes (PhysicsWorld.boxes) fit it. */
export interface WallBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

/** A solid upright cylinder shots stop at: PhysicsWorld.cylinders fit it. */
export interface WallCylinder {
  x: number;
  z: number;
  r: number;
  minY: number;
  maxY: number;
}

/**
 * How far along the segment (ox, oz) -> (nx, nz) at height `y` it first enters the cylinder: 0 to 1, or null when it never does.
 * A start inside is not a hit, like `wallEntry`.
 */
export function cylinderEntry(c: WallCylinder, y: number, ox: number, oz: number, nx: number, nz: number): number | null {
  if (y < c.minY || y > c.maxY) return null;
  const fx = ox - c.x;
  const fz = oz - c.z;
  if (fx * fx + fz * fz < c.r * c.r) return null;
  const dx = nx - ox;
  const dz = nz - oz;
  const a = dx * dx + dz * dz;
  if (a < 1e-12) return null;
  const b = fx * dx + fz * dz;
  const disc = b * b - a * (fx * fx + fz * fz - c.r * c.r);
  if (disc < 0) return null;
  const t = (-b - Math.sqrt(disc)) / a;
  return t >= 0 && t <= 1 ? t : null;
}

/**
 * How far along the segment (ox, oz) -> (nx, nz) at height `y` it first enters `b`: 0 to 1, or null when it never does.
 * A start inside the box is not a hit (a germ pressed to a wall can still shoot away from it).
 */
export function wallEntry(b: WallBox, y: number, ox: number, oz: number, nx: number, nz: number): number | null {
  if (y < b.min.y || y > b.max.y) return null;
  if (ox > b.min.x && ox < b.max.x && oz > b.min.z && oz < b.max.z) return null;
  let t0 = 0;
  let t1 = 1;
  for (const [o, d, lo, hi] of [[ox, nx - ox, b.min.x, b.max.x], [oz, nz - oz, b.min.z, b.max.z]] as const) {
    if (Math.abs(d) < 1e-9) {
      if (o < lo || o > hi) return null;
      continue;
    }
    let a = (lo - o) / d;
    let c = (hi - o) / d;
    if (a > c) [a, c] = [c, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, c);
    if (t0 > t1) return null;
  }
  return t0;
}

/**
 * How far along the segment (ox, oz) -> (nx, nz) at height `y` it first meets any wall box or pillar: 0 to 1, or null when the way is clear.
 * The one wall rule: a flying shot stops here, and the bow's aim preview draws its line to the same point.
 */
export function firstWallEntry(walls: readonly WallBox[], pillars: readonly WallCylinder[], y: number, ox: number, oz: number, nx: number, nz: number): number | null {
  let best = 2;
  for (const b of walls) {
    const t = wallEntry(b, y, ox, oz, nx, nz);
    if (t !== null && t < best) best = t;
  }
  for (const c of pillars) {
    const t = cylinderEntry(c, y, ox, oz, nx, nz);
    if (t !== null && t < best) best = t;
  }
  return best > 1 ? null : best;
}

/** A pulled germ stops this far short of the owner's centre, beyond both radii. */
const PULL_GAP = 0.3;

/** Drags `target` up to `metres` toward `owner`, never past touching. Germs with poise are too heavy to pull. */
export function pullToward(owner: Character, target: Character, metres: number): void {
  const health = target.get(HealthComponent);
  if (!health.alive || health.poise > 0) return;
  const orb = owner.get(RigidbodyComponent);
  const trb = target.get(RigidbodyComponent);
  const dx = orb.position.x - trb.position.x;
  const dz = orb.position.z - trb.position.z;
  const dist = Math.hypot(dx, dz);
  const room = dist - orb.radius - trb.radius - PULL_GAP;
  if (room <= 0) return;
  trb.shove({ x: dx, z: dz }, Math.min(metres, room));
}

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
  /** germs it flies through before a hit stops it (it keeps its heading and hits each germ once; 99 = all of them) */
  pierce: number;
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
  /** metres the germ it hits is dragged toward the owner (0 = none) */
  pull: number;
  /** extra arrows its first germ hit sends out, `splitSpread` degrees apart on either side of its heading, each `splitDamage` x its damage (0 = none) */
  split: number;
  splitSpread: number;
  splitDamage: number;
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
  /** metres tall the wave is drawn (0 = flat on the floor) */
  height: number;
  color?: string;
}

/** A shot thrown along a fixed arc to a point on the floor. On landing it spawns `onGround` there. */
export interface Lob {
  kind: 'lob';
  ctx: EffectContext;
  def: EffectDef;
  /** where it is now (the renderer and trails read these) */
  x: number;
  y: number;
  z: number;
  from: { x: number; y: number; z: number };
  /** the landing point, on the floor */
  to: { x: number; y: number; z: number };
  dir: Dir;
  /** seconds in the air, and so far */
  time: number;
  age: number;
  /** metres the arc rises above the straight line between the two points */
  arc: number;
  size: number;
  /** seconds before it starts (a rock rain staggers its rocks): until then it is not in the air and not drawn */
  delay?: number;
  /** tail length and width relative to data/tuning/trails.json (a falling rock's tail is thin) */
  trailLife?: number;
  trailWidth?: number;
  color?: string;
}

/** A patch of floor that keeps working on whoever stands in it for `time` seconds: a status (damage over time and a slow). */
export interface Zone {
  kind: 'zone';
  ctx: EffectContext;
  def: EffectDef;
  x: number;
  y: number;
  z: number;
  radius: number;
  /** seconds left, and in all (the renderer fades it out) */
  time: number;
  life: number;
  status: string;
  dps: number;
  /** speed multiplier while inside (1 = none) */
  slow: number;
  /** who it works on: the owner's enemies, or everyone alive (the owner too) */
  targets: 'enemies' | 'all';
  /** the dps x this on the player's team */
  playerMul: number;
  /** a sound (preset) played when it opens and again every ZONE_SFX_EVERY s: the sizzle of a puddle */
  sfx?: string;
  sfxIn: number;
  color?: string;
}

/** The status a zone keeps refreshed on whoever stands in it; it runs out this long after they leave. */
export const ZONE_LINGER = 0.6;
export const ZONE_SFX_EVERY = 2.4;

const CHAIN_RANGE = 8;
/** Homing shots only see enemies this close. */
const HOMING_RANGE = 14;

/** Steps projectiles, hitboxes and rings. The renderer reads the lists to draw them. */
export class Transients {
  readonly projectiles: Projectile[] = [];
  readonly hitboxes: Hitbox[] = [];
  readonly rings: Ring[] = [];
  readonly lobs: Lob[] = [];
  readonly zones: Zone[] = [];

  constructor(
    private readonly enemiesOf: (owner: Character) => Character[],
    /** a sound by name (a projectile's `impactSfx` plays where it lands) */
    private readonly sound: (name: string) => void = () => {},
    /** everyone alive but the owner (zones with `targets: "all"` also hurt the owner: see stepZones) */
    private readonly everyone: () => Iterable<Character> = () => [],
    /** hit-weight tuning for `landHit` (data/tuning/hitfeel.json) */
    private readonly hitFeel: () => HitFeelTuning = () => DEFAULT_HIT_FEEL,
    /** true when a projectile struck something that is not a character (ore, a cyst): it ends there like on a germ */
    private readonly structure: (p: Projectile) => boolean = () => false,
    /** the level's solid boxes: a projectile ends at the first one it crosses */
    private readonly walls: () => readonly WallBox[] = () => [],
    /** the level's solid cylinders, same rule */
    private readonly pillars: () => readonly WallCylinder[] = () => [],
    /** what a status a zone applies needs from the fight (its data, who stands next to whom) */
    private readonly statusHost: () => StatusHost | undefined = () => undefined,
  ) {}

  /** Drop everything in flight (room restart). */
  clear(): void {
    this.projectiles.length = this.hitboxes.length = this.rings.length = this.lobs.length = this.zones.length = 0;
  }

  step(dt: number): void {
    this.stepProjectiles(dt);
    this.stepHitboxes(dt);
    this.stepRings(dt);
    this.stepLobs(dt);
    this.stepZones(dt);
  }

  private stepLobs(dt: number): void {
    for (let i = this.lobs.length - 1; i >= 0; i--) {
      const l = this.lobs[i]!;
      let step = dt;
      if (l.delay !== undefined && l.delay > 0) {
        l.delay -= dt;
        if (l.delay > 0) continue;
        step = -l.delay; // the part of this step that is past the start
        l.delay = 0;
      }
      l.age = Math.min(l.time, l.age + step);
      const s = l.age / l.time;
      l.x = l.from.x + (l.to.x - l.from.x) * s;
      l.z = l.from.z + (l.to.z - l.from.z) * s;
      l.y = l.from.y + (l.to.y - l.from.y) * s + 4 * l.arc * s * (1 - s);
      if (s < 1) continue;
      this.lobs.splice(i, 1);
      if (typeof l.def.impactSfx === 'string') this.sound(l.def.impactSfx);
      l.ctx.emit('impact', { pos: { ...l.to }, dir: { x: l.dir.x, y: 0, z: l.dir.z } });
      if (l.def.onGround) l.ctx.spawn(l.def.onGround, { pos: { ...l.to }, dir: { x: l.dir.x, y: 0, z: l.dir.z } });
    }
  }

  private stepZones(dt: number): void {
    for (let i = this.zones.length - 1; i >= 0; i--) {
      const z = this.zones[i]!;
      z.time -= dt;
      if (z.time <= 0) {
        this.zones.splice(i, 1);
        this.expire(z.ctx, z.def, { x: z.x, y: z.y, z: z.z }, { x: 0, y: 0, z: 1 });
        continue;
      }
      if (z.sfx && (z.sfxIn -= dt) <= 0) {
        z.sfxIn = ZONE_SFX_EVERY;
        this.sound(z.sfx);
      }
      const owner = z.ctx.ch;
      const inside = z.targets === 'all' ? this.everyone() : this.enemiesOf(owner);
      for (const target of inside) {
        const health = target.find(HealthComponent);
        if (!health?.alive || passesThrough(z.ctx, target)) continue;
        const trb = target.find(RigidbodyComponent);
        if (!trb || Math.hypot(trb.position.x - z.x, trb.position.z - z.z) > z.radius + trb.radius * 0.5) continue;
        const comp = target.find(StatusComponent) ?? target.add(new StatusComponent(this.statusHost()));
        comp.apply(z.status, ZONE_LINGER, z.dps * (health.team === 'player' ? z.playerMul : 1), owner, z.slow, true, z.ctx);
      }
    }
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
      const ox = p.x;
      const oz = p.z;
      const lateral = p.wobble > 0 ? p.wobble * Math.sin(p.age * p.wobbleHz * Math.PI * 2) : 0;
      p.x += p.dir.x * move + sx * (lateral - p.lateral);
      p.z += p.dir.z * move + sz * (lateral - p.lateral);
      p.lateral = lateral;
      p.range -= move;
      // a wall on the way ends the shot at its face, however fast it flies (the segment is swept, not just the end point)
      const wall = this.stopAtWall(p, ox, oz);
      let done = p.range <= 1e-6;
      /** it ended on a germ: that is a `hit`, not an `expire` */
      let spent = false;
      for (const target of this.enemiesOf(p.ctx.ch)) {
        if (p.hit.has(target) || passesThrough(p.ctx, target)) continue;
        const trb = target.get(RigidbodyComponent);
        if (Math.hypot(trb.position.x - p.x, trb.position.z - p.z) > p.size + trb.radius) continue;
        p.hit.add(target);
        landHit(p.ctx, p.def, target, p.dir, p.damage, p.knockback, this.hitFeel());
        if (p.pull > 0) pullToward(p.ctx.ch, target, p.pull);
        if (p.split > 0) this.splitShot(p);
        if (typeof p.def.impactSfx === 'string') this.sound(p.def.impactSfx);
        if (p.pierce > 0) {
          // flies on through: the next germ in reach is hit this same step
          p.pierce--;
          continue;
        }
        if (p.chain > 0 && this.redirect(p, target)) {
          p.chain--;
          p.ctx.emit('hop', { target: this.hopTarget, pos: { x: p.x, y: 0, z: p.z }, dir: { x: p.dir.x, y: 0, z: p.dir.z } });
        } else {
          done = spent = true;
        }
        break;
      }
      if (!done && this.structure(p)) {
        if (typeof p.def.impactSfx === 'string') this.sound(p.def.impactSfx);
        done = true;
      }
      if (wall && !done) {
        if (typeof p.def.impactSfx === 'string') this.sound(p.def.impactSfx);
        done = true;
      }
      if (done) {
        this.projectiles.splice(i, 1);
        if (!spent) this.expire(p.ctx, p.def, { x: p.x, y: p.y - PROJECTILE_HEIGHT, z: p.z }, { x: p.dir.x, y: 0, z: p.dir.z });
      }
    }
  }

  /**
   * The first germ hit of a splitting shot: `split` more arrows leave from here, alternately left and right of its heading, `splitSpread` degrees further out each.
   * They are copies (same speed, range left, pierce) that remember every germ it has hit, so the one it just hit is not hit twice; they do not split again.
   */
  private splitShot(p: Projectile): void {
    const step = (p.splitSpread * Math.PI) / 180;
    const base = Math.atan2(p.dir.x, p.dir.z);
    for (let i = 0; i < p.split; i++) {
      const a = base + (i % 2 === 0 ? 1 : -1) * Math.ceil((i + 1) / 2) * step;
      this.projectiles.push({ ...p, dir: { x: Math.sin(a), z: Math.cos(a) }, damage: p.damage * p.splitDamage, split: 0, hit: new Set(p.hit), age: 0, lateral: 0 });
    }
    p.split = 0;
  }

  /** An effect ended without having struck anything (a shot out of range or against a wall, a pool that ran out): `expire` goes out with its tags, and its `onExpire` children spawn where it ended. */
  private expire(ctx: EffectContext, def: EffectDef, pos: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number }): void {
    ctx.emit('expire', { pos, dir });
    if (def.onExpire) ctx.spawn(def.onExpire, { pos, dir });
  }

  /** Pull `p` back to the first wall face its last step crossed; true when it hit one. Germs on the near side of the wall are still hit. */
  private stopAtWall(p: Projectile, ox: number, oz: number): boolean {
    const t = firstWallEntry(this.walls(), this.pillars(), p.y, ox, oz, p.x, p.z);
    if (t === null) return false;
    p.x = ox + (p.x - ox) * t;
    p.z = oz + (p.z - oz) * t;
    return true;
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

  /** the germ the last `redirect` aimed at (the `hop` event names it) */
  private hopTarget: Character | undefined;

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
    this.hopTarget = best;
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
        if (h.hit.has(target) || passesThrough(h.ctx, target)) continue;
        const trb = target.get(RigidbodyComponent);
        if (Math.hypot(trb.position.x - cx, trb.position.z - cz) > h.radius + trb.radius) continue;
        h.hit.add(target);
        const dx = trb.position.x - orb.position.x;
        const dz = trb.position.z - orb.position.z;
        const len = Math.hypot(dx, dz);
        landHit(h.ctx, h.def, target, len > 1e-6 ? { x: dx / len, z: dz / len } : { x: f.x, z: f.z }, h.damage, h.knockback, this.hitFeel());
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
        if (passesThrough(r.ctx, target)) {
          // the front is on a dashing target: it passes through them, with no push, stagger or slow, and is spent on them (they
          // dodged it). A wave that has not reached them yet is left alone above, and lands if the dash ends before it arrives
          r.hit.add(target);
          continue;
        }
        r.hit.add(target);
        landHit(r.ctx, r.def, target, dist > 1e-6 ? { x: dx / dist, z: dz / dist } : { x: 0, z: 1 }, r.damage, r.knockback, this.hitFeel());
      }
      if (r.front >= r.radius) this.rings.splice(i, 1);
    }
  }
}
