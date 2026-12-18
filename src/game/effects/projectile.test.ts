import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { PhysicsWorld } from '../physics/World';
import { makeBody, makeCombat } from '../testkit';
import { DEFAULT_FAN_DEG } from './projectile';

/** Fire a projectile effect from a player at the origin facing +Z; returns the spawned shots' headings in degrees. */
function headings(def: EffectDef): number[] {
  const fx = makeCombat();
  const p = makeBody(new PhysicsWorld(), new Vector3(0, 0, 0), undefined, fx);
  const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => p.registry.effects.get(d.type)!.spawn(c, d);
  const init = { ch: p.ch, action: null, vars: {}, baseTags: ['test'], depth: 0, origin: { dir: { x: 0, y: 0, z: 1 } } };
  spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  return fx.combat.transients.projectiles.map((s) => (Math.atan2(s.dir.x, s.dir.z) * 180) / Math.PI);
}

describe('projectile fan', () => {
  it('a single shot flies straight down the aim line', () => {
    expect(headings({ type: 'projectile', count: 1 })).toEqual([0]);
  });

  it('count 2 with no spread (bow + multishot) fans the arrows ~10 deg apart around the aim line', () => {
    const [a, b] = headings({ type: 'projectile', count: 2 });
    expect(Math.abs(a! - b!)).toBeCloseTo(DEFAULT_FAN_DEG);
    expect(a! + b!).toBeCloseTo(0); // symmetric about the aim
  });

  it('count 3 keeps a centre arrow on the aim line', () => {
    const h = headings({ type: 'projectile', count: 3, spread: 0 });
    expect(h.map((d) => Math.round(d * 100) / 100).sort((x, y) => x - y)).toEqual([-10, 0, 10]);
  });

  it('keeps an explicit spread as authored', () => {
    const h = headings({ type: 'projectile', count: 3, spread: 16 });
    expect(Math.abs(h[0]! - h[1]!)).toBeCloseTo(16);
    expect(Math.abs(h[1]! - h[2]!)).toBeCloseTo(16);
  });
});
