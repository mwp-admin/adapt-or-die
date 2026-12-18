// Where the dressing props of a level stand: a seeded scatter over the chambers. Pure logic, no meshes (LevelDressing draws them).
// Props are looks only and never collide, so the scatter keeps them off everything that must stay readable and walkable:
// the corridor mouths and doors, hazards, cysts, pillars, spawn slots, the player and boss spots.
import type { DressingTuning } from '../../core/content/schema';
import type { LevelDef } from './generate';
import { hash, rng } from './rng';
import type { Rect } from './walls';

export type DressingProp = DressingTuning['props'][number];

export interface DressingSpot {
  /** index into `tune.props` */
  prop: number;
  x: number;
  z: number;
  yaw: number;
  /** footprint width, m */
  size: number;
  where: 'rim' | 'floor';
  /** the wall a rim prop stands along, null out on the floor */
  side: 'north' | 'south' | 'east' | 'west' | null;
}

const ATTEMPTS = 10; // tries to find a free spot for one prop
const SOUTH_BAND = 0.35; // share of the rim count that may go to the camera-side wall

const grow = (r: Rect, m: number): Rect => ({ x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m });
const within = (r: Rect, x: number, z: number): boolean => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** The ground a prop must stay off: boxes, each grown by the clearance of its kind plus the prop's own radius. */
function keepOut(level: LevelDef, tune: DressingTuning): { box: Rect; m: number }[] {
  const c = tune.clearance;
  const out: { box: Rect; m: number }[] = [];
  const rect = (x: number, z: number, hx: number, hz: number): Rect => ({ x0: x - hx, x1: x + hx, z0: z - hz, z1: z + hz });
  for (const k of level.corridors) out.push({ box: k.rect, m: c.mouth });
  for (const d of level.doors) out.push({ box: rect(d.box.x, d.box.z, d.box.hx, d.box.hz), m: c.mouth });
  for (const h of level.hazards) out.push({ box: rect(h.x, h.z, h.w / 2, h.d / 2), m: c.hazard });
  for (const o of level.obstacles) out.push({ box: rect(o.x, o.z, o.w / 2, o.d / 2), m: c.solid });
  for (const ch of level.chests) out.push({ box: rect(ch.x, ch.z, ch.size / 2, ch.size / 2), m: c.solid });
  for (const s of level.slots) out.push({ box: rect(s.x, s.z, 0, 0), m: c.spawn });
  for (const p of [level.playerSpawn, level.bossSpawn]) out.push({ box: rect(p.x, p.z, 0, 0), m: c.spawn });
  return out;
}

/** Same level and tuning, same props. `lowfx` keeps only `tune.lowfxCount` of them. */
export function scatterDressing(level: LevelDef, tune: DressingTuning, lowfx = false): DressingSpot[] {
  const rand = rng(level.seed ^ hash('dressing'));
  const off = keepOut(level, tune);
  const spots: DressingSpot[] = [];
  const share = lowfx ? tune.lowfxCount : 1;

  const pick = (where: 'rim' | 'floor', tallOk: boolean): number => {
    const ok = tune.props.map((p, i) => ({ p, i })).filter(({ p }) => p.where.includes(where) && (tallOk || p.south));
    const sum = ok.reduce((a, { p }) => a + p.weight, 0);
    if (sum === 0) return -1;
    let t = rand() * sum;
    for (const { p, i } of ok) if ((t -= p.weight) <= 0) return i;
    return ok[ok.length - 1]!.i;
  };

  const free = (x: number, z: number, r: number): boolean =>
    !off.some(({ box, m }) => within(grow(box, m + r), x, z)) &&
    !spots.some((s) => Math.hypot(s.x - x, s.z - z) < s.size / 2 + r + tune.clearance.between);

  for (const c of level.chambers) {
    const room: Rect = { x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ };
    const area = (c.halfX * 2 * c.halfZ * 2) / 100;
    for (const where of ['rim', 'floor'] as const) {
      const want = Math.round(area * tune.density[where] * share);
      let placed = 0;
      for (let n = 0; n < want * 3 && placed < want; n++) {
        const side = where === 'rim' ? (['north', 'south', 'east', 'west'] as const)[Math.floor(rand() * 4)]! : null;
        // the camera-side wall gets only a few: a tall prop there would hide the player
        const south = side === 'south';
        if (south && rand() > SOUTH_BAND) continue;
        const i = pick(where, !south);
        if (i < 0) continue;
        const prop = tune.props[i]!;
        const size = prop.size[0] + rand() * (prop.size[1] - prop.size[0]);
        const r = size / 2;
        for (let a = 0; a < ATTEMPTS; a++) {
          let x: number;
          let z: number;
          if (side) {
            const depth = tune.rimGap + r + rand() * Math.max(0, tune.rimDepth - tune.rimGap - size);
            const along = rand();
            if (side === 'north' || side === 'south') {
              x = room.x0 + r + along * (room.x1 - room.x0 - size);
              z = side === 'north' ? room.z0 + depth : room.z1 - depth;
            } else {
              z = room.z0 + r + along * (room.z1 - room.z0 - size);
              x = side === 'west' ? room.x0 + depth : room.x1 - depth;
            }
          } else {
            x = room.x0 + tune.rimDepth + r + rand() * (room.x1 - room.x0 - 2 * (tune.rimDepth + r));
            z = room.z0 + tune.rimDepth + r + rand() * (room.z1 - room.z0 - 2 * (tune.rimDepth + r));
          }
          if (!free(x, z, r)) continue;
          spots.push({ prop: i, x, z, yaw: rand() * Math.PI * 2, size, where, side });
          placed++;
          break;
        }
      }
    }
  }
  return spots;
}
