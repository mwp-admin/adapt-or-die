import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../../game/physics/World';
import { CONTENT } from '../../game/testkit';
import { chamberAt, generateLevel, levelFree, LevelRuntime, sizedTune, validateLevel, type LevelDef } from '.';
import { readDataDir } from '../../core/content/readDataDir';
import { loadMeta } from '../../meta/loader';
import { runSetup } from '../../meta/runSetup';
import { seededRng } from '../../meta/sites';
import { Town } from '../../meta/town';
import { buildWalls, inRect } from './walls';

const TUNE = CONTENT.tuning.level;
const make = (seed: number): LevelDef => generateLevel(CONTENT.rooms, TUNE, seed);
const SEEDS = Array.from({ length: 120 }, (_, i) => i + 1);

describe('the Gene Shaper room', () => {
  it('every level has exactly one, off the main path, beside a path chamber and never the start or the boss', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      const shops = lv.chambers.filter((c) => c.kind === 'shop');
      expect(shops, `seed ${seed}`).toHaveLength(1);
      const shop = shops[0]!;
      expect(shop.onPath).toBe(false);
      const link = lv.corridors.filter((c) => c.from === shop.id || c.to === shop.id);
      expect(link, `seed ${seed}`).toHaveLength(1); // a dead end
      const parent = lv.chambers.find((c) => c.id === (link[0]!.from === shop.id ? link[0]!.to : link[0]!.from))!;
      expect(parent.onPath).toBe(true);
      expect(['start', 'boss']).not.toContain(parent.kind);
      expect(lv.shop?.chamber).toBe(shop.id);
    }
  });

  it('holds no germs, cysts or ore, and the player can walk to it without going near the boss chamber', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      expect(lv.slots.filter((s) => s.chamber === 'shop')).toEqual([]);
      expect(lv.chests.filter((c) => c.chamber === 'shop')).toEqual([]);
      expect(lv.ore.filter((o) => o.chamber === 'shop')).toEqual([]);
      expect(lv.obstacles.filter((o) => o.chamber === 'shop')).toEqual([]);
      expect(validateLevel(lv)).toEqual([]);
      const m = lv.shop!;
      expect(chamberAt(lv, m.x, m.z)?.id).toBe('shop');
    }
  });

  it('is absent when the tuning names no shop room, and a level is the same for the same seed', () => {
    const lv = generateLevel(CONTENT.rooms, { ...TUNE, shopRoom: undefined }, 9);
    expect(lv.shop).toBeNull();
    expect(lv.chambers.some((c) => c.kind === 'shop')).toBe(false);
    expect(make(9)).toEqual(make(9));
  });
});

describe('generateLevel', () => {
  it('is the same level for the same seed, another for another', () => {
    expect(make(42)).toEqual(make(42));
    expect(make(43).chambers.map((c) => c.cell)).not.toEqual(make(42).chambers.map((c) => c.cell));
  });

  it('makes a winding path start → boss with the asked chambers and branches, never going south', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      const path = lv.chambers.filter((c) => c.onPath);
      const side = lv.chambers.filter((c) => c.kind === 'branch'); // the Gene Shaper is a dead end of its own, not counted here
      // 3 to 4 fights between the start and the boss, 1 to 2 dead ends
      expect(path.length).toBeGreaterThanOrEqual(TUNE.chambers[0] + 1);
      expect(path.length).toBeLessThanOrEqual(TUNE.chambers[1] + 1);
      expect(side.length).toBeGreaterThanOrEqual(1);
      expect(side.length).toBeLessThanOrEqual(TUNE.branches[1]);
      expect(path[0]!.kind).toBe('start');
      expect(path.at(-1)!.kind).toBe('boss');
      expect(lv.chambers.filter((c) => c.kind === 'boss')).toHaveLength(1);
      for (let i = 1; i < path.length; i++) expect(path[i]!.cell.gz).toBeLessThanOrEqual(path[i - 1]!.cell.gz);
      expect(lv.corridors).toHaveLength(path.length - 1 + side.length + 1);
      expect([lv.chambers[0]!.cx, lv.chambers[0]!.cz]).toEqual([0, 0]);
    }
  });

  it('every level is playable: spawn, slots, chests and the boss spawn are reachable (no retry needed)', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      expect(validateLevel(lv)).toEqual([]);
      expect(lv.seed, `seed ${seed} needed a retry`).toBe(seed);
    }
  });

  it('keeps everything on floor, ids unique, and the start chamber calm', () => {
    for (const seed of [3, 7, 11, 19]) {
      const lv = make(seed);
      for (const s of lv.slots) expect(lv.floors.some((f) => inRect(f, s.x, s.z))).toBe(true);
      for (const c of lv.chests) expect(lv.floors.some((f) => inRect(f, c.x, c.z))).toBe(true);
      const ids = [...lv.hazards.map((h) => h.id), ...lv.chests.map((c) => c.id)];
      expect(new Set(ids).size).toBe(ids.length);
      expect(chamberAt(lv, lv.bossSpawn.x, lv.bossSpawn.z)?.kind).toBe('boss');
      expect(chamberAt(lv, lv.playerSpawn.x, lv.playerSpawn.z)?.kind).toBe('start');
      expect(lv.slots.some((s) => chamberAt(lv, s.x, s.z)?.kind === 'start')).toBe(false);
    }
  });

  it('a cyst is the reward of a dead end: chests only in branches, and every level has one', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      expect(lv.chests.length).toBeGreaterThanOrEqual(1);
      for (const c of lv.chests) expect(lv.chambers.find((ch) => ch.id === c.chamber)!.kind).toBe('branch');
    }
  });

  it('has hazards, and obstacles and hazards stay out of the corridor mouths', () => {
    let acid = 0;
    let spikes = 0;
    for (const seed of SEEDS) {
      const lv = make(seed);
      for (const h of lv.hazards) h.kind === 'acid' ? acid++ : spikes++;
      for (const o of lv.obstacles) for (const d of lv.doors.filter((d) => d.chamber === o.chamber)) {
        const clear = Math.abs(o.x - d.box.x) > o.w / 2 + d.box.hx || Math.abs(o.z - d.box.z) > o.d / 2 + d.box.hz;
        expect(clear).toBe(true);
      }
    }
    expect(acid).toBeGreaterThan(0);
    expect(spikes).toBeGreaterThan(0);
  });

  it('every corridor end has a door, flush against the chamber wall line, as wide as the corridor', () => {
    const lv = make(5);
    expect(lv.doors).toHaveLength(lv.corridors.length * 2);
    for (const k of lv.corridors) for (const id of [k.from, k.to]) {
      const c = lv.chambers.find((x) => x.id === id)!;
      const d = lv.doors.find((x) => x.chamber === id && Math.abs(x.box.x - (k.rect.x0 + k.rect.x1) / 2) < 12 && Math.abs(x.box.z - (k.rect.z0 + k.rect.z1) / 2) < 12)!;
      expect(d).toBeDefined();
      const wide = Math.max(d.box.hx, d.box.hz);
      expect(wide).toBeCloseTo(TUNE.corridor.width / 2);
      // the plug is just outside its chamber, never inside it
      expect(chamberAt(lv, d.box.x, d.box.z)?.id).not.toBe(c.id);
    }
  });

  it('levelFree rejects walls, obstacles, cysts and the void', () => {
    const lv = make(9);
    const w = lv.walls[0]!.box;
    expect(levelFree(lv, w.x, w.z, 0.5)).toBe(false);
    expect(levelFree(lv, 1e4, 1e4, 0.5)).toBe(false);
    const o = lv.obstacles[0]!;
    expect(levelFree(lv, o.x, o.z, 0.5)).toBe(false);
    expect(levelFree(lv, lv.playerSpawn.x, lv.playerSpawn.z, 0.5)).toBe(true);
  });
});

describe('buildWalls', () => {
  it('walls a lone rectangle all round and leaves the mouth of a corridor open', () => {
    const room = { x0: -5, x1: 5, z0: -5, z1: 5 };
    expect(buildWalls([room], 1, 3, 3)).toHaveLength(4);
    const hall = { x0: 5, x1: 15, z0: -2, z1: 2 };
    const walls = buildWalls([room, hall], 1, 3, 3);
    // no east wall segment of the room covers the corridor's z range
    const east = walls.filter((w) => w.side === 'east' && Math.abs(w.box.x - 5.5) < 1e-6);
    for (const w of east) expect(w.box.z - w.box.hz >= 2 - 1e-6 || w.box.z + w.box.hz <= -2 + 1e-6).toBe(true);
  });
});

describe('LevelRuntime', () => {
  const lv = make(7);
  const inside = (id: string, dx = 0, dz = 0) => {
    const c = lv.chambers.find((x) => x.id === id)!;
    return { x: c.cx + dx, z: c.cz + dz };
  };

  it('says "enter" once the player is well inside a chamber, and "first" only the first time', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const seen: string[] = [];
    rt.events.on('enter', (e) => seen.push(`${e.chamber.id}${e.first ? '+' : ''}`));
    const c = lv.chambers.find((x) => x.id === 'c1')!;
    // standing on the chamber's edge is not "inside" yet
    rt.track(c.cx + c.halfX - 0.5, c.cz);
    expect(seen).toEqual([]);
    rt.track(inside('c1').x, inside('c1').z);
    rt.track(inside('c2').x, inside('c2').z);
    rt.track(inside('c1').x, inside('c1').z);
    expect(seen).toEqual(['c1+', 'c2+', 'c1']);
  });

  it('a locked chamber puts its doors into the physics world; clearing takes them out again', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const world = new PhysicsWorld();
    rt.syncPhysics(world);
    const open = world.boxes.length;
    const doors = lv.doors.filter((d) => d.chamber === 'c1').length;
    expect(doors).toBeGreaterThanOrEqual(2);
    rt.lock('c1');
    rt.syncPhysics(world);
    expect(world.boxes.length).toBe(open + doors);
    rt.clear('c1');
    rt.syncPhysics(world);
    expect(world.boxes.length).toBe(open);
    expect(rt.isCleared('c1')).toBe(true);
    expect(rt.clearedCount).toBe(1);
    rt.removePhysics(world);
    expect(world.boxes).toHaveLength(0);
  });

  it('walls reach far above any jump', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const world = new PhysicsWorld();
    rt.syncPhysics(world);
    expect(Math.max(...world.boxes.map((b) => b.max.y))).toBeGreaterThan(10);
  });

  it('the boss chamber seals behind the player once, and locks its doors', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    let sealed = 0;
    rt.events.on('sealed', () => sealed++);
    const near = inside('boss', 0, lv.chambers.find((c) => c.id === 'boss')!.halfZ - 0.5);
    rt.track(near.x, near.z);
    expect(sealed).toBe(0);
    rt.track(lv.bossSpawn.x, lv.bossSpawn.z);
    rt.track(lv.bossSpawn.x, lv.bossSpawn.z);
    expect(sealed).toBe(1);
    expect(rt.sealed).toBe(true);
    expect(rt.isLocked('boss')).toBe(true);
  });

  it('a hazard hurts on stepping in, then every interval while you stay, and not when you leave', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const h = lv.hazards.find((x) => x.kind === 'acid')!;
    const hits: number[] = [];
    rt.events.on('hazard', (e) => hits.push(e.damage));
    const on = [{ id: 'p', x: h.x, z: h.z, radius: 0.3 }];
    rt.stepHazards(0.02, on);
    expect(hits).toEqual([h.damage]);
    for (let t = 0; t < h.interval - 0.05; t += 0.02) rt.stepHazards(0.02, on);
    expect(hits).toHaveLength(1);
    rt.stepHazards(0.1, on);
    expect(hits).toHaveLength(2);
    rt.stepHazards(0.02, [{ id: 'p', x: h.x + 100, z: h.z, radius: 0.3 }]);
    rt.stepHazards(0.02, on); // stepping in again hurts at once
    expect(hits).toHaveLength(3);
  });

  it('a cyst takes its hp in hits, then bursts into its DNA, and stops being solid', () => {
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const c = lv.chests[0]!;
    const world = new PhysicsWorld();
    rt.syncPhysics(world);
    const standing = world.boxes.length;
    const bursts: number[] = [];
    rt.events.on('chest', (e) => bursts.push(e.dna));
    const near = (q: { x: number; z: number }) => Math.hypot(q.x - c.x, q.z - c.z) < 1;
    for (let i = 0; i < c.hp - 1; i++) expect(rt.hitChests(near).hit).toEqual([0]);
    expect(bursts).toEqual([]);
    expect(rt.hitChests(near).broken).toHaveLength(1);
    expect(bursts).toEqual([c.loot.dna]);
    expect(rt.hitChests(near).hit).toEqual([]); // already broken
    rt.syncPhysics(world);
    expect(world.boxes.length).toBe(standing - 1);
  });
});

describe('sizedTune (the site card picks the level size)', () => {
  const sized = (chambers: [number, number], branches: [number, number]) => sizedTune(TUNE, { chambers, branches });

  it('without a size the data defaults stand; with one only chambers and branches change', () => {
    expect(sizedTune(TUNE, null)).toBe(TUNE);
    expect(sizedTune(TUNE, undefined)).toBe(TUNE);
    expect({ ...sized([2, 2], [0, 0]), chambers: TUNE.chambers, branches: TUNE.branches }).toEqual(TUNE);
  });

  it('a run site card ("N chambers, M side branches") matches the generated level, for every site of every incursion', () => {
    const town = new Town(loadMeta(readDataDir('data/meta')).meta!);
    let cards = 0;
    for (const inc of town.meta.incursions.values()) {
      for (const site of town.sitesFor(inc.id, seededRng(11))) {
        const card = runSetup(town, inc.id, site.id).level;
        if (!card) continue;
        cards++;
        for (const seed of SEEDS.slice(0, 25)) {
          const lv = generateLevel(CONTENT.rooms, sizedTune(TUNE, card), seed);
          const main = lv.chambers.filter((c) => c.onPath && c.kind !== 'boss').length; // the card counts the start and the fights, not the boss room
          const side = lv.chambers.filter((c) => c.kind === 'branch').length; // the Gene Shaper is not a branch of the card
          expect(main).toBeGreaterThanOrEqual(card.chambers[0]);
          expect(main).toBeLessThanOrEqual(card.chambers[1]);
          expect(side).toBeLessThanOrEqual(card.branches[1]);
        }
      }
    }
    expect(cards).toBeGreaterThan(5);
  });

  it('a bigger site makes a bigger level', () => {
    const count = (chambers: [number, number]) => SEEDS.slice(0, 30).reduce((n, seed) => n + generateLevel(CONTENT.rooms, sized(chambers, [1, 1]), seed).chambers.length, 0);
    expect(count([6, 6])).toBeGreaterThan(count([2, 2]));
    expect(generateLevel(CONTENT.rooms, sized([2, 2], [0, 0]), 5).chambers.map((c) => c.kind)).toEqual(['start', 'combat', 'boss', 'shop']);
  });
});
