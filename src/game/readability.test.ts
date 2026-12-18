import { describe, expect, it } from 'vitest';
import { CONTENT } from './testkit';
import { alertPulse, blinkHidden, edgeMark, LowHpWarning } from './readability';

describe('edgeMark', () => {
  it('is null for a point on screen', () => {
    expect(edgeMark(100, 100, 800, 600, 30)).toBeNull();
  });
  it('puts a point to the right on the right edge, pointing right', () => {
    const m = edgeMark(2000, 300, 800, 600, 30)!;
    expect(m.x).toBeCloseTo(770);
    expect(m.y).toBeCloseTo(300);
    expect(m.angle).toBeCloseTo(0);
  });
  it('keeps diagonals inside the inset box and pointing at the germ', () => {
    const m = edgeMark(-500, -800, 800, 600, 30)!;
    expect(m.x).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(m.y).toBeCloseTo(30);
    expect(m.angle).toBeCloseTo(Math.atan2(-800 - 300, -500 - 400));
  });
  it('points up (negative y) for a germ above the screen', () => {
    const m = edgeMark(400, -100, 800, 600, 30)!;
    expect(m.y).toBeCloseTo(30);
    expect(m.angle).toBeCloseTo(-Math.PI / 2);
  });
});

describe('blink', () => {
  it('alternates at blinkHz', () => {
    expect(blinkHidden(0, 10)).toBe(false);
    expect(blinkHidden(0.05, 10)).toBe(true);
    expect(blinkHidden(0.1, 10)).toBe(false);
  });
  it('alert pulse stays in 0..1', () => {
    for (let t = 0; t < 2; t += 0.037) expect(alertPulse(t, 4)).toBeGreaterThanOrEqual(0), expect(alertPulse(t, 4)).toBeLessThanOrEqual(1);
  });
});

describe('LowHpWarning', () => {
  const cfg = CONTENT.tuning.readability.lowHp;
  const run = (w: LowHpWarning, sec: number, hp: number, alive = true) => {
    let beats = 0;
    for (let i = 0; i < sec * 60; i++) if (w.step(1 / 60, hp, 100, alive)) beats++;
    return beats;
  };
  it('is silent and clear above the threshold', () => {
    const w = new LowHpWarning(() => cfg);
    expect(run(w, 3, 100)).toBe(0);
    expect(run(w, 3, cfg.threshold * 100)).toBe(0);
    expect(w.alpha).toBe(0);
  });
  it('beats and tints below the threshold, harder and faster the lower you are', () => {
    const a = new LowHpWarning(() => cfg);
    const b = new LowHpWarning(() => cfg);
    const beatsHigh = run(a, 6, 20);
    const beatsLow = run(b, 6, 3);
    expect(beatsHigh).toBeGreaterThan(2);
    expect(beatsLow).toBeGreaterThan(beatsHigh);
    expect(b.alpha).toBeGreaterThan(a.alpha);
    expect(b.alpha).toBeLessThanOrEqual(cfg.maxAlpha);
  });
  it('swells on each beat and eases back between them', () => {
    const w = new LowHpWarning(() => cfg);
    w.step(1 / 60, 10, 100, true); // the beat on crossing
    const swell = w.alpha;
    for (let i = 0; i < 20; i++) w.step(1 / 60, 10, 100, true);
    expect(w.alpha).toBeLessThan(swell);
    expect(w.alpha, 'never fully clear while low').toBeGreaterThan(swell * (1 - cfg.pulse) * 0.9);
  });
  it('beats at once on crossing the threshold', () => {
    const w = new LowHpWarning(() => cfg);
    expect(w.step(1 / 60, 20, 100, true)).toBe(true);
  });
  it('clears on heal, restart (alive again at full) and death', () => {
    const w = new LowHpWarning(() => cfg);
    run(w, 1, 10);
    expect(w.alpha).toBeGreaterThan(0);
    run(w, 0.1, 80);
    expect(w.alpha).toBe(0);
    run(w, 1, 10);
    run(w, 0.1, 10, false);
    expect(w.alpha).toBe(0);
  });
});
