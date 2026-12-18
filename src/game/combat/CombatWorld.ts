import type { Character, Vec3, WorldQueries } from '../../core';
import { InputComponent } from '../input/Input';
import { MoverComponent } from '../MoverComponent';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { HealthComponent } from './HealthComponent';
import { type Projectile, Transients, type WallBox, type WallCylinder } from './Transients';
import type { FxInfo } from '../render/Fx';
import type { ArcTuning, HitFeelTuning, StatusesTuning } from '../../core/content/schema';
import type { StatusHost } from '../effects/status';

/** Look-and-feel sinks. The renderer plugs in; tests record. */
export interface FeelSink {
  shake(amount: number): void;
  /** A strike's shape on the floor (arcs, spins, shockwaves). */
  vfx(name: string, at: { x: number; y: number; z: number }, info: { radius: number; arc: number; yaw: number; color?: string }): void;
  /** A named look on a character (flash_white, pop, streak...); skills pick the name and duration. */
  fx(name: string, ch: Character, info: FxInfo): void;
  /** A sound preset from tuning/sfx.json; `pitch` and `volume` scale it. */
  sfx(name: string, info: { pitch?: number; volume?: number }): void;
}

/** Who is in the fight, plus the feel sinks effects write to. */
export class CombatWorld implements WorldQueries, StatusHost {
  readonly characters = new Set<Character>();

  /** Projectiles, hitboxes, rings, lobs and zones in play. Call `step` once per fixed tick. */
  readonly transients = new Transients(
    (owner) => this.enemiesOf(owner),
    (name) => this.feel.sfx(name, {}),
    () => this.characters,
    () => this.hitFeel(),
    (p) => this.onProjectile?.(p) ?? false,
    () => this.walls?.() ?? [],
    () => this.pillars?.() ?? [],
    () => this,
  );

  /** The level's solid boxes, set by whoever hosts the fight: every projectile ends at the first one it crosses. */
  walls: (() => readonly WallBox[]) | null = null;

  /** The floor of the fight (the sealed boss chamber): where a rock rain may land. Null = no arena, rocks fall around the owner. */
  arena: (() => { x0: number; x1: number; z0: number; z1: number } | null) | null = null;

  /** Random numbers 0..1 for effects that scatter (a rock rain); a test sets a seeded one. */
  random: () => number = Math.random;

  /** The level's solid cylinders (the town's Tree trunk): shots stop at them too. */
  pillars: (() => readonly WallCylinder[]) | null = null;

  /** Called for every sector strike (a swing, a slam) as it lands, so the level can chip what is not a character, like a cyst. */
  onStrike: ((s: { owner: Character; origin: Vec3; radius: number; arc: number; facing: { x: number; y: number } }) => void) | null = null;

  /** Called for every live projectile each tick: return true when it struck something that is not a character (ore, a cyst), which ends it. */
  onProjectile: ((p: Projectile) => boolean) | null = null;

  /** Puts a germ into the world (physics, renderer); set by whoever hosts the fight. Lets skills call for adds (`summon`). */
  summoner?: (who: string, x: number, z: number) => Character | null;

  /** data/tuning/hitfeel.json, read live so the tune panel and hot reload apply; set by whoever hosts the fight. */
  hitFeel: () => HitFeelTuning;

  /** data/tuning/statuses.json, read live; set by whoever hosts the fight (without it no status has data: plain timed tags) */
  statuses: () => StatusesTuning = () => ({ id: 'statuses', statuses: {} });

  /** data/tuning/arc.json, read live; set by whoever hosts the fight. */
  arcTune: () => ArcTuning;

  constructor(readonly feel: FeelSink, hitFeel: () => HitFeelTuning, statuses: (() => StatusesTuning) | undefined, arcTune: () => ArcTuning) {
    this.hitFeel = hitFeel;
    if (statuses) this.statuses = statuses;
    this.arcTune = arcTune;
  }

  step(dt: number): void {
    this.transients.step(dt);
  }

  add(ch: Character): void {
    this.characters.add(ch);
  }

  remove(ch: Character): void {
    this.characters.delete(ch);
  }

  /** Living characters on a different team than `owner`. */
  enemiesOf(owner: Character): Character[] {
    const team = owner.find(HealthComponent)?.team;
    const out: Character[] = [];
    for (const c of this.characters) {
      const h = c.find(HealthComponent);
      if (c !== owner && h?.alive && h.team !== team) out.push(c);
    }
    return out;
  }

  /** Living characters on `ch`'s team, `ch` not included. */
  alliesOf(ch: Character): Character[] {
    const team = ch.find(HealthComponent)?.team;
    const out: Character[] = [];
    for (const c of this.characters) {
      const h = c.find(HealthComponent);
      if (c !== ch && h?.alive && h.team === team) out.push(c);
    }
    return out;
  }

  /** Every living character but `owner`, whatever the team (blasts hit friends too). */
  othersOf(owner: Character): Character[] {
    const out: Character[] = [];
    for (const c of this.characters) if (c !== owner && c.find(HealthComponent)?.alive) out.push(c);
    return out;
  }

  // ---- WorldQueries: what adaptation procs ask ----

  position(ch: Character): Vec3 {
    const p = ch.get(RigidbodyComponent).position;
    return { x: p.x, y: p.y, z: p.z };
  }

  aim(ch: Character): Vec3 {
    const a = ch.get(InputComponent).axis('aim');
    return { x: a.x, y: 0, z: a.y };
  }

  facing(ch: Character): Vec3 {
    const f = ch.get(MoverComponent).facing;
    return { x: f.x, y: 0, z: f.y };
  }

  randomEnemy(ch: Character, from: Vec3, range: number, roll: number, exclude?: Character): { ch: Character; pos: Vec3 } | null {
    const near: { ch: Character; pos: Vec3 }[] = [];
    for (const e of this.enemiesOf(ch)) {
      if (e === exclude) continue;
      const pos = this.position(e);
      if (Math.hypot(pos.x - from.x, pos.z - from.z) <= range) near.push({ ch: e, pos });
    }
    return near[Math.min(near.length - 1, Math.floor(roll * near.length))] ?? null;
  }

  nearestEnemy(ch: Character, from: Vec3, exclude?: Character): { ch: Character; pos: Vec3 } | null {
    let best: { ch: Character; pos: Vec3 } | null = null;
    let bestD = Infinity;
    for (const e of this.enemiesOf(ch)) {
      if (e === exclude) continue;
      const pos = this.position(e);
      const d = Math.hypot(pos.x - from.x, pos.z - from.z);
      if (d < bestD) {
        bestD = d;
        best = { ch: e, pos };
      }
    }
    return best;
  }
}
