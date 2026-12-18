// The level generator: one seeded level per run, built from the chamber templates (data/rooms).
// Pure data in, pure data out (no Three.js). A level = chambers joined by corridors, a winding main path from the
// entrance to the boss chamber, and a few dead-end branches. Everything is in world metres, the start chamber at (0, 0).
// Ported from the jam build; the biomes, crystal nodes, gust/mucus floors and the exit pad are not part of this game.
import type { ChestDef, HazardDef, LevelTuning, ObstacleDef, RoomDef } from '../../core/content/schema';
import { between, hash, shuffle, rng } from './rng';
import { type OreNodeDef, type OreSpec, placeOre } from './oreNodes';
import { validateLevel } from './validate';
import { type Box, buildWalls, inRect, type Rect, type Wall } from './walls';

export type ChamberKind = 'start' | 'combat' | 'branch' | 'boss' | 'shop';

export interface Chamber {
  id: string;
  kind: ChamberKind;
  /** the room template this chamber is built from */
  template: string;
  cx: number;
  cz: number;
  halfX: number;
  halfZ: number;
  /** 0..1 how far along the main path (a branch has its parent's) */
  section: number;
  onPath: boolean;
  /** grid cell, for tools and tests */
  cell: { gx: number; gz: number };
}

/** A free floor spot a germ can appear on. */
export interface Slot {
  x: number;
  z: number;
  chamber: string;
}

export interface Corridor {
  from: string;
  to: string;
  rect: Rect;
}

/** A plug in a corridor mouth. It is solid while its chamber is locked (a fight, or the boss seal) and gone otherwise. */
export interface Door {
  chamber: string;
  box: Box;
  /** which way the corridor runs out of the chamber, for the view */
  side: Dir;
}

export interface LevelDef {
  seed: number;
  chambers: Chamber[];
  corridors: Corridor[];
  doors: Door[];
  /** every walkable rectangle: chambers + corridors */
  floors: Rect[];
  walls: Wall[];
  /** rim wall depth */
  wallThickness: number;
  obstacles: (ObstacleDef & { chamber: string })[];
  hazards: HazardDef[];
  chests: (ChestDef & { chamber: string })[];
  /** ore nodes: breakable, solid, each holds one of the run's resources */
  ore: OreNodeDef[];
  slots: Slot[];
  playerSpawn: { x: number; z: number };
  /** the Gene Shaper: the one shop chamber and the machine in it (null when the tuning names no shop room) */
  shop: { chamber: string; x: number; z: number } | null;
  bossChamber: string;
  bossSpawn: { x: number; z: number };
  /** inside the boss chamber, beyond this rectangle the room seals */
  sealRect: Rect;
  /** overall rectangle of the level incl. walls (the camera stays inside it) */
  bounds: Rect;
}

const LANE_DEPTH = 4.5; // clear space inside a chamber in front of each corridor mouth
const MAX_GX = 2; // the path stays inside this many columns either side of the start
const ATTEMPTS = 24;

export type Dir = 'north' | 'south' | 'east' | 'west';
const DIRS: Record<Dir, { dx: number; dz: number; opposite: Dir }> = {
  north: { dx: 0, dz: -1, opposite: 'south' },
  south: { dx: 0, dz: 1, opposite: 'north' },
  east: { dx: 1, dz: 0, opposite: 'west' },
  west: { dx: -1, dz: 0, opposite: 'east' },
};
/** the main path never goes south: the camera looks north, a path that climbs the screen reads best */
const PATH_DIRS: Dir[] = ['north', 'east', 'west'];

interface Cell {
  gx: number;
  gz: number;
}
const key = (c: Cell) => `${c.gx},${c.gz}`;

const dirBetween = (a: Cell, b: Cell): Dir => (b.gx > a.gx ? 'east' : b.gx < a.gx ? 'west' : b.gz < a.gz ? 'north' : 'south');

/** Walk `len` cells from (0,0) without crossing itself (depth-first, random turns). */
function walkPath(len: number, rand: () => number): Cell[] | null {
  const path: Cell[] = [{ gx: 0, gz: 0 }];
  const seen = new Set([key(path[0]!)]);
  const step = (): boolean => {
    if (path.length === len) return true;
    const at = path[path.length - 1]!;
    const last = path.length > 1 ? dirBetween(path[path.length - 2]!, at) : null;
    // turn rather than run on: the same direction as the last step is tried last, so the path winds
    const order = shuffle(PATH_DIRS, rand).sort((a, b) => Number(a === last) - Number(b === last));
    for (const d of order) {
      const next = { gx: at.gx + DIRS[d].dx, gz: at.gz + DIRS[d].dz };
      if (Math.abs(next.gx) > MAX_GX || seen.has(key(next))) continue;
      path.push(next);
      seen.add(key(next));
      if (step()) return true;
      path.pop();
      seen.delete(key(next));
    }
    return false;
  };
  return step() ? path : null;
}

interface Placed {
  chamber: Chamber;
  room: RoomDef;
  mirror: boolean;
}

/** The level tuning with a run's size on it: the site card's chamber and side-branch ranges replace the data defaults (null = the defaults). */
export function sizedTune(tune: LevelTuning, size: { chambers: readonly [number, number]; branches: readonly [number, number] } | null | undefined): LevelTuning {
  return size ? { ...tune, chambers: [size.chambers[0], size.chambers[1]], branches: [size.branches[0], size.branches[1]] } : tune;
}

/**
 * Generate the level of one run. Same seed, same level. Walks up to ATTEMPTS derived seeds until one passes
 * `validateLevel` (everything reachable), so a bad roll is never played.
 */
export function generateLevel(rooms: ReadonlyMap<string, RoomDef>, tune: LevelTuning, seed: number, ore?: OreSpec): LevelDef {
  let lastErrors: string[] = [];
  for (let attempt = 0; attempt < ATTEMPTS; attempt++) {
    const used = (seed + attempt * 7919) >>> 0;
    const level = build(rooms, tune, used, ore);
    if (!level) continue;
    lastErrors = validateLevel(level);
    if (lastErrors.length === 0) return level;
  }
  throw new Error(`generateLevel: no valid level for seed ${seed}: ${lastErrors.join('; ') || 'no path fits'}`);
}

function build(roomsById: ReadonlyMap<string, RoomDef>, tune: LevelTuning, seed: number, oreSpec?: OreSpec): LevelDef | null {
  const rand = rng(seed);
  const templates = tune.rooms.map((id) => roomsById.get(id)!);
  const bossTemplate = roomsById.get(tune.bossRoom)!;
  const wallT = tune.wall.thickness;
  const corridorLength = tune.corridor.length;

  // 1. the main path and the dead ends
  const pathLen = between(rand, tune.chambers) + 1; // + the boss chamber
  const path = walkPath(Math.max(2, pathLen), rand);
  if (!path) return null;
  const used = new Set(path.map(key));
  const branches: { cell: Cell; parent: number; dir: Dir }[] = [];
  const wantBranches = between(rand, tune.branches);
  for (const parent of shuffle([...Array(path.length - 2).keys()].map((i) => i + 1), rand)) {
    if (branches.length >= wantBranches) break;
    const at = path[parent]!;
    const dir = shuffle(Object.keys(DIRS) as Dir[], rand).find((d) => {
      const c = { gx: at.gx + DIRS[d].dx, gz: at.gz + DIRS[d].dz };
      return !used.has(key(c)) && Math.abs(c.gx) <= MAX_GX + 1;
    });
    if (!dir) continue;
    const cell = { gx: at.gx + DIRS[dir].dx, gz: at.gz + DIRS[dir].dz };
    used.add(key(cell));
    branches.push({ cell, parent, dir });
  }
  // the Gene Shaper: one more dead end, its own pass so the site's branch range stays the count of fights and cysts
  const shopTemplate = tune.shopRoom ? roomsById.get(tune.shopRoom) : undefined;
  let shopBranch: (typeof branches)[number] | null = null;
  if (shopTemplate) {
    for (const parent of shuffle([...Array(path.length - 2).keys()].map((i) => i + 1), rand)) {
      const at = path[parent]!;
      const dir = shuffle(Object.keys(DIRS) as Dir[], rand).find((d) => {
        const c = { gx: at.gx + DIRS[d].dx, gz: at.gz + DIRS[d].dz };
        return !used.has(key(c)) && Math.abs(c.gx) <= MAX_GX + 1;
      });
      if (!dir) continue;
      const cell = { gx: at.gx + DIRS[dir].dx, gz: at.gz + DIRS[dir].dz };
      used.add(key(cell));
      shopBranch = { cell, parent, dir };
      break;
    }
    if (!shopBranch) return null; // no free cell beside the path: another seed
  }

  // 2. pick a template per cell and size the grid so every chamber fits its cell plus a corridor
  const pick = (): RoomDef => templates[Math.floor(rand() * templates.length)]!;
  const placed: Placed[] = [];
  const rooms: { cell: Cell; kind: ChamberKind; room: RoomDef; section: number; onPath: boolean }[] = [];
  path.forEach((cell, i) => {
    const last = i === path.length - 1;
    rooms.push({
      cell,
      kind: last ? 'boss' : i === 0 ? 'start' : 'combat',
      room: last ? bossTemplate : pick(),
      section: i / (path.length - 1),
      onPath: true,
    });
  });
  branches.forEach((b) => rooms.push({ cell: b.cell, kind: 'branch', room: pick(), section: b.parent / (path.length - 1), onPath: false }));
  if (shopBranch && shopTemplate) rooms.push({ cell: shopBranch.cell, kind: 'shop', room: shopTemplate, section: shopBranch.parent / (path.length - 1), onPath: false });
  const pitchX = 2 * Math.max(...rooms.map((r) => r.room.bounds.halfX)) + corridorLength;
  const pitchZ = 2 * Math.max(...rooms.map((r) => r.room.bounds.halfZ)) + corridorLength;
  rooms.forEach((r, i) => {
    const cx = r.cell.gx * pitchX;
    const cz = r.cell.gz * pitchZ;
    const id = r.kind === 'boss' ? 'boss' : r.kind === 'start' ? 'start' : r.kind === 'shop' ? 'shop' : `${r.kind === 'branch' ? 'branch' : 'c'}${i}`;
    placed.push({
      chamber: { id, kind: r.kind, template: r.room.id, cx, cz, halfX: r.room.bounds.halfX, halfZ: r.room.bounds.halfZ, section: r.section, onPath: r.onPath, cell: r.cell },
      room: r.room,
      mirror: r.kind !== 'start' && rand() < 0.5,
    });
  });
  const at = (c: Cell) => placed.find((p) => p.chamber.cell.gx === c.gx && p.chamber.cell.gz === c.gz)!;

  // 3. corridors: main path, then branches. A plug sits at each end, flush against the chamber's wall line.
  const links: { a: Placed; b: Placed; dir: Dir }[] = [];
  for (let i = 0; i + 1 < path.length; i++) links.push({ a: at(path[i]!), b: at(path[i + 1]!), dir: dirBetween(path[i]!, path[i + 1]!) });
  [...branches, ...(shopBranch ? [shopBranch] : [])].forEach((br) => links.push({ a: at(path[br.parent]!), b: at(br.cell), dir: br.dir }));

  const corridors: Corridor[] = [];
  const doors: Door[] = [];
  const lanes: Rect[] = []; // clear zones inside chambers (corridor mouths)
  const cw = tune.corridor.width / 2;
  const t = tune.door.thickness / 2;
  for (const { a, b, dir } of links) {
    const A = a.chamber;
    const B = b.chamber;
    let rect: Rect;
    if (dir === 'east') rect = { x0: A.cx + A.halfX, x1: B.cx - B.halfX, z0: A.cz - cw, z1: A.cz + cw };
    else if (dir === 'west') rect = { x0: B.cx + B.halfX, x1: A.cx - A.halfX, z0: A.cz - cw, z1: A.cz + cw };
    else if (dir === 'north') rect = { z0: B.cz + B.halfZ, z1: A.cz - A.halfZ, x0: A.cx - cw, x1: A.cx + cw };
    else rect = { z0: A.cz + A.halfZ, z1: B.cz - B.halfZ, x0: A.cx - cw, x1: A.cx + cw };
    corridors.push({ from: A.id, to: B.id, rect });
    for (const [c, side] of [[A, dir], [B, DIRS[dir].opposite]] as const) {
      const w = cw + 0.8;
      lanes.push(
        side === 'east' ? { x0: c.cx + c.halfX - LANE_DEPTH, x1: c.cx + c.halfX, z0: c.cz - w, z1: c.cz + w }
        : side === 'west' ? { x0: c.cx - c.halfX, x1: c.cx - c.halfX + LANE_DEPTH, z0: c.cz - w, z1: c.cz + w }
        : side === 'north' ? { x0: c.cx - w, x1: c.cx + w, z0: c.cz - c.halfZ, z1: c.cz - c.halfZ + LANE_DEPTH }
        : { x0: c.cx - w, x1: c.cx + w, z0: c.cz + c.halfZ - LANE_DEPTH, z1: c.cz + c.halfZ },
      );
      doors.push({
        chamber: c.id,
        side,
        box:
          side === 'east' ? { x: c.cx + c.halfX + t, z: c.cz, hx: t, hz: cw }
          : side === 'west' ? { x: c.cx - c.halfX - t, z: c.cz, hx: t, hz: cw }
          : side === 'north' ? { x: c.cx, z: c.cz - c.halfZ - t, hx: cw, hz: t }
          : { x: c.cx, z: c.cz + c.halfZ + t, hx: cw, hz: t },
      });
    }
  }
  const boss = placed.find((p) => p.chamber.kind === 'boss')!.chamber;
  const shopChamber = placed.find((p) => p.chamber.kind === 'shop')?.chamber ?? null;

  // 4. fill each chamber from its template (mirrored sometimes), moved to its place
  const touches = (r: Rect, x: number, z: number, hx: number, hz: number) => x + hx > r.x0 && x - hx < r.x1 && z + hz > r.z0 && z - hz < r.z1;
  const obstacles: LevelDef['obstacles'] = [];
  const hazards: HazardDef[] = [];
  const chests: LevelDef['chests'] = [];
  const slots: Slot[] = [];
  placed.forEach(({ chamber: c, room, mirror }) => {
    const mx = (x: number) => c.cx + (mirror ? -x : x);
    const mz = (z: number) => c.cz + z;
    for (const o of room.obstacles) {
      const x = mx(o.x);
      const z = mz(o.z);
      if (lanes.some((l) => touches(l, x, z, o.w / 2, o.d / 2))) continue;
      obstacles.push({ ...o, x, z, chamber: c.id });
    }
    for (const h of room.hazards) {
      const x = mx(h.x);
      const z = mz(h.z);
      if (lanes.some((l) => touches(l, x, z, h.w / 2, h.d / 2))) continue;
      hazards.push({ ...h, id: `${c.id}_${h.id}`, x, z });
    }
    // a cyst is the reward for a detour: only the dead ends hold one
    if (c.kind === 'branch') {
      for (const ch of room.chests) {
        const x = mx(ch.x);
        const z = mz(ch.z);
        if (lanes.some((l) => touches(l, x, z, ch.size / 2, ch.size / 2))) continue;
        chests.push({ ...ch, id: `${c.id}_${ch.id}`, x, z, chamber: c.id });
      }
    }
    if (c.kind !== 'start' && c.kind !== 'shop') for (const s of room.spawns.enemies) slots.push({ x: mx(s.x), z: mz(s.z), chamber: c.id });
  });

  // ore: its own random stream, so a level's chambers and fights do not change with the run's resources
  const playerSpawn = { x: placed[0]!.chamber.cx + placed[0]!.room.spawns.player.x, z: placed[0]!.chamber.cz + placed[0]!.room.spawns.player.z };
  const ore = oreSpec
    ? placeOre(
        placed.filter((p) => p.chamber.kind !== 'shop').map((p) => p.chamber),
        oreSpec,
        rng(seed ^ hash('ore')),
        (x, z, pad) =>
          lanes.some((l) => touches(l, x, z, pad, pad)) ||
          obstacles.some((o) => Math.abs(x - o.x) < o.w / 2 + pad && Math.abs(z - o.z) < o.d / 2 + pad) ||
          hazards.some((h) => Math.abs(x - h.x) < h.w / 2 + pad && Math.abs(z - h.z) < h.d / 2 + pad) ||
          chests.some((c) => Math.abs(x - c.x) < c.size / 2 + pad && Math.abs(z - c.z) < c.size / 2 + pad),
        [{ ...playerSpawn, r: 3 }, ...slots.map((s) => ({ x: s.x, z: s.z, r: 1.2 }))],
      )
    : [];

  // 5. floors, walls, overall bounds
  const floors: Rect[] = [
    ...placed.map(({ chamber: c }) => ({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ })),
    ...corridors.map((c) => c.rect),
  ];
  const walls = buildWalls(floors, wallT, tune.wall.height, tune.wall.frontHeight);
  const bounds: Rect = {
    x0: Math.min(...floors.map((f) => f.x0)) - wallT,
    x1: Math.max(...floors.map((f) => f.x1)) + wallT,
    z0: Math.min(...floors.map((f) => f.z0)) - wallT,
    z1: Math.max(...floors.map((f) => f.z1)) + wallT,
  };
  const start = placed[0]!;
  const bossPlaced = placed.find((p) => p.chamber.kind === 'boss')!;
  const bs = bossPlaced.room.spawns.boss ?? { x: 0, z: 0 };
  const inset = 2.5;
  return {
    seed,
    chambers: placed.map((p) => p.chamber),
    corridors,
    doors,
    floors,
    walls,
    wallThickness: wallT,
    obstacles,
    hazards,
    chests,
    ore,
    slots,
    playerSpawn,
    shop: shopChamber ? { chamber: shopChamber.id, x: shopChamber.cx, z: shopChamber.cz - 1.5 } : null,
    bossChamber: boss.id,
    bossSpawn: { x: boss.cx + (bossPlaced.mirror ? -bs.x : bs.x), z: boss.cz + bs.z },
    sealRect: { x0: boss.cx - boss.halfX + inset, x1: boss.cx + boss.halfX - inset, z0: boss.cz - boss.halfZ + inset, z1: boss.cz + boss.halfZ - inset },
    bounds,
  };
}

const chamberRect = (c: Chamber): Rect => ({ x0: c.cx - c.halfX, x1: c.cx + c.halfX, z0: c.cz - c.halfZ, z1: c.cz + c.halfZ });

/** The chamber whose floor holds (x, z), or null in a corridor / outside. */
export function chamberAt(level: LevelDef, x: number, z: number): Chamber | null {
  return level.chambers.find((c) => inRect(chamberRect(c), x, z)) ?? null;
}

export { chamberRect };

/** Is (x, z) floor a body of radius `pad` can stand on: inside a floor rectangle, clear of obstacles and cysts? */
export function levelFree(level: LevelDef, x: number, z: number, pad: number): boolean {
  if (!level.floors.some((f) => inRect(f, x, z))) return false;
  const hits = (b: Box) => Math.abs(x - b.x) < b.hx + pad && Math.abs(z - b.z) < b.hz + pad;
  if (level.walls.some((w) => hits(w.box))) return false;
  if (level.obstacles.some((o) => hits({ x: o.x, z: o.z, hx: o.w / 2, hz: o.d / 2 }))) return false;
  if (level.ore.some((o) => hits({ x: o.x, z: o.z, hx: o.size / 2, hz: o.size / 2 }))) return false;
  return !level.chests.some((c) => hits({ x: c.x, z: c.z, hx: c.size / 2, hz: c.size / 2 }));
}
