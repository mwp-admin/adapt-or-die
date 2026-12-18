import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { lobRadius, waiting } from '../render/Hazards';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';
import { planRocks, type RockPlan } from './rockfall';

/** a repeatable stream of 0..1 numbers */
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
const ARENA = { x0: -19, x1: 19, z0: -13, z1: 13 };

/** The colossus's slam as the data has it. */
const SMASH = CONTENT.skills.get('colossus_smash')!.states.flatMap((s) => s.effects ?? []).find((e) => e.type === 'rockfall')!;
const WAVE = (SMASH.onGround as EffectDef[]).find((e) => e.type === 'shockwave')!;

/** The colossus at the origin, the player where asked. */
function fight(player: [number, number], seed = 3) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  fx.combat.random = seeded(seed);
  fx.combat.arena = () => ARENA;
  const boss = makeBody(world, new Vector3(0, 0, 0), CONTENT.characters.get('colony_colossus')!, fx);
  const you = makeBody(world, new Vector3(player[0], 0, player[1]), undefined, fx);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [boss, you]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const fire = (who: TestBody, def: EffectDef) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: {}, baseTags: ['test'], depth: 0 };
    spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  };
  return { boss, you, fx, run, fire, lobs: fx.combat.transients.lobs, hp: () => you.ch.get(HealthComponent).hp, radius: you.rb.radius };
}

describe('planRocks', () => {
  const plan = (over: Partial<RockPlan> = {}): RockPlan => ({
    arena: ARENA, count: 12, near: 4, targets: [{ x: 3, z: 2 }], radius: 2, lane: 2.4, nearMin: 1.5, nearMax: 6, stagger: 1.4, rng: seeded(11), ...over,
  });

  it('keeps every rock on the floor, with a lane between circles to run through', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const spots = planRocks(plan({ rng: seeded(seed) }));
      expect(spots.length).toBeGreaterThanOrEqual(10);
      for (const s of spots) {
        expect(s.x).toBeGreaterThanOrEqual(ARENA.x0);
        expect(s.x).toBeLessThanOrEqual(ARENA.x1);
        expect(s.z).toBeGreaterThanOrEqual(ARENA.z0);
        expect(s.z).toBeLessThanOrEqual(ARENA.z1);
        expect(s.delay).toBeGreaterThanOrEqual(0);
        expect(s.delay).toBeLessThanOrEqual(1.4);
      }
      for (const [i, a] of spots.entries()) for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(2 * 2 + 2.4 - 1e-9);
    }
  });

  it('puts the near rocks round the target and starts them first', () => {
    const spots = planRocks(plan({ count: 0 }));
    expect(spots.length).toBeGreaterThanOrEqual(3);
    for (const s of spots) {
      const d = Math.hypot(s.x - 3, s.z - 2);
      expect(d).toBeGreaterThanOrEqual(1.5 - 1e-9);
      expect(d).toBeLessThanOrEqual(6 + 1e-9);
      expect(s.delay).toBeLessThanOrEqual(1.4 / 3 + 1e-9);
    }
  });

  it('drops the rocks that do not fit rather than piling them up', () => {
    const tight = planRocks(plan({ arena: { x0: 0, x1: 8, z0: 0, z1: 8 }, count: 30, near: 0 }));
    expect(tight.length).toBeLessThan(30);
    for (const [i, a] of tight.entries()) for (const b of tight.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(6.4 - 1e-9);
  });
});

describe('colossus slam rockfall', () => {
  it('rains rocks over the arena, more in the second phase', () => {
    const one = fight([6, 0]);
    one.fire(one.boss, SMASH);
    const phase1 = one.lobs.length;
    expect(phase1).toBeGreaterThanOrEqual(7);
    for (const l of one.lobs) {
      expect(l.to.y).toBe(0);
      expect(l.from.y).toBeGreaterThan(8); // it comes from the sky
      expect(l.from.x).toBe(l.to.x);
      expect(l.to.x).toBeGreaterThanOrEqual(ARENA.x0);
      expect(l.to.x).toBeLessThanOrEqual(ARENA.x1);
    }
    const two = fight([6, 0]);
    two.boss.ch.tags.add('phase_shatter');
    two.fire(two.boss, SMASH);
    expect(two.lobs.length).toBeGreaterThan(phase1 + 3);
  });

  it('some rocks land near the player, and none of them ring the player in', () => {
    const f = fight([6, 0]);
    f.fire(f.boss, SMASH);
    const near = f.lobs.filter((l) => Math.hypot(l.to.x - 6, l.to.z) <= 6 + 1e-9);
    expect(near.length).toBeGreaterThanOrEqual(1);
    for (const [i, a] of f.lobs.entries()) for (const b of f.lobs.slice(i + 1)) expect(Math.hypot(a.to.x - b.to.x, a.to.z - b.to.z)).toBeGreaterThan(2 * (WAVE.radius as number));
  });

  it('the circle on the floor is the radius that hurts', () => {
    const f = fight([0, 0]);
    f.fire(f.boss, { ...SMASH, count: 1, near: 0, more: undefined });
    expect(f.lobs).toHaveLength(1);
    expect(lobRadius(f.lobs[0]!)).toBe(WAVE.radius);
  });

  it('hurts only when it lands, only inside the circle (the body counts by its own size), then the rock is gone', () => {
    const r = WAVE.radius as number;
    const damage = WAVE.damage as number;
    const one = { ...SMASH, count: 1, near: 0, more: undefined, stagger: 0 };
    // standing under it: nothing while it falls, the damage at the impact
    const under = fight([0, 0]);
    under.fire(under.boss, one);
    const spot = under.lobs[0]!.to;
    under.you.rb.position.set(spot.x, 0, spot.z);
    const full = under.hp();
    under.run(0.5);
    expect(under.lobs).toHaveLength(1);
    expect(under.hp()).toBe(full);
    under.run(0.3);
    expect(under.hp()).toBe(full); // still in the air at 0.8 s of 0.9
    under.run(0.2);
    expect(under.lobs).toHaveLength(0);
    expect(under.hp()).toBe(full - damage);
    under.run(1);
    expect(under.hp()).toBe(full - damage); // once

    // the edge of the circle: a body whose edge touches it is hit, one just outside is not
    for (const [gap, hit] of [[-0.05, true], [0.05, false]] as const) {
      const f = fight([0, 0]);
      f.fire(f.boss, one);
      const at = f.lobs[0]!.to;
      f.you.rb.position.set(at.x + r + f.radius + gap, 0, at.z);
      const before = f.hp();
      f.run(1.1);
      expect(f.hp() < before, `gap ${gap}`).toBe(hit);
    }
  });

  it('the rocks do not hurt the colossus or its adds', () => {
    const f = fight([30, 30]);
    f.fire(f.boss, { ...SMASH, count: 1, near: 0, more: undefined });
    const at = f.lobs[0]!.to;
    f.boss.rb.position.set(at.x, 0, at.z);
    const hp = f.boss.ch.get(HealthComponent).hp;
    f.run(1.2);
    expect(f.boss.ch.get(HealthComponent).hp).toBe(hp);
  });

  it('a rock waits out its delay before it is in the air (and before it is drawn)', () => {
    const f = fight([30, 30]);
    f.fire(f.boss, { ...SMASH, count: 1, near: 0, more: undefined, stagger: 1.5 });
    const lob = f.lobs[0]!;
    const delay = lob.delay!;
    expect(delay).toBeGreaterThan(0);
    f.run(delay / 2);
    expect(lob.age).toBe(0);
    expect(waiting(lob)).toBe(true);
    f.run(delay / 2 + 0.3);
    expect(lob.age).toBeGreaterThan(0.2);
    expect(waiting(lob)).toBe(false);
  });
});
