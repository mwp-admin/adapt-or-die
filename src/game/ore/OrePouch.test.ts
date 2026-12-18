import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { OrePouch } from './OrePouch';

const T = CONTENT.tuning.ore;
const DEFS: Record<string, { drop: [number, number]; color: string }> = { iron: { drop: [2, 4], color: '#c0583a' }, glucose: { drop: [1, 1], color: '#ffd23f' } };
const make = (random = Math.random) => new OrePouch(() => T, (id) => DEFS[id], random);
const node = (resource: string) => ({ x: 10, z: 5, size: 1.3, resource });
const SETTLE = T.pickup.launch.time + 0.01;

describe('OrePouch', () => {
  it('a broken node scatters a count inside the resource drop range, all of its resource, none for an unknown one', () => {
    for (let i = 0; i < 40; i++) {
      const p = make();
      const n = p.breakNode(node('iron')).length;
      expect(n).toBeGreaterThanOrEqual(2);
      expect(n).toBeLessThanOrEqual(4);
      expect(p.drops.every((d) => d.resource === 'iron')).toBe(true);
    }
    expect(make().breakNode(node('nope'))).toEqual([]);
    expect(make(() => 0).breakNode(node('iron'))).toHaveLength(2); // the low end
    expect(make(() => 0.999).breakNode(node('iron'))).toHaveLength(4); // the high end
  });

  it('pickups land round the node, not on top of it, and are not collectable while in the air', () => {
    const p = make();
    p.breakNode(node('iron'));
    for (const d of p.drops) expect(Math.hypot(d.x - 10, d.z - 5)).toBeGreaterThan(0.6);
    // the player stands on the node: nothing is pocketed before the throw lands
    expect(p.step(T.pickup.launch.time / 2, { x: 10, z: 5 })).toEqual([]);
    expect(p.carried).toEqual({});
  });

  it('the magnet draws landed pickups in and the pouch counts them per resource', () => {
    const p = make(() => 0);
    p.breakNode(node('iron')); // 2
    p.breakNode(node('glucose')); // 1
    const you = { x: 10, z: 5 };
    p.step(SETTLE, you);
    for (let i = 0; i < 120 && p.drops.length; i++) p.step(1 / 60, you);
    expect(p.drops).toEqual([]);
    expect(p.carried).toEqual({ iron: 2, glucose: 1 });
    expect(p.count('iron')).toBe(2);
  });

  it('a pickup out of magnet range stays put; reset empties the floor and the pouch', () => {
    const p = make(() => 0);
    p.breakNode(node('iron'));
    p.step(SETTLE, { x: 100, z: 100 });
    const before = p.drops.map((d) => [d.x, d.z]);
    p.step(1, { x: 100, z: 100 });
    expect(p.drops.map((d) => [d.x, d.z])).toEqual(before);
    p.step(SETTLE, { x: 10, z: 5 });
    p.step(1, { x: 10, z: 5 });
    expect(p.count('iron')).toBe(2);
    p.reset();
    expect(p.drops).toEqual([]);
    expect(p.carried).toEqual({});
  });
});
