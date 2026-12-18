import { describe, expect, it } from 'vitest';
import { declutter, fitSign, signWidthPx, type SignTuning } from './townSigns';
import layout from './town.layout.json';

const t: SignTuning = layout.signs;

describe('fitSign', () => {
  it('leaves a sign alone when it is inside the screen', () => {
    const f = fitSign({ x: 0.2, y: 0.1 }, { x: 0.2, y: -0.1 }, 0.1, 0.05, t);
    expect(f).toEqual({ x: 0.2, y: 0.1, alpha: 1 });
  });

  it('slides a sign that would pass the top edge back inside, whole', () => {
    const f = fitSign({ x: 0, y: 1.3 }, { x: 0, y: 0.7 }, 0.1, 0.05, t);
    expect(f.y + 0.05).toBeLessThanOrEqual(1 - t.margin.top + 1e-9);
    expect(f.alpha).toBe(1);
  });

  it('keeps clear of the bottom edge (the prompt) and of both sides', () => {
    expect(fitSign({ x: 0, y: -2 }, { x: 0, y: -0.9 }, 0.1, 0.05, t).y).toBeGreaterThanOrEqual(-1 + 0.05 + t.margin.bottom - 1e-9);
    expect(fitSign({ x: 3, y: 0 }, { x: 0.9, y: 0 }, 0.3, 0.05, t).x + 0.3).toBeLessThanOrEqual(1);
    expect(fitSign({ x: -3, y: 0 }, { x: -0.9, y: 0 }, 0.3, 0.05, t).x - 0.3).toBeGreaterThanOrEqual(-1);
  });

  it('fades out as the building leaves the screen, and is gone past fadeOut', () => {
    const near = fitSign({ x: 1.1, y: 0 }, { x: 1.1, y: 0 }, 0.1, 0.05, t).alpha;
    const far = fitSign({ x: 1.5, y: 0 }, { x: 1.5, y: 0 }, 0.1, 0.05, t).alpha;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(1);
    expect(far).toBe(0);
  });

  it('a sign never covers more than a minority of a phone-width screen', () => {
    expect(signWidthPx(390, t)).toBeLessThanOrEqual(390 * 0.45);
    expect(signWidthPx(1000, t)).toBe(220);
    expect(signWidthPx(4000, t)).toBe(t.maxPx);
  });
});

describe('declutter', () => {
  it('drops a plate that overlaps a nearer one, keeps the rest', () => {
    const keep = declutter([{ x: 0, y: 0.9, alpha: 1 }, { x: 0.1, y: 0.92, alpha: 1 }, { x: 0.6, y: 0.9, alpha: 1 }, { x: 0, y: 0, alpha: 0 }], 0.1, 0.05);
    expect(keep).toEqual([1, 0, 1, 0]);
  });
});
