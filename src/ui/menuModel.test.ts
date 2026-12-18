import { describe, expect, it } from 'vitest';
import { PadNav, keyNav, percent, stepIndex, stepValue, type PadState } from './menuModel';

const pad = (down: number[] = [], axes: number[] = [0, 0]): PadState => ({ buttons: Array.from({ length: 16 }, (_, i) => down.includes(i)), axes });

describe('menu model', () => {
  it('maps keys', () => {
    expect(keyNav('KeyW')).toBe('up');
    expect(keyNav('ArrowRight')).toBe('right');
    expect(keyNav('Space')).toBe('confirm');
    expect(keyNav('Escape')).toBe('back');
    expect(keyNav('KeyP')).toBe('back');
    expect(keyNav('KeyM')).toBeNull();
  });

  it('wraps the cursor and skips hidden rows', () => {
    expect(stepIndex(0, 4, -1)).toBe(3);
    expect(stepIndex(3, 4, 1)).toBe(0);
    expect(stepIndex(0, 4, 1, (i) => i === 1)).toBe(2);
    expect(stepIndex(2, 3, 1, () => true)).toBe(2);
  });

  it('steps sliders on a clean grid', () => {
    expect(stepValue(0.5, 1)).toBe(0.6);
    expect(stepValue(0.7, -1)).toBe(0.6);
    expect(stepValue(1, 1)).toBe(1);
    expect(stepValue(0, -1)).toBe(0);
    expect(stepValue(0.33, 1)).toBe(0.4);
    expect(percent(0.6)).toBe('60%');
  });

  it('pad: one event per press, d-pad and stick repeat while held', () => {
    const n = new PadNav(400, 100);
    expect(n.poll(0, [pad([0])])).toEqual(['confirm']);
    expect(n.poll(16, [pad([0])])).toEqual([]);
    expect(n.poll(32, [pad()])).toEqual([]);
    expect(n.poll(100, [pad([13])])).toEqual(['down']);
    expect(n.poll(300, [pad([13])])).toEqual([]);
    expect(n.poll(520, [pad([13])])).toEqual(['down']);
    expect(n.poll(560, [pad([13])])).toEqual([]);
    expect(n.poll(630, [pad([13])])).toEqual(['down']);
    expect(n.poll(700, [pad([], [0.9, 0])])).toEqual(['right']);
    expect(n.poll(710, [pad([9])])).toEqual(['start']);
  });

  it('pad: a button held when the menu opens does not act', () => {
    const n = new PadNav();
    n.prime([pad([9, 0])]);
    expect(n.poll(0, [pad([9, 0])])).toEqual([]);
    expect(n.poll(10, [pad()])).toEqual([]);
    expect(n.poll(20, [pad([0])])).toEqual(['confirm']);
  });
});
