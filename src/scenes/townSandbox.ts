import type { Object3D } from 'three';
import { box, type AABB, type Cylinder } from '../game/physics/World';
import type { IsoCamera } from '../game/camera/IsoCamera';
import { buildTownModel } from './townModel';
import { insideOutline, islandOutline, islandRim, type Pt } from './townIsland';
import layout from './town.layout.json';

/**
 * The combat sandbox in the town: the run's own sim (player, weapons, dash, hits, fx, sfx) plays on the town's floor, with a
 * training dummy to hit. main.ts owns the sim and implements this; the town scene only hangs it in its three scene and asks
 * where the player stands. Without it (tests) the town walks the knight by itself as before.
 */
export interface TownCombat {
  /** every combat visual (bodies, smears, particles, numbers): the scene adds it to its own three scene */
  root: Object3D;
  /** the town was entered: player to `at`, town solids in the physics world, the dummy up */
  enter(at: { x: number; z: number }): void;
  exit(): void;
  /** one fixed step; `active` false (a panel is open) holds the sim */
  step(dt: number, active: boolean): void;
  /** before each draw: poses the bodies and runs the fx; returns the player's drawn spot */
  frame(alpha: number, dt: number, cam: IsoCamera): { x: number; z: number };
  position(): { x: number; z: number };
  teleport(x: number, z: number): void;
  /** the bodies that cast a shadow */
  casters(): Object3D[];
}

/** Walls reach well above any dash or jump. */
const WALL_H = 12;

/** The town's solids for the physics world: every building footprint. The edge is not a box any more (see `townPillars`). Pads and the gate are walk-through. */
export function townSolids(l: typeof layout = layout): AABB[] {
  const m = buildTownModel(l);
  return m.boxes.map((b) => box(b.x, WALL_H / 2, b.z, b.hx * 2, WALL_H, b.hz * 2));
}

/** The town's round solids: the Tree's trunk is a cylinder, so the knight slides round it; then the rim, a chain of cylinders just outside the island's outline (shots stop at it too). */
export function townPillars(l: typeof layout = layout): Cylinder[] {
  return [...buildTownModel(l).circles.map((c) => ({ x: c.x, z: c.z, r: c.r, minY: 0, maxY: WALL_H })), ...islandRim(l)];
}

/** Where the knight's feet may end a step: over the island's ground. The rim is the wall; this is the backstop behind it. */
export function townKeepIn(poly: readonly Pt[] = islandOutline()): (x: number, z: number) => boolean {
  return (x, z) => insideOutline(poly, x, z);
}

/**
 * The dummy never dies: it counts the seconds since the last hit and, once `resetAfter` has passed with it hurt, says
 * "back to full". A hit that would leave it nearly dead resets it at once (`floor`, a share of max HP).
 */
export class DummyKeeper {
  private idle = 0;
  private hurt = false;

  constructor(
    private resetAfter: number,
    private floor = 0.1,
  ) {}

  /** A hit landed: the clock starts over. Returns true when the dummy must be refilled right now. */
  hit(hp: number, maxHp: number): boolean {
    this.idle = 0;
    this.hurt = true;
    return hp <= maxHp * this.floor;
  }

  /** Call every step; true once it has been left alone long enough to be refilled. */
  step(dt: number): boolean {
    if (!this.hurt) return false;
    this.idle += dt;
    if (this.idle < this.resetAfter) return false;
    this.reset();
    return true;
  }

  reset(): void {
    this.idle = 0;
    this.hurt = false;
  }
}
