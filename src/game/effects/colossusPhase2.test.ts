import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import type { Ring, Zone } from '../combat/Transients';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';

const ARENA = { x0: -19, x1: 19, z0: -13, z1: 13 };
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const effects = (skill: string) => CONTENT.skills.get(skill)!.states.flatMap((s) => s.effects ?? []);
const SMASH_RAIN = effects('colossus_smash').find((e) => e.type === 'rockfall')!;
const LAVA = (SMASH_RAIN.onGround as EffectDef[]).find((e) => e.type === 'zone')!;
const WAVE = effects('colossus_smash').find((e) => e.type === 'ring')!;
const ROCK = (SMASH_RAIN.onGround as EffectDef[]).find((e) => e.type === 'shockwave')!;

/** The colossus at the origin facing +Z, the player where asked, optionally a germ. Sums everything the slam spawned. */
function fight(player: [number, number], opts: { phase2?: boolean; germ?: [number, number] } = {}) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  fx.combat.random = seeded(5);
  fx.combat.arena = () => ARENA;
  const boss = makeBody(world, new Vector3(0, 0, 0), CONTENT.characters.get('colony_colossus')!, fx);
  if (opts.phase2) boss.ch.tags.add('phase_shatter');
  const you = makeBody(world, new Vector3(player[0], 0, player[1]), undefined, fx);
  const germ = opts.germ && makeBody(world, new Vector3(opts.germ[0], 0, opts.germ[1]), CONTENT.characters.get('chaser')!, fx);
  const bodies = [boss, you, ...(germ ? [germ] : [])];
  const tr = fx.combat.transients;
  const rings = new Set<Ring>();
  const zones = new Set<Zone>();
  const rocks = new Set<unknown>();
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      each?.();
      for (const b of bodies) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
      for (const r of tr.rings) rings.add(r);
      for (const z of tr.zones) zones.add(z);
      for (const l of tr.lobs) rocks.add(l);
    }
  };
  const fire = (who: TestBody, def: EffectDef) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: {}, baseTags: ['test'], depth: 0 };
    spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  };
  const hp = (b: TestBody) => b.ch.get(HealthComponent).hp;
  return { boss, you, germ, fx, tr, rings, zones, rocks, run, fire, hp };
}

describe('colossus phase 2: lava pools', () => {
  it('phase 1 rocks leave no pools and no wave; phase 2 rocks leave pools and a wave', () => {
    const one = fight([30, 30]);
    one.boss.cast('colossus_smash');
    one.run(5);
    expect(one.rocks.size).toBeGreaterThanOrEqual(7);
    expect(one.zones.size).toBe(0);
    expect(one.rings.size).toBe(0);

    const two = fight([30, 30], { phase2: true });
    two.boss.cast('colossus_smash');
    two.run(5);
    expect(two.zones.size).toBeGreaterThanOrEqual(10);
    expect(two.rings.size).toBe(1);
  });

  it('a pool is a bit smaller than the rock circle, lasts ~5-6 s, and fades away', () => {
    const f = fight([30, 30], { phase2: true });
    f.fire(f.boss, LAVA);
    const [z] = f.tr.zones;
    expect(z!.radius).toBeLessThanOrEqual(ROCK.radius as number);
    expect(z!.life).toBeGreaterThanOrEqual(5);
    expect(z!.life).toBeLessThanOrEqual(6);
    f.run(z!.life - 0.2);
    expect(f.tr.zones).toHaveLength(1);
    f.run(0.4);
    expect(f.tr.zones).toHaveLength(0);
  });

  it('hurts the player in ticks (4 per 0.5 s) only while standing inside, never germs', () => {
    const inside = fight([1, 0], { phase2: true, germ: [-1, 0] });
    inside.fire(inside.boss, LAVA);
    const [full, germFull] = [inside.hp(inside.you), inside.hp(inside.germ!)];
    inside.run(2.2);
    const lost = full - inside.hp(inside.you);
    expect(lost).toBeGreaterThanOrEqual(12);
    expect(lost % 4).toBe(0);
    expect(inside.hp(inside.germ!)).toBe(germFull);

    const outside = fight([5, 0], { phase2: true });
    outside.fire(outside.boss, LAVA);
    const before = outside.hp(outside.you);
    outside.run(2.2);
    expect(outside.hp(outside.you)).toBe(before);
  });

  it('never floods the arena: the oldest pool goes when the cap is reached', () => {
    const f = fight([30, 30], { phase2: true });
    for (let i = 0; i < 40; i++) f.fire(f.boss, LAVA);
    expect(f.tr.zones.length).toBe(LAVA.cap);
  });
});

describe('colossus phase 2: the dash-through wave', () => {
  it('is a tall wall (the hit area it travels with) that hits a standing player once', () => {
    const f = fight([0, 8], { phase2: true });
    f.fire(f.boss, WAVE);
    expect(f.tr.rings[0]!.height).toBeGreaterThan(1);
    const full = f.hp(f.you);
    f.run(3);
    expect(f.hp(f.you)).toBe(full - (WAVE.damage as number));
    f.run(2);
    expect(f.hp(f.you)).toBe(full - (WAVE.damage as number)); // once per wave
  });

  it('a player who dashes through it as the front passes takes nothing', () => {
    const f = fight([0, 8], { phase2: true });
    f.fire(f.boss, WAVE);
    const full = f.hp(f.you);
    f.run(0.75);
    f.you.input.setMove(f.you.v2(1, 0));
    f.you.cast('dash');
    f.run(0.2);
    f.you.input.setMove(f.you.v2(0, 0));
    f.run(3);
    expect(f.hp(f.you)).toBe(full);
  });

  it('cannot be outwalked: it is faster than the player', () => {
    expect(WAVE.speed as number).toBeGreaterThan(CONTENT.characters.get('player')!.stats!.moveSpeed!);
  });
});

describe('colossus ram: phase 2 ends in a slam', () => {
  it('phase 2: exactly one slam (rocks, pools, one wave) where the charge stops, hit or miss', () => {
    for (const player of [[0, 4], [30, 30]] as [number, number][]) {
      const f = fight(player, { phase2: true });
      f.boss.cast('colossus_ram');
      f.run(8);
      expect(f.rings.size, `player ${player}`).toBe(1);
      expect(f.rocks.size).toBeGreaterThanOrEqual(7);
      expect(f.zones.size).toBeGreaterThanOrEqual(5);
      const [wave] = [...f.rings];
      expect(wave!.z).toBeGreaterThan(0); // from where the boss stopped, not where it started
    }
  });

  it('phase 1: the ram stops with no slam', () => {
    for (const player of [[0, 4], [30, 30]] as [number, number][]) {
      const f = fight(player);
      f.boss.cast('colossus_ram');
      f.run(8);
      expect(f.rings.size).toBe(0);
      expect(f.rocks.size).toBe(0);
      expect(f.zones.size).toBe(0);
    }
  });
});
