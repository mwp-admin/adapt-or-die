// The Gene Shaper machine in a run: when is the player close enough to press E at it? Pure, so the rule has a test.
import type { LevelDef } from '../world/level';

/** True when (x, z) is within `reach` metres of the level's machine (false on a level without one). */
export function shaperInReach(level: Pick<LevelDef, 'shop'>, x: number, z: number, reach: number): boolean {
  const m = level.shop;
  return m !== null && Math.hypot(x - m.x, z - m.z) <= reach;
}
