import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta/loader';
import { SaveStore, readSave, type KeyValueStorage } from '../meta/save';
import { Town } from '../meta/town';
import { feverRows } from '../ui/buildingModel';
import './ai/boss'; // registers the boss brain
import { attachBrain } from './ai/brains';
import { depthScale } from './chain';
import { stepCharacter } from './combat/HitstopComponent';
import { bossExtras, feverParam, feverScale, feverText, FEVER_OFF, oreYield, rollElite } from './fever';
import { OrePouch } from './ore/OrePouch';
import { PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

const TUNE = CONTENT.tuning.fever;
const meta = () => {
  const { meta: m, errors } = loadMeta(readDataDir('data/meta'));
  expect(errors).toEqual([]);
  return m!;
};
const mem = (): KeyValueStorage => {
  const data = new Map<string, string>();
  return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
};
/** A town whose Heart is at `level` (the World Tree and the stash are not the point here). */
const townWithHeart = (level: number) => {
  const t = new Town(meta());
  t.state.buildings.heart = level;
  return t;
};

describe('fever scale (data/tuning/fever.json)', () => {
  it('no switch on is the plain game: every multiplier 1, no elites, no boss extras', () => {
    expect(feverScale(TUNE, [])).toEqual(FEVER_OFF);
    expect(FEVER_OFF).toEqual({ on: [], names: [], germHp: 1, ore: 1, elite: null, boss: {} });
    expect(feverScale(TUNE, ['nonsense'])).toEqual(FEVER_OFF);
  });

  it('Tough germs alone: germs +25% HP, ore +50%, nothing else', () => {
    expect(feverScale(TUNE, ['hp'])).toMatchObject({ on: ['hp'], names: ['Tough germs'], germHp: 1.25, ore: 1.5, elite: null, boss: {} });
  });

  it('Elites alone: elite germs and ore +50%, germ HP unchanged, no boss extra', () => {
    const f = feverScale(TUNE, ['elite']);
    expect(f).toMatchObject({ on: ['elite'], germHp: 1, ore: 1.5, boss: {} });
    expect(f.elite).not.toBeNull();
  });

  it('Boss rage alone: a Colossus attack in phase 1 and ore +50%, germs and elites unchanged', () => {
    const f = feverScale(TUNE, ['rage']);
    expect(f).toMatchObject({ on: ['rage'], germHp: 1, ore: 1.5, elite: null });
    expect(bossExtras(f, 'colony_colossus', 'smash').map((p) => p.slot)).toEqual(['special']);
    expect(bossExtras(f, 'colony_colossus', 'shatter')).toEqual([]);
    expect(bossExtras(f, 'other_boss', 'smash')).toEqual([]);
    expect(bossExtras(feverScale(TUNE, ['hp', 'elite']), 'colony_colossus', 'smash')).toEqual([]);
  });

  it('all three stack: HP x1.25, elites, the boss attack and ore x2.5 (the old Fever 3), whatever order the ids come in', () => {
    const all = feverScale(TUNE, ['hp', 'elite', 'rage']);
    expect(all).toMatchObject({ on: ['hp', 'elite', 'rage'], names: ['Tough germs', 'Elites', 'Boss rage'], germHp: 1.25, ore: 2.5 });
    expect(all.elite).toBe(feverScale(TUNE, ['elite']).elite);
    expect(bossExtras(all, 'colony_colossus', 'smash')).toHaveLength(1);
    expect(feverScale(TUNE, ['rage', 'hp', 'elite'])).toEqual(all);
  });

  it('the ore bonuses sum: each switch adds +50% on its own, any mix adds up', () => {
    const ore = (ids: string[]) => feverScale(TUNE, ids).ore;
    expect(ore(['hp'])).toBe(1.5);
    expect(ore(['hp', 'rage'])).toBe(2);
    expect(ore(['elite', 'rage'])).toBe(2);
    expect(ore(['hp', 'elite', 'rage'])).toBe(2.5);
    expect(TUNE.switches.map((s) => s.ore)).toEqual([0.5, 0.5, 0.5]);
  });

  it('every switch is unlocked by its own Heart level: 1, 2, 3', () => {
    expect(TUNE.switches.map((s) => [s.id, s.heartLevel])).toEqual([['hp', 1], ['elite', 2], ['rage', 3]]);
  });

  it('an elite is rolled by chance, is bigger, tougher and hits harder, and never without the Elites switch', () => {
    const f = feverScale(TUNE, ['elite']);
    const e = f.elite!;
    expect(rollElite(f, 0)).toBe(e);
    expect(rollElite(f, e.chance - 0.001)).toBe(e);
    expect(rollElite(f, e.chance)).toBeNull();
    expect(rollElite(f, 0.99)).toBeNull();
    expect(e.size).toBeGreaterThan(1);
    expect(e.hp).toBeGreaterThan(1);
    expect(e.damage).toBeGreaterThan(1);
    expect(rollElite(FEVER_OFF, 0)).toBeNull();
    expect(rollElite(feverScale(TUNE, ['hp', 'rage']), 0)).toBeNull();
  });

  it('stacks with the chain leg scaling: the two multiply', () => {
    const leg3 = depthScale(CONTENT.tuning.chain, 3);
    const f = feverScale(TUNE, ['hp']);
    expect(leg3.germHp * f.germHp).toBeCloseTo((1 + 2 * CONTENT.tuning.chain.germHp) * 1.25);
    expect(leg3.germHp * FEVER_OFF.germHp).toBe(leg3.germHp);
  });

  it('the HUD tag lists the active switches, not a level', () => {
    expect(feverText(TUNE.tag, feverScale(TUNE, ['hp', 'rage']).names, TUNE.sep)).toBe('Tough germs + Boss rage');
    expect(feverText(TUNE.tag, ['Elites'], TUNE.sep)).toBe('Elites');
    expect(feverText(TUNE.tag, ['hp', 'elite', 'rage'].map((i) => feverScale(TUNE, [i]).names[0]!), TUNE.sep)).not.toMatch(/\d/);
  });

  it('?fever= takes switch ids, or a number N for the first N on; unknown words are dropped', () => {
    expect(feverParam(TUNE, null)).toEqual([]);
    expect(feverParam(TUNE, '')).toEqual([]);
    expect(feverParam(TUNE, 'hp,rage')).toEqual(['hp', 'rage']);
    expect(feverParam(TUNE, ' elite , bogus')).toEqual(['elite']);
    expect(feverParam(TUNE, '0')).toEqual([]);
    expect(feverParam(TUNE, '2')).toEqual(['hp', 'elite']);
    expect(feverParam(TUNE, '3')).toEqual(['hp', 'elite', 'rage']);
    expect(feverParam(TUNE, '9')).toEqual(['hp', 'elite', 'rage']);
  });
});

describe('ore yield', () => {
  it('rounds the total, not each pickup: x1.5 over 1, 2, 3 pickups gives 2, 3, 5', () => {
    expect([1, 2, 3, 4].map((n) => oreYield(n, 1.5))).toEqual([2, 3, 5, 6]);
    expect([1, 2, 3].map((n) => oreYield(n, 1))).toEqual([1, 2, 3]);
    expect(oreYield(4, 2.5)).toBe(10);
  });

  const DEFS: Record<string, { drop: [number, number]; color: string }> = { iron: { drop: [4, 4], color: '#c0583a' } };
  const collect = (mul: number) => {
    const p = new OrePouch(() => CONTENT.tuning.ore, (id) => DEFS[id], () => 0);
    p.yieldMul = mul;
    p.breakNode({ x: 10, z: 5, size: 1.3, resource: 'iron' });
    const you = { x: 10, z: 5 };
    const got: number[] = [];
    got.push(...p.step(CONTENT.tuning.ore.pickup.launch.time + 0.01, you).map((g) => g.amount));
    for (let i = 0; i < 200 && p.drops.length; i++) got.push(...p.step(1 / 60, you).map((g) => g.amount));
    return { p, got };
  };

  it('the pouch holds the yield at pickup, and each pickup reports what it added', () => {
    for (const [mul, held] of [[1, 4], [1.5, 6], [2, 8], [2.5, 10]] as const) {
      const { p, got } = collect(mul);
      expect(p.carried, `x${mul}`).toEqual({ iron: held });
      expect(got.reduce((a, b) => a + b, 0)).toBe(held);
      expect(got.length).toBe(4);
    }
  });

  it('a new run drops the count behind the yield; the next leg keeps it', () => {
    const { p } = collect(1.5);
    p.clearFloor();
    expect(p.carried).toEqual({ iron: 6 });
    p.reset();
    expect(p.carried).toEqual({});
    p.breakNode({ x: 10, z: 5, size: 1.3, resource: 'iron' });
    for (let i = 0; i < 300 && p.drops.length; i++) p.step(1 / 60, { x: 10, z: 5 });
    expect(p.carried).toEqual({ iron: 6 });
  });
});

describe('the Heart', () => {
  it('replaces the Medicine Lab: a Heart building, no Medicine Lab id, name or file left', () => {
    const m = meta();
    expect(m.buildings.has('heart')).toBe(true);
    expect(m.buildings.get('heart')!.name).toBe('Heart');
    expect(m.buildings.has('medicine_lab')).toBe(false);
    expect(JSON.stringify([...m.buildings.values()])).not.toMatch(/medicine/i);
  });

  it('is a ruin at L0 and each level needs the same World Tree level', () => {
    const t = new Town(meta());
    t.debugSetAllResources(999);
    const heart = t.meta.buildings.get('heart')!;
    expect(heart.levels.map((l) => l.requires)).toEqual([undefined, 'tree:1', 'tree:2', 'tree:2']); // the World Tree stops at L2, so Heart L3 waits for L2
    expect(t.buildingLevel('heart')).toBe(0);
    expect(t.upgradeBuilding('heart')).toMatchObject({ ok: false, reason: 'locked' });
    expect(t.buildingRequirement('heart')?.text).toBe('World Tree L1');
    t.debugSetBuilding('tree', 1);
    expect(t.upgradeBuilding('heart')).toEqual({ ok: true });
    expect(t.upgradeBuilding('heart')).toMatchObject({ ok: false, reason: 'locked' }); // L2 waits for World Tree L2
    expect(t.buildingRequirement('heart')?.text).toBe('World Tree L2');
    t.debugSetBuilding('tree', 2);
    expect(t.upgradeBuilding('heart')).toEqual({ ok: true });
    expect(t.buildingLevel('heart')).toBe(2);
  });

  it('every switch is off by default and can be flipped on once the Heart has unlocked it, not before', () => {
    const ruin = townWithHeart(0);
    expect(ruin.feverOn(TUNE)).toEqual([]);
    expect(ruin.setFever(TUNE, 'hp', true)).toBe(false);
    expect(ruin.feverOn(TUNE)).toEqual([]);
    const t = townWithHeart(2);
    expect(t.feverOn(TUNE)).toEqual([]);
    expect(t.setFever(TUNE, 'hp', true)).toBe(true);
    expect(t.setFever(TUNE, 'elite', true)).toBe(true);
    expect(t.setFever(TUNE, 'rage', true)).toBe(false); // needs Heart L3
    expect(t.feverOn(TUNE)).toEqual(['hp', 'elite']);
    expect(t.setFever(TUNE, 'hp', false)).toBe(false);
    expect(t.feverOn(TUNE)).toEqual(['elite']); // the switches are independent: elite stays on without hp
    expect(t.setFever(TUNE, 'bogus', true)).toBe(false);
    expect(t.feverOn(TUNE)).toEqual(['elite']);
  });

  it('a Heart at L3 can have all three on at once', () => {
    const t = townWithHeart(3);
    for (const s of TUNE.switches) t.setFever(TUNE, s.id, true);
    expect(t.feverOn(TUNE)).toEqual(['hp', 'elite', 'rage']);
  });

  it('the panel has one row per switch: on / off, those the Heart has not unlocked locked with "Heart Ln"; none on other buildings or a ruin', () => {
    const t = townWithHeart(2);
    t.setFever(TUNE, 'elite', true);
    expect(feverRows(t, 'heart', TUNE).map((r) => [r.id, r.state])).toEqual([['hp', 'off'], ['elite', 'on'], ['rage', 'locked']]);
    expect(feverRows(t, 'heart', TUNE)[2]!.need).toBe('Heart L3');
    expect(feverRows(t, 'heart', TUNE)[0]).toMatchObject({ name: 'Tough germs', text: expect.stringContaining('+25%') });
    expect(feverRows(t, 'armory', TUNE)).toEqual([]);
    expect(feverRows(townWithHeart(0), 'heart', TUNE)).toEqual([]);
  });

  it('the switches are saved and come back after a reload', () => {
    const m = meta();
    const s = mem();
    const a = new SaveStore(s).load(m);
    a.town.state.buildings.heart = 3;
    a.town.setFever(TUNE, 'hp', true);
    a.town.setFever(TUNE, 'rage', true);
    const b = new SaveStore(s).load(m);
    expect(b.status).toBe('loaded');
    expect(b.town.state.fever).toEqual({ hp: true, rage: true });
    expect(b.town.feverOn(TUNE)).toEqual(['hp', 'rage']);
  });

  it('an old save with one Fever level N loads with the first N switches on; an older one without a Fever loads all off', () => {
    const m = meta();
    const old = (fever?: number) => {
      const { fever: _f, ...rest } = Town.freshState(m);
      const data = { ...rest, ...(fever === undefined ? {} : { fever }) };
      data.buildings.heart = 3;
      return readSave(m, JSON.stringify(data))!.fever;
    };
    expect(old()).toEqual({});
    expect(old(0)).toEqual({ });
    expect(old(1)).toEqual({ hp: true });
    expect(old(2)).toEqual({ hp: true, elite: true });
    expect(old(3)).toEqual({ hp: true, elite: true, rage: true });
  });

  it('a saved switch above the Heart level does not apply', () => {
    const m = meta();
    const high = { ...Town.freshState(m), fever: { hp: true, rage: true } };
    high.buildings.heart = 1;
    const saved = readSave(m, JSON.stringify(high))!;
    expect(new Town(m, saved).feverOn(TUNE)).toEqual(['hp']);
  });
});

describe('the Colossus with Boss rage', () => {
  afterEach(() => vi.restoreAllMocks());
  /** Phase 1 only: how many times each attack was used in `seconds`, the target 8 m away (in reach of its primary, and of the extra special). */
  const attacks = (fever: string[], seconds: number) => {
    let a = 7;
    vi.spyOn(Math, 'random').mockImplementation(() => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    });
    const scale = feverScale(TUNE, fever);
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const player = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const def = CONTENT.characters.get('colony_colossus')!;
    const boss = makeBody(world, new Vector3(8, 0, 0), def, fx);
    attachBrain(boss.input, boss.ch, def, fx.combat, { content: () => CONTENT, extraPatterns: (b, p) => bossExtras(scale, b, p) });
    const seen: string[] = [];
    boss.ch.events.on('actionStart', (e) => seen.push(e.id));
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [player, boss]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
    return seen;
  };

  it('with no switch, or only Tough germs and Elites, phase 1 is as it is: no spray at this range', () => {
    expect(attacks([], 60)).not.toContain('colossus_spray');
    expect(attacks(['hp', 'elite'], 60)).not.toContain('colossus_spray');
  });

  it('Boss rage alone adds the spray to phase 1', () => {
    expect(attacks(['rage'], 60)).toContain('colossus_spray');
  });
});
