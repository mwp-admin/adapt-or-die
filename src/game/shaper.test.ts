import { describe, expect, it } from 'vitest';
import { shaperInReach } from './shaper';

const level = { shop: { chamber: 'shop', x: 10, z: -5 } };

describe('shaperInReach', () => {
  it('is true within reach of the machine, false beyond it', () => {
    expect(shaperInReach(level, 10, -3, 2.8)).toBe(true);
    expect(shaperInReach(level, 10, 0, 2.8)).toBe(false);
    expect(shaperInReach(level, 12.7, -5, 2.8)).toBe(true);
  });

  it('is false on a level without a shop', () => {
    expect(shaperInReach({ shop: null }, 0, 0, 100)).toBe(false);
  });
});
