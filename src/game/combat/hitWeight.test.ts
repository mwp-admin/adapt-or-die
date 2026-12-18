import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HitstopComponent, stepCharacter } from './HitstopComponent';
import { hitWeight, playerHitstop, squashAmount, weightedHitstop, weightedShake } from './hitWeight';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, makeBody, makeCombat } from '../testkit';

const T = CONTENT.tuning.hitfeel;

describe('hit weight', () => {
  it('is 1 for the reference hit, clamped for tiny and huge hits', () => {
    expect(hitWeight(T, T.weight.ref)).toBe(1);
    expect(hitWeight(T, 0.1)).toBe(T.weight.min);
    expect(hitWeight(T, 1000)).toBe(T.weight.max);
  });

  it('a kill is heavier by killMul', () => {
    expect(hitWeight(T, T.weight.ref, true)).toBeCloseTo(T.weight.killMul);
  });

  it('scales hitstop, shake and squash, each under its cap', () => {
    expect(weightedHitstop(T, 0.06, 1)).toBe(0.06);
    expect(weightedHitstop(T, 0.06, 2)).toBeCloseTo(0.12);
    expect(weightedHitstop(T, 0.5, 2)).toBe(T.caps.hitstop);
    expect(weightedShake(T, 0.1, 2)).toBeCloseTo(0.2);
    expect(weightedShake(T, 1, 2)).toBe(T.caps.shake);
    expect(squashAmount(T, 1)).toBe(T.squash.amount);
    expect(squashAmount(T, 100)).toBe(T.squash.max);
  });

  it("the player's own freeze scales with weight and stays under the shared hitstop cap", () => {
    expect(playerHitstop(T, 1)).toBe(T.player.hitstop);
    expect(playerHitstop(T, 2)).toBeCloseTo(T.player.hitstop * 2);
    expect(playerHitstop({ ...T, player: { ...T.player, hitstop: 5 } }, 2)).toBe(T.caps.hitstop);
  });
});

describe('hit weight in a fight', () => {
  /** Hit a 30 hp chaser at the origin's +Z with `skill`, step to just after the strike, report the victim's freeze. */
  function victimFreeze(skill: string, upTo: number): { freeze: number; shakes: number[] } {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const v = makeBody(world, new Vector3(0, 0, 1.5), CONTENT.characters.get('chaser')!, fx);
    for (let i = 0; i < 6; i++) for (const b of [p, v]) stepCharacter(b.ch, 1 / 60);
    p.cast(skill);
    for (let i = 0; i < Math.round(upTo * 60); i++) for (const b of [p, v]) stepCharacter(b.ch, 1 / 60);
    return { freeze: v.ch.get(HitstopComponent).remaining, shakes: fx.shakes };
  }

  it('a reference-weight swing freezes and shakes as written', () => {
    const light = victimFreeze('swing_1', 0.09); // 14 damage = the reference hit
    expect(light.freeze).toBeGreaterThan(0.04);
    expect(light.freeze).toBeLessThanOrEqual(0.06);
    expect(light.shakes).toEqual([0.08]);
  });
});
