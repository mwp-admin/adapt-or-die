// The bow's aim preview, without the drawing: where each arrow of the pending shot would fly, and what it would hit.
// It reads the shot's own effect (range, size, pierce, count, spread) and the same wall sweep and fan the real projectile uses, so the line
// ends where the arrow would die. Germs are tested against the whole line; a piercing arrow takes `pierce` + 1 of them, nearest first.
import { num, type EffectDef, type SkillDef, type Vars } from '../../core';
import { fanAngles, PROJECTILE_HEIGHT } from '../effects/projectile';
import { firstWallEntry, type WallBox, type WallCylinder } from './Transients';

export interface ShotLine {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  length: number;
  /** the arrow's hit radius: the line is drawn this wide each side */
  size: number;
  /** the line ends on a wall (or pillar, or ore / cyst box) and not at the end of its range */
  wall: boolean;
  /** indices into the `targets` given: the germs the arrow would hit */
  hits: number[];
}

export interface PreviewTarget {
  x: number;
  z: number;
  r: number;
}

const val = (def: EffectDef, vars: Vars, key: string, fallback: number): number => (def[key] === undefined ? fallback : num(def[key] as number | string, vars));

/**
 * The projectile effect a charging skill will loose, or null when the skill's current state does not charge toward one
 * (a sword slam or the spear's flurry have no arrow to show).
 */
export function pendingProjectile(def: SkillDef, stateIndex: number): EffectDef | null {
  if (!def.states[stateIndex]?.tags?.charge) return null;
  for (const st of def.states.slice(stateIndex + 1)) for (const e of st.effects ?? []) if (e.type === 'projectile') return e;
  return null;
}

/** One line per arrow, from the shooter's feet along `dir` (+ the fan), at the arrow's flying height. `def` is the effect after mods (`AdaptationRuntime.resolveEffect`). */
export function previewShots(
  def: EffectDef,
  vars: Vars,
  from: { x: number; y: number; z: number },
  dir: { x: number; z: number },
  walls: readonly WallBox[],
  pillars: readonly WallCylinder[],
  targets: readonly PreviewTarget[],
): ShotLine[] {
  const count = Math.max(1, Math.round(val(def, vars, 'count', 1)));
  const range = val(def, vars, 'range', 12);
  const size = val(def, vars, 'size', 0.3);
  const pierce = Math.round(val(def, vars, 'pierce', 0));
  const base = Math.atan2(dir.x, dir.z);
  return fanAngles(count, val(def, vars, 'spread', 0)).map((off) => {
    const a = base + off;
    const dx = Math.sin(a);
    const dz = Math.cos(a);
    const t = firstWallEntry(walls, pillars, from.y + PROJECTILE_HEIGHT, from.x, from.z, from.x + dx * range, from.z + dz * range);
    const length = range * (t ?? 1);
    const reach: { i: number; along: number }[] = [];
    targets.forEach((g, i) => {
      const along = (g.x - from.x) * dx + (g.z - from.z) * dz;
      const across = Math.abs((g.x - from.x) * -dz + (g.z - from.z) * dx);
      // ahead of the bow and within the arrow's width of the line (the cap past the end is the arrow's own reach)
      if (along > -g.r && along < length + g.r && across <= size + g.r) reach.push({ i, along });
    });
    reach.sort((p, q) => p.along - q.along);
    return {
      x0: from.x,
      z0: from.z,
      x1: from.x + dx * length,
      z1: from.z + dz * length,
      length,
      size,
      wall: t !== null,
      hits: reach.slice(0, pierce + 1).map((r) => r.i),
    };
  });
}
