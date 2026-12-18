import { describe, expect, it } from 'vitest';
import { chargeFraction, comboStep, CooldownGauge, cooldownText, slotCooldown } from './abilityModel';

describe('cooldown gauge', () => {
  it('starts full and drains to 0, reporting ready exactly once', () => {
    const g = new CooldownGauge();
    expect(g.update(0)).toEqual({ frac: 0, justReady: false });
    expect(g.update(2.5).frac).toBe(1);
    expect(g.update(1.25).frac).toBeCloseTo(0.5);
    const done = g.update(0);
    expect(done).toEqual({ frac: 0, justReady: true });
    expect(g.update(0).justReady).toBe(false);
  });
  it('a longer cooldown (the charged version) re-bases the sweep', () => {
    const g = new CooldownGauge();
    g.update(2.5);
    g.update(1);
    expect(g.update(4).frac).toBe(1);
    expect(g.update(2).frac).toBeCloseTo(0.5);
  });
  it('reset forgets the old weapon: no ready flash for a cooldown that is not there any more', () => {
    const g = new CooldownGauge();
    g.update(3);
    g.reset();
    expect(g.update(0).justReady).toBe(false);
  });
});

describe('charge', () => {
  it('runs 0..1 over the hold time and stays at 1', () => {
    expect(chargeFraction(0.1, 0.25, true)).toBeCloseTo(0.4);
    expect(chargeFraction(9, 0.25, true)).toBe(1);
  });
  it('is 0 for a slot with no hold, or nothing held', () => {
    expect(chargeFraction(0.2, 0.25, false)).toBe(0);
    expect(chargeFraction(0, 0.25, true)).toBe(0);
  });
});

describe('labels and lookups', () => {
  it('prints tenths under 10 s, whole seconds above, nothing when ready', () => {
    expect(cooldownText(2.46)).toBe('2.5');
    expect(cooldownText(12.2)).toBe('13');
    expect(cooldownText(0)).toBe('');
  });
  it('a slot shows the longest cooldown among its skills', () => {
    const left = (id: string) => ({ heavy_slam: 0.5, heavy_slam_charged: 3 })[id] ?? 0;
    expect(slotCooldown(['heavy_slam', 'heavy_slam_charged'], left)).toBe(3);
    expect(slotCooldown([], left)).toBe(0);
  });
  it('finds the combo step that is running', () => {
    const taps = ['swing_1', 'swing_2', 'swing_3'];
    expect(comboStep(taps, 'swing_2')).toBe(1);
    expect(comboStep(taps, 'dash')).toBe(-1);
    expect(comboStep(taps, null)).toBe(-1);
  });
});
