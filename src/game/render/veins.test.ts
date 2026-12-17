import { describe, expect, it } from 'vitest';
import { veinSegments } from './veins';

const P = { seed: 3, trunks: 8, depth: 2, width: 0.01, reach: 0.4 };

describe('veinSegments', () => {
  it('is deterministic per seed and differs between seeds', () => {
    expect(veinSegments(P)).toEqual(veinSegments(P));
    expect(veinSegments({ ...P, seed: 4 })).not.toEqual(veinSegments(P));
  });
  it('grows branches (more segments with depth) that thin out', () => {
    const flat = veinSegments({ ...P, depth: 0 });
    const forked = veinSegments(P);
    expect(forked.length).toBeGreaterThan(flat.length);
    expect(Math.min(...forked.map((s) => s.w))).toBeLessThan(P.width * 0.7);
  });
  it('stays on the texture and makes nothing with no trunks', () => {
    for (const s of veinSegments(P)) for (const v of [s.x0, s.y0]) expect(v).toBeGreaterThan(-0.1), expect(v).toBeLessThan(1.1);
    expect(veinSegments({ ...P, trunks: 0 })).toEqual([]);
  });
});
