import { describe, expect, it } from 'vitest';
import { easeOn, Rate, rippleFrame } from './townFx';

describe('rippleFrame', () => {
  it('starts and ends dark, and spreads out to the rim', () => {
    expect(rippleFrame(0, 2).alpha).toBeCloseTo(0);
    expect(rippleFrame(1.999, 2).alpha).toBeLessThan(0.01);
    expect(rippleFrame(0.5, 2).spread).toBeLessThan(rippleFrame(1.5, 2).spread);
    expect(rippleFrame(1.99, 2).spread).toBeCloseTo(1, 1);
  });

  it('repeats every period, also for negative time', () => {
    expect(rippleFrame(0.7, 2)).toEqual(rippleFrame(2.7, 2));
    expect(rippleFrame(-0.3, 2).spread).toBeCloseTo(rippleFrame(1.7, 2).spread);
  });
});

describe('Rate', () => {
  it('emits the right number over time, whatever the frame rate', () => {
    for (const dt of [1 / 30, 1 / 60, 1 / 144]) {
      const r = new Rate();
      let n = 0;
      for (let t = 0; t < 10; t += dt) n += r.step(dt, 7);
      expect(Math.abs(n - 70)).toBeLessThanOrEqual(1);
    }
  });
});

describe('easeOn', () => {
  it('moves toward the target and never overshoots', () => {
    let v = 0;
    for (let i = 0; i < 120; i++) {
      v = easeOn(v, true, 1 / 60);
      expect(v).toBeLessThanOrEqual(1);
    }
    expect(v).toBeGreaterThan(0.99);
    expect(easeOn(1, false, 1 / 60)).toBeLessThan(1);
  });
});
