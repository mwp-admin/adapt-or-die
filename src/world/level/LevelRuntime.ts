import { Emitter } from '../../core/events';
import type { PhysicsWorld } from '../../game/physics/World';
import { box as aabb, type AABB } from '../../game/physics/World';
import { ChestSet, HazardField, type ChestBroken, type HazardHit, type Target } from './extras';
import { OreField, type OreBroken } from './oreField';
import { chamberAt, chamberRect, type Chamber, type LevelDef } from './generate';
import { type MinimapState } from './minimap';
import { type Box, inRect } from './walls';

export type LevelEvents = {
  /** the player walked well into a chamber (past its mouth); `first` = the first time */
  enter: { chamber: Chamber; first: boolean };
  /** the player is inside the boss chamber's seal rectangle */
  sealed: null;
  hazard: HazardHit;
  chest: ChestBroken;
  /** the last swing broke an ore node */
  ore: OreBroken;
};

/** Collision height of a wall: far above any jump, so nobody leaves the level over it. */
const WALL_REACH = 14;

/**
 * The logic of one generated level: which chamber the player is in, which chambers are locked (a fight is on, or the boss
 * room is sealed), hazards and cysts. No germs here: main.ts spawns them from the chamber packs.
 */
export class LevelRuntime {
  readonly events = new Emitter<LevelEvents>();
  readonly hazards: HazardField;
  readonly chests: ChestSet;
  readonly ore: OreField;
  private current: string | null = null;
  /** the minimap's own record: the start chamber counts as visited from the first tick, and the last chamber stays while in a corridor */
  private seen: Set<string>;
  private last: string | null;
  private visited = new Set<string>();
  private locked = new Set<string>();
  private cleared = new Set<string>();
  private sealedBoss = false;
  private owned: AABB[] = [];

  constructor(
    readonly level: LevelDef,
    /** how far inside a chamber the player must be before it counts as entered (and its doors close) */
    private readonly inset: number,
  ) {
    this.last = level.chambers[0]?.id ?? null;
    this.seen = new Set(this.last ? [this.last] : []);
    this.hazards = new HazardField(level.hazards);
    this.chests = new ChestSet(level.chests);
    this.ore = new OreField(level.ore);
  }

  get sealed(): boolean {
    return this.sealedBoss;
  }

  /** the chamber the player is in now (null in a corridor) */
  get chamber(): Chamber | null {
    return this.current ? this.level.chambers.find((c) => c.id === this.current) ?? null : null;
  }

  /** What the minimap needs: the visited and cleared chambers, the highlighted one (the last entered, also in a corridor), cysts left. */
  minimapState(): MinimapState {
    const chests = this.level.chests;
    return {
      visited: this.seen,
      cleared: this.cleared,
      current: this.last,
      chestsLeft: (id) => chests.reduce((n, c, i) => n + (c.chamber === id && this.chests.intact(i) ? 1 : 0), 0),
    };
  }

  isLocked(id: string): boolean {
    return this.locked.has(id);
  }
  lock(id: string): void {
    this.locked.add(id);
  }
  /** The fight in `id` is over: its doors open for good. */
  clear(id: string): void {
    this.locked.delete(id);
    this.cleared.add(id);
  }
  isCleared(id: string): boolean {
    return this.cleared.has(id);
  }
  /** Fought chambers cleared so far (the run summary's count). */
  get clearedCount(): number {
    return this.cleared.size;
  }
  /** How many chambers hold a fight: every one but the start and the boss chamber. */
  get fightCount(): number {
    return this.level.chambers.filter((c) => c.kind === 'combat' || c.kind === 'branch').length;
  }

  /** Call every tick with the player's position: `enter` when it is well inside a chamber, `sealed` in the boss chamber. */
  track(x: number, z: number): void {
    const c = chamberAt(this.level, x, z);
    const deep = c && x > c.cx - c.halfX + this.inset && x < c.cx + c.halfX - this.inset && z > c.cz - c.halfZ + this.inset && z < c.cz + c.halfZ - this.inset ? c : null;
    const id = deep?.id ?? null;
    if (id !== this.current) {
      this.current = id;
      if (deep) {
        this.last = deep.id;
        this.seen.add(deep.id);
        const first = !this.visited.has(deep.id);
        this.visited.add(deep.id);
        this.events.emit('enter', { chamber: deep, first });
      }
    }
    if (!this.sealedBoss && inRect(this.level.sealRect, x, z)) {
      this.sealedBoss = true;
      this.lock(this.level.bossChamber);
      this.events.emit('sealed', null);
    }
  }

  /** Hurt whatever stands on a hazard this step. */
  stepHazards(dt: number, targets: readonly Target[]): void {
    for (const hit of this.hazards.step(dt, targets)) this.events.emit('hazard', hit);
  }

  /** A swing reached the cysts `inReach` says: chip them. */
  hitChests(inReach: (c: { x: number; z: number; size: number }) => boolean, damage = 1): { hit: number[]; broken: ChestBroken[] } {
    const r = this.chests.hit(inReach, damage);
    for (const b of r.broken) this.events.emit('chest', b);
    return r;
  }

  /** A swing reached the ore nodes `inReach` says: chip them. */
  hitOre(inReach: (n: { x: number; z: number; size: number }) => boolean, damage = 1): { hit: number[]; broken: OreBroken[] } {
    const r = this.ore.hit(inReach, damage);
    for (const b of r.broken) this.events.emit('ore', b);
    return r;
  }

  /** Everything solid right now: walls, obstacles, standing cysts and ore nodes, and the doors of locked chambers. */
  solids(): { box: Box; h: number }[] {
    const lv = this.level;
    const out = lv.walls.map((w) => ({ box: w.box, h: WALL_REACH }));
    for (const o of lv.obstacles) out.push({ box: { x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2 }, h: o.h });
    for (const c of this.chests.solids()) out.push({ box: c.box, h: c.h });
    for (const o of this.ore.solids()) out.push({ box: o.box, h: o.h });
    for (const d of lv.doors) if (this.locked.has(d.chamber)) out.push({ box: d.box, h: WALL_REACH });
    return out;
  }

  /** Mirror the current solids into the combat physics world (replaces what this level added before). */
  syncPhysics(world: PhysicsWorld): void {
    world.boxes = world.boxes.filter((b) => !this.owned.includes(b));
    this.owned = this.solids().map(({ box: c, h }) => world.add(aabb(c.x, h / 2, c.z, c.hx * 2, h, c.hz * 2)));
  }

  /** Take this level's solids out of the physics world. */
  removePhysics(world: PhysicsWorld): void {
    world.boxes = world.boxes.filter((b) => !this.owned.includes(b));
    this.owned = [];
  }
}

export { chamberRect };
