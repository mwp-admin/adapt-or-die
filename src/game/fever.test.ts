import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta/loader';
import { SaveStore, readSave, type KeyValueStorage } from '../meta/save';
import { Town } from '../meta/town';
import { feverOptions } from '../ui/buildingModel';
import './ai/boss'; // registers the boss brain
import { attachBrain } from './ai/brains';
import { depthScale } from './chain';
import { stepCharacter } from './combat/HitstopComponent';
import { bossExtras, feverScale, feverText, FEVER_OFF, maxFever, oreYield, rollElite } from './fever';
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
  it('Fever 0 is the plain game: every multiplier 1, no elites, no boss extras', () => {
    expect(feverScale(TUNE, 0)).toEqual(FEVER_OFF);
    expect(FEVER_OFF).toEqual({ level: 0, germHp: 1, ore: 1, elite: null, boss: {} });
    expect(feverScale(TUNE, -3)).toEqual(FEVER_OFF);
    expect(feverScale(TUNE, NaN)).toEqual(FEVER_OFF);
  });

  it('Fever 1: germs +25% HP, ore +50%, nothing else', () => {
    const f = feverScale(TUNE, 1);
    expect(f).toMatchObject({ level: 1, germHp: 1.25, ore: 1.5, elite: null, boss: {} });
  });

  it('Fever 2 adds elite germs and ore +100%; Fever 3 adds a Colossus attack in phase 1 and ore +150%', () => {
    const f2 = feverScale(TUNE, 2);
    expect(f2).toMatchObject({ level: 2, germHp: 1.25, ore: 2 });
    expect(f2.elite).not.toBeNull();
    expect(f2.boss).toEqual({});
    const f3 = feverScale(TUNE, 3);
    expect(f3).toMatchObject({ level: 3, germHp: 1.25, ore: 2.5, elite: f2.elite });
    expect(bossExtras(f3, 'colony_colossus', 'smash').map((p) => p.slot)).toEqual(['special']);
    expect(bossExtras(f3, 'colony_colossus', 'shatter')).toEqual([]);
    expect(bossExtras(f2, 'colony_colossus', 'smash')).toEqual([]);
  });

  it('a Fever above the data clamps to the top one; each level is harder than the last', () => {
    expect(maxFever(TUNE)).toBe(3);
    expect(feverScale(TUNE, 9)).toEqual(feverScale(TUNE, 3));
    for (let n = 1; n < maxFever(TUNE); n++) expect(feverScale(TUNE, n + 1).ore).toBeGreaterThan(feverScale(TUNE, n).ore);
  });

  it('an elite is rolled by chance, is bigger, tougher and hits harder, and never at Fever 0 or 1', () => {
    const f = feverScale(TUNE, 2);
    const e = f.elite!;
    expect(rollElite(f, 0)).toBe(e);
    expect(rollElite(f, e.chance - 0.001)).toBe(e);
    expect(rollElite(f, e.chance)).toBeNull();
    expect(rollElite(f, 0.99)).toBeNull();
    expect(e.size).toBeGreaterThan(1);
    expect(e.hp).toBeGreaterThan(1);
    expect(e.damage).toBeGreaterThan(1);
    expect(rollElite(FEVER_OFF, 0)).toBeNull();
    expect(rollElite(feverScale(TUNE, 1), 0)).toBeNull();
  });

  it('stacks with the chain leg scaling: the two multiply', () => {
    const leg3 = depthScale(CONTENT.tuning.chain, 3);
    const f = feverScale(TUNE, 1);
    expect(leg3.germHp * f.germHp).toBeCloseTo((1 + 2 * CONTENT.tuning.chain.germHp) * 1.25);
    expect(leg3.germHp * FEVER_OFF.germHp).toBe(leg3.germHp);
  });

  it('the HUD tag and the run-start banner read "Fever 2"', () => {
    expect(feverText(TUNE.tag, 2)).toBe('Fever 2');
    expect(feverText(TUNE.banner, 3)).toBe('FEVER 3');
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
    expect(heart.levels.map((l) => l.requires)).toEqual([undefined, 'tree:1', 'tree:2', 'tree:3']);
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

  it('the Fever is 0 (off) by default and can be set from 0 up to the Heart level, no higher', () => {
    const ruin = townWithHeart(0);
    expect(ruin.fever).toBe(0);
    expect(ruin.maxFever()).toBe(0);
    expect(ruin.setFever(2)).toBe(0);
    const t = townWithHeart(2);
    expect(t.fever).toBe(0);
    expect(t.setFever(1)).toBe(1);
    expect(t.setFever(2)).toBe(2);
    expect(t.setFever(3)).toBe(2);
    expect(t.setFever(-1)).toBe(0);
    expect(t.fever).toBe(0);
  });

  it('the panel offers Off and 1..3, the ones above the Heart level locked; none on other buildings or a ruin', () => {
    const t = townWithHeart(2);
    t.setFever(1);
    expect(feverOptions(t, 'heart', TUNE).map((o) => [o.level, o.state])).toEqual([[0, 'available'], [1, 'selected'], [2, 'available'], [3, 'locked']]);
    expect(feverOptions(t, 'heart', TUNE)[3]!.need).toBe('Heart L3');
    expect(feverOptions(t, 'heart', TUNE)[0]!.label).toBe(TUNE.panelOff);
    expect(feverOptions(t, 'armory', TUNE)).toEqual([]);
    expect(feverOptions(townWithHeart(0), 'heart', TUNE)).toEqual([]);
  });

  it('the Fever is saved and comes back after a reload', () => {
    const m = meta();
    const s = mem();
    const a = new SaveStore(s).load(m);
    a.town.state.buildings.heart = 3;
    expect(a.town.setFever(2)).toBe(2);
    const b = new SaveStore(s).load(m);
    expect(b.status).toBe('loaded');
    expect(b.town.state.fever).toBe(2);
    expect(b.town.fever).toBe(2);
  });

  it('an old save without a Fever loads at 0; a saved Fever above the Heart level is cut back to it', () => {
    const m = meta();
    const { fever: _f, ...old } = Town.freshState(m);
    expect(readSave(m, JSON.stringify(old))!.fever).toBe(0);
    const high = { ...Town.freshState(m), fever: 3 };
    high.buildings.heart = 1;
    expect(readSave(m, JSON.stringify(high))!.fever).toBe(1);
  });
});

describe('the Colossus with Fever 3', () => {
  afterEach(() => vi.restoreAllMocks());
  /** Phase 1 only: how many times each attack was used in `seconds`, the target 8 m away (in reach of its primary, and of the extra special). */
  const attacks = (fever: number, seconds: number) => {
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

  it('Fever 0 and 2 keep phase 1 as it is: no spray at this range', () => {
    expect(attacks(0, 60)).not.toContain('colossus_spray');
    expect(attacks(2, 60)).not.toContain('colossus_spray');
  });

  it('Fever 3 adds the spray to phase 1', () => {
    expect(attacks(3, 60)).toContain('colossus_spray');
  });
});
