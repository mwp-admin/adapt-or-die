import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta/loader';
import { Town } from '../meta/town';
import { Chain, depthScale } from './chain';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { rollPacks } from './encounter/packs';
import { OrePouch } from './ore/OrePouch';
import { PhysicsWorld } from './physics/World';
import { Run } from './run';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';
import { generateLevel } from '../world/level';

const TUNE = CONTENT.tuning.chain;

describe('depth scale (data/tuning/chain.json)', () => {
  it('leg 1 is the plain numbers', () => {
    expect(depthScale(TUNE, 1)).toEqual({ germHp: 1, germDamage: 1, bossHp: 1, bossDamage: 1, extraPacks: 0 });
  });
  it('every extra leg adds the tuned share, in a straight line, and the extra packs stop at the cap', () => {
    const d3 = depthScale(TUNE, 3);
    expect(d3.germHp).toBeCloseTo(1 + 2 * TUNE.germHp);
    expect(d3.germDamage).toBeCloseTo(1 + 2 * TUNE.germDamage);
    expect(d3.bossHp).toBeCloseTo(1 + 2 * TUNE.bossHp);
    expect(d3.bossDamage).toBeCloseTo(1 + 2 * TUNE.bossDamage);
    expect(d3.extraPacks).toBe(Math.min(TUNE.extraPacksCap, 2 * TUNE.extraPacks));
    expect(depthScale(TUNE, 50).extraPacks).toBe(TUNE.extraPacksCap);
    // harder at every depth
    for (let d = 1; d < 8; d++) expect(depthScale(TUNE, d + 1).germHp).toBeGreaterThan(depthScale(TUNE, d).germHp);
  });
  it('is data: a changed tuning block changes the scale', () => {
    const d = depthScale({ ...TUNE, germHp: 1, germDamage: 0.5, extraPacks: 2, extraPacksCap: 3 }, 3);
    expect(d.germHp).toBe(3);
    expect(d.germDamage).toBe(2);
    expect(d.extraPacks).toBe(3);
  });
});

describe('Chain', () => {
  it('counts depth, remembers the legs visited and the bosses beaten, and starts over on reset', () => {
    const c = new Chain();
    c.reset('lungs');
    c.beat('lungs', 'colony_colossus');
    c.next('gut', 3);
    c.beat('gut', 'gut_worm');
    c.next('brain', 4);
    expect(c.depth).toBe(3);
    expect(c.visited).toEqual(['lungs', 'gut', 'brain']);
    expect(c.beaten).toEqual([{ incursion: 'lungs', boss: 'colony_colossus' }, { incursion: 'gut', boss: 'gut_worm' }]);
    expect(c.chambersBefore).toBe(7);
    c.reset(null);
    expect([c.depth, c.visited, c.beaten, c.chambersBefore]).toEqual([1, [], [], 0]);
  });
});

describe('germs of a deeper leg', () => {
  const level = generateLevel(CONTENT.rooms, CONTENT.tuning.level, 7);
  const roll = (extra: number) => rollPacks(CONTENT.tuning.packs, level, (() => { let s = 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })(), extra);
  it('extra packs add germs to every fighting chamber and leave the first pack as it was', () => {
    const base = roll(0);
    const more = roll(2);
    expect([...more.keys()]).toEqual([...base.keys()]);
    for (const [id, pack] of base) {
      const deeper = more.get(id)!;
      expect(deeper.germs.length).toBeGreaterThan(pack.germs.length);
      expect(deeper.germs.slice(0, pack.germs.length)).toEqual(pack.germs); // the first pack is the one depth 1 rolls
      expect(deeper.cost).toBeGreaterThan(pack.cost);
    }
  });
  it('a hit lands for damageMul times its damage', () => {
    const dealt = (mul: number) => {
      const world = new PhysicsWorld();
      const fx = makeCombat();
      const victim = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
      const germ = makeBody(world, new Vector3(0, 0, 1), CONTENT.characters.get('chaser')!, fx);
      germ.ch.get(HealthComponent).damageMul = mul;
      germ.input.setAim(germ.v2(0, -1));
      const step = () => {
        stepCharacter(germ.ch, DT);
        stepCharacter(victim.ch, DT);
        fx.combat.step(DT);
      };
      for (let i = 0; i < 6; i++) step(); // settle on the floor
      germ.cast('swing_1');
      for (let i = 0; i < 60; i++) {
        stepCharacter(germ.ch, DT);
        stepCharacter(victim.ch, DT);
        fx.combat.step(DT);
      }
      const h = victim.ch.get(HealthComponent);
      return h.maxHp - h.hp;
    };
    const plain = dealt(1);
    expect(plain).toBeGreaterThan(0);
    expect(dealt(1.5)).toBeCloseTo(plain * 1.5, 5);
  });
});

describe('Run.nextLeg', () => {
  it('goes on after a win: the clock, kills and chambers keep counting and the player is not reset', () => {
    const world = new PhysicsWorld();
    const p = makeBody(world, new Vector3(0, 0, 0));
    let worlds = 0;
    let legs = 0;
    const run = new Run(p.ch, () => worlds++, () => legs++);
    let heard = 0;
    run.onLeg(() => heard++);
    p.ad.grant('mitosis');
    p.ch.get(HealthComponent).hp = 40;
    for (let i = 0; i < 120; i++) run.step(DT);
    run.countKill();
    run.chambers = 3;
    run.nextLeg(); // still playing: nothing happens
    expect([legs, heard]).toEqual([0, 0]);
    run.win();
    run.nextLeg();
    expect([worlds, legs, heard]).toEqual([0, 1, 1]);
    expect(run.state).toBe('playing');
    expect(run.time).toBeCloseTo(2, 1);
    expect([run.kills, run.chambers]).toEqual([1, 3]);
    expect(p.ch.get(HealthComponent).hp).toBe(40); // no healing between legs
    expect(p.ad.rankOf('mitosis')).toBeGreaterThan(0); // the build comes along
  });
  it('a restart still starts everything over', () => {
    const p = makeBody();
    let worlds = 0;
    const run = new Run(p.ch, () => worlds++, () => {});
    run.countKill();
    run.restart();
    expect([worlds, run.kills]).toEqual([1, 0]);
  });
});

describe('the pouch across legs', () => {
  it('clearFloor leaves what is carried and drops only what lay on the floor', () => {
    const DEFS: Record<string, { drop: [number, number]; color: string }> = { iron: { drop: [2, 2], color: '#c0583a' } };
    const pouch = new OrePouch(() => CONTENT.tuning.ore, (id) => DEFS[id]);
    pouch.breakNode({ x: 0, z: 0, size: 1.3, resource: 'iron' });
    for (let i = 0; i < 60; i++) pouch.step(0.05, { x: 0, z: 0 }); // the pickups land, are pulled in and pocketed
    pouch.breakNode({ x: 9, z: 9, size: 1.3, resource: 'iron' });
    expect(pouch.carried.iron).toBeGreaterThan(0);
    const carried = pouch.carried;
    expect(pouch.drops.length).toBeGreaterThan(0);
    pouch.clearFloor();
    expect(pouch.drops).toEqual([]);
    expect(pouch.carried).toEqual(carried);
  });
});

describe('settling a chain in the town', () => {
  const town = () => new Town(loadMeta(readDataDir('data/meta')).meta!);
  const chain = { beaten: [{ incursion: 'lungs', boss: 'colony_colossus' }, { incursion: 'gut', boss: 'gut_worm' }], visited: ['lungs', 'gut', 'brain'], depth: 3 };
  it('going home banks everything carried, counts every leg as a visit and every boss as a win, and keeps the best depth', () => {
    const t = town();
    const r = t.finishRun({ incursion: 'brain', won: true, loot: { iron: 7, oxygen: 5 }, boss: 'capsid_prime', kills: 30, seconds: 400, ...chain });
    expect(r.kept).toEqual({ iron: 7, oxygen: 5 });
    expect(r.lost).toEqual({});
    expect([t.state.visits.lungs, t.state.visits.gut, t.state.visits.brain]).toEqual([1, 1, 1]);
    expect([t.state.wins.lungs, t.state.wins.gut, t.state.wins.brain]).toEqual([1, 1, undefined]);
    expect(t.state.runs).toBe(1);
    expect(t.state.best.depth).toBe(3);
    // a shallower run later does not lower it
    t.finishRun({ incursion: 'lungs', won: false, loot: {}, kills: 1, seconds: 5, depth: 1 });
    expect(t.state.best.depth).toBe(3);
  });
  it('dying keeps half of everything carried (rounded up), and the bosses already beaten still count', () => {
    const t = town();
    const r = t.finishRun({ incursion: 'brain', won: false, loot: { iron: 7, oxygen: 4 }, boss: 'capsid_prime', ...chain });
    expect(r.kept).toEqual({ iron: 4, oxygen: 2 });
    expect(r.lost).toEqual({ iron: 3, oxygen: 2 });
    expect(t.state.wins.lungs).toBe(1);
    expect(t.state.wins.brain).toBeUndefined();
    expect(t.state.visits.brain).toBe(1);
  });
  it('a single-leg run settles exactly as it did before chains', () => {
    const win = town();
    win.finishRun({ incursion: 'lungs', won: true, loot: { iron: 2 }, boss: 'colony_colossus' });
    expect([win.state.wins.lungs, win.state.visits.lungs]).toEqual([1, 1]);
    const dead = town();
    dead.finishRun({ incursion: 'lungs', won: false, loot: { iron: 2 }, boss: 'colony_colossus' });
    expect([dead.state.wins.lungs, dead.state.visits.lungs]).toEqual([undefined, 1]);
  });
});
