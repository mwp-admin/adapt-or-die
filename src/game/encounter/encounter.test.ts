import { describe, expect, it } from 'vitest';
import { generateLevel, rng } from '../../world/level';
import { CONTENT } from '../testkit';
import { ChamberFight, type FightHooks } from './ChamberFight';
import { placePack, rollPack, rollPacks } from './packs';

const TUNE = CONTENT.tuning.packs;
const lv = generateLevel(CONTENT.rooms, CONTENT.tuning.level, 7);

describe('rollPack', () => {
  it('only uses germs the game has, within budget, caps and the germ limits', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const section = (seed % 10) / 10;
      const p = rollPack(TUNE, 'c', section, false, rng(seed));
      const counts = new Map<string, number>();
      for (const g of p.germs) counts.set(g, (counts.get(g) ?? 0) + 1);
      for (const [g, n] of counts) {
        expect(CONTENT.characters.has(g)).toBe(true);
        expect(n).toBeLessThanOrEqual(TUNE.pool[g]!.cap);
        expect(TUNE.pool[g]!.from).toBeLessThanOrEqual(section);
      }
      expect(p.germs.length).toBeGreaterThanOrEqual(TUNE.minGerms);
      expect(p.germs.length).toBeLessThanOrEqual(TUNE.maxGerms);
      const budget = TUNE.budget.start + (TUNE.budget.boss - TUNE.budget.start) * section;
      // the top-up to minGerms may overspend a tiny budget, nothing else may
      if (p.germs.length > TUNE.minGerms) expect(p.cost).toBeLessThanOrEqual(budget + 1e-9);
    }
  });

  it('builds up toward the boss: later packs are bigger and tougher, and bring the heavier germs', () => {
    const avg = (section: number) => {
      let cost = 0;
      for (let seed = 1; seed <= 100; seed++) cost += rollPack(TUNE, 'c', section, false, rng(seed)).cost;
      return cost / 100;
    };
    expect(avg(0.8)).toBeGreaterThan(avg(0.2));
    expect(rollPack(TUNE, 'c', 0.9, false, rng(1)).hpMul).toBeGreaterThan(rollPack(TUNE, 'c', 0.1, false, rng(1)).hpMul);
    expect(rollPack(TUNE, 'c', 0, false, rng(1)).hpMul).toBe(1);
    // the first chambers are chasers and spitters only
    for (let seed = 1; seed <= 100; seed++) for (const g of rollPack(TUNE, 'c', 0.1, false, rng(seed)).germs) expect(['chaser', 'spitter']).toContain(g);
    const late = new Set<string>();
    for (let seed = 1; seed <= 100; seed++) for (const g of rollPack(TUNE, 'c', 0.9, false, rng(seed)).germs) late.add(g);
    expect([...late].sort()).toEqual(Object.keys(TUNE.pool).sort()); // all six, in the end
  });

  it('a side chamber is lighter than a path chamber at the same place', () => {
    let path = 0;
    let side = 0;
    for (let seed = 1; seed <= 100; seed++) {
      path += rollPack(TUNE, 'c', 0.6, false, rng(seed)).cost;
      side += rollPack(TUNE, 'c', 0.6, true, rng(seed)).cost;
    }
    expect(side).toBeLessThan(path);
  });

  it('is the same pack for the same seed', () => {
    expect(rollPack(TUNE, 'c', 0.5, false, rng(9))).toEqual(rollPack(TUNE, 'c', 0.5, false, rng(9)));
  });
});

describe('rollPacks', () => {
  it('gives every fighting chamber a pack, and the start and boss chambers none', () => {
    const packs = rollPacks(TUNE, lv, rng(1));
    for (const c of lv.chambers) expect(packs.has(c.id)).toBe(c.kind === 'combat' || c.kind === 'branch');
  });
});

describe('placePack', () => {
  const slots = [{ x: 0, z: 0, chamber: 'c' }, { x: 10, z: 0, chamber: 'c' }, { x: 20, z: 0, chamber: 'c' }, { x: 3, z: 0, chamber: 'c' }];
  const always = () => true;

  it('puts each germ on its own slot, far ones first', () => {
    const placed = placePack(['a', 'b', 'c'], slots, { x: 0, z: 0 }, 7, always, rng(1));
    expect(new Set(placed.map((p) => `${p.x},${p.z}`)).size).toBe(3);
    expect(placed.every((p) => p.x >= 10 || p.x === 3)).toBe(true);
    expect(placed.some((p) => p.x === 0)).toBe(false); // the slot on top of the player is the last choice
  });

  it('more germs than slots: the extras stand beside a slot, on free floor', () => {
    const placed = placePack(['a', 'b', 'c', 'd', 'e', 'f'], slots, { x: 0, z: 0 }, 7, (x, z) => z >= 0, rng(2));
    expect(placed).toHaveLength(6);
    for (const p of placed) expect(p.z).toBeGreaterThanOrEqual(0);
    expect(new Set(placed.map((p) => `${p.x.toFixed(2)},${p.z.toFixed(2)}`)).size).toBe(6);
  });
});

describe('ChamberFight', () => {
  function setup() {
    const log: string[] = [];
    let alive = 0;
    let active = true;
    const hooks: FightHooks = {
      spawn: (id, _x, _z, hp) => (alive++, log.push(`spawn ${id} x${hp}`)),
      alive: () => alive,
      active: () => active,
      started: (c, n) => log.push(`start ${c} ${n}`),
      cleared: (c) => log.push(`cleared ${c}`),
    };
    const f = new ChamberFight(() => 0.8, hooks);
    return { f, log, kill: () => void alive--, pause: (on: boolean) => (active = !on) };
  }
  const germs = [{ id: 'chaser', x: 1, z: 1 }, { id: 'brute', x: 2, z: 2 }];

  it('rings first, germs when the ring runs out, cleared once none are alive', () => {
    const { f, log, kill } = setup();
    f.start('c1', germs, 1.2);
    expect(f.fighting).toBe(true);
    expect(f.pending).toHaveLength(2);
    f.update(0.5);
    expect(log).toEqual(['start c1 2']);
    f.update(0.4);
    expect(log).toEqual(['start c1 2', 'spawn brute x1.2', 'spawn chaser x1.2']);
    expect(f.pending).toHaveLength(0);
    f.update(1);
    expect(f.fighting).toBe(true); // two still alive
    kill();
    f.update(0.1);
    kill();
    f.update(0.1);
    expect(log.at(-1)).toBe('cleared c1');
    expect(f.fighting).toBe(false);
    f.update(1);
    expect(log.filter((l) => l.startsWith('cleared'))).toHaveLength(1);
  });

  it('is not cleared while rings are still waiting, even with nothing alive', () => {
    const { f, log } = setup();
    f.start('c1', germs, 1);
    f.update(0.1);
    expect(log.some((l) => l.startsWith('cleared'))).toBe(false);
  });

  it('waits while the run is paused or over, and reset drops the fight', () => {
    const { f, log, pause } = setup();
    f.start('c1', germs, 1);
    pause(true);
    f.update(5);
    expect(log).toEqual(['start c1 2']);
    f.reset();
    expect(f.fighting).toBe(false);
    expect(f.pending).toHaveLength(0);
    pause(false);
    f.update(5);
    expect(log).toEqual(['start c1 2']);
  });
});
