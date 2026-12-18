import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../game/testkit';
import { generateLevel, levelFree, LevelRuntime, validateLevel, chamberAt } from '.';
import { OreField } from './oreField';

const TUNE = CONTENT.tuning.level;
const ORE = CONTENT.tuning.ore;
const SEEDS = Array.from({ length: 120 }, (_, i) => i + 1);
const RESOURCES = ['glucose', 'iron', 'calcium'];
const make = (seed: number, resources: readonly string[] = RESOURCES) => generateLevel(CONTENT.rooms, TUNE, seed, { tune: ORE, resources });

describe('ore placement', () => {
  it('is the same ore for the same seed and resources, and no ore without a spec', () => {
    expect(make(7).ore).toEqual(make(7).ore);
    expect(generateLevel(CONTENT.rooms, TUNE, 7).ore).toEqual([]);
    expect(make(7, []).ore).toEqual([]);
  });

  it('does not change the level itself: chambers, obstacles, chests and slots are as without ore', () => {
    for (const seed of SEEDS.slice(0, 30)) {
      const a = generateLevel(CONTENT.rooms, TUNE, seed);
      const b = make(seed);
      expect({ ...b, ore: [] }).toEqual(a);
    }
  });

  it('keeps to the per-chamber counts, off the boss chamber, with a resource from the run list', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      for (const c of lv.chambers) {
        const n = lv.ore.filter((o) => o.chamber === c.id).length;
        expect(n).toBeLessThanOrEqual(ORE.place.perChamber[c.kind][1]);
      }
      expect(lv.ore.filter((o) => o.chamber === lv.bossChamber)).toEqual([]);
      for (const o of lv.ore) expect(RESOURCES).toContain(o.resource);
    }
  });

  it('every level still plays: ore is reachable, inside its chamber, clear of the spawn and of each other', () => {
    let total = 0;
    for (const seed of SEEDS) {
      const lv = make(seed);
      expect(validateLevel(lv), `seed ${seed}`).toEqual([]);
      expect(lv.seed, `seed ${seed} needed a retry`).toBe(seed);
      total += lv.ore.length;
      for (const o of lv.ore) {
        expect(chamberAt(lv, o.x, o.z)?.id).toBe(o.chamber);
        expect(Math.hypot(o.x - lv.playerSpawn.x, o.z - lv.playerSpawn.z)).toBeGreaterThan(3);
        expect(levelFree(lv, o.x, o.z, 0)).toBe(false); // a node is solid
      }
      for (const a of lv.ore) for (const b of lv.ore) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(ORE.place.gap);
    }
    expect(total / SEEDS.length).toBeGreaterThan(2); // a run has ore to find
  });

  it('every resource of the run shows up when there are enough nodes (a bag, not dice)', () => {
    const lv = [...SEEDS.map((s) => make(s))].find((l) => l.ore.length >= RESOURCES.length)!;
    expect(new Set(lv.ore.slice(0, RESOURCES.length).map((o) => o.resource)).size).toBe(RESOURCES.length);
  });
});

describe('ore nodes in the runtime', () => {
  it('a node stands solid until its hp is spent, then breaks once and stops being solid', () => {
    const lv = make(3);
    const rt = new LevelRuntime(lv, TUNE.door.lockInset);
    const broken: string[] = [];
    rt.events.on('ore', ({ node }) => broken.push(node.id));
    const n = lv.ore[0]!;
    const solidsAt = () => rt.solids().filter((s) => s.box.x === n.x && s.box.z === n.z).length;
    expect(solidsAt()).toBe(1);
    const reach = (o: { x: number; z: number }) => o.x === n.x && o.z === n.z;
    for (let i = 0; i < n.hp - 1; i++) {
      const r = rt.hitOre(reach);
      expect(r.hit).toEqual([0]);
      expect(r.broken).toEqual([]);
    }
    expect(solidsAt()).toBe(1);
    expect(rt.hitOre(reach).broken).toHaveLength(1);
    expect(broken).toEqual([n.id]);
    expect(solidsAt()).toBe(0);
    expect(rt.hitOre(reach).hit).toEqual([]); // a broken node is not hit again
    expect(broken).toHaveLength(1);
  });

  it('a swing only hurts the nodes it reaches', () => {
    const field = new OreField([
      { id: 'a', x: 0, z: 0, chamber: 'c', resource: 'iron', size: 1, hp: 2 },
      { id: 'b', x: 9, z: 0, chamber: 'c', resource: 'iron', size: 1, hp: 2 },
    ]);
    expect(field.hit((n) => n.x === 0).hit).toEqual([0]);
    expect(field.intact(1)).toBe(true);
  });
});
