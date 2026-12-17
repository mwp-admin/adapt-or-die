import { describe, expect, it } from 'vitest';
import { lumpyBox, noise3, normalsFromHeight, redCellProfile, rng, tissueField, tissueHeight } from './tissue';

describe('tissue field', () => {
  const a = tissueField(64, 6, 3);
  it('is deterministic for a seed and differs between seeds', () => {
    expect(tissueField(64, 6, 3).depth).toEqual(a.depth);
    expect(tissueField(64, 6, 4).depth).not.toEqual(a.depth);
  });
  it('has cell middles (depth 1) and seams (depth near 0), all in range', () => {
    expect(Math.max(...a.depth)).toBe(1);
    expect(Math.min(...a.depth)).toBeLessThan(0.05);
    expect(a.depth.every((v) => v >= 0 && v <= 1)).toBe(true);
    expect(a.cell.every((v) => v >= 0 && v < 1)).toBe(true);
  });
  it('tiles: the last column continues into the first with no jump', () => {
    const jump = (x0: number, x1: number) => {
      let worst = 0;
      for (let y = 0; y < 64; y++) worst = Math.max(worst, Math.abs(a.depth[y * 64 + x0]! - a.depth[y * 64 + x1]!));
      return worst;
    };
    expect(jump(63, 0)).toBeLessThan(Math.max(jump(10, 11), jump(30, 31)) * 1.5 + 0.1);
  });
  it('a wider seam gives a wider groove', () => {
    const grooves = (seam: number) => tissueHeight(a, seam).filter((v) => v < 0.05).length;
    expect(grooves(0.5)).toBeGreaterThan(grooves(0.1));
  });
});

describe('normals', () => {
  it('a flat height map gives straight-up normals', () => {
    const n = normalsFromHeight(new Float32Array(16).fill(0.5), 4, 2);
    expect([n[0], n[1], n[2], n[3]]).toEqual([128, 128, 255, 255]);
  });
  it('a slope tilts them', () => {
    const h = new Float32Array(64);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) h[y * 8 + x] = x < 4 ? x / 8 : (8 - x) / 8;
    const n = normalsFromHeight(h, 8, 3);
    expect(n[(2 * 8 + 1) * 4]).toBeLessThan(127); // rising toward +x leans the normal toward -x
  });
});

describe('lumpy box', () => {
  const size = [4, 2, 1] as const;
  const g = lumpyBox(size, 0.3, 0.6, 1);
  it('stays within lumpiness of the plain box and is deterministic', () => {
    const p = g.attributes.position!;
    for (let i = 0; i < p.count; i++) {
      expect(Math.abs(p.getX(i))).toBeLessThanOrEqual(size[0] / 2 + 0.3 * 0.8 + 1e-6);
      expect(Math.abs(p.getY(i))).toBeLessThanOrEqual(size[1] / 2 + 0.3 * 0.8 + 1e-6);
      expect(Math.abs(p.getZ(i))).toBeLessThanOrEqual(size[2] / 2 + 0.3 * 0.8 + 1e-6);
    }
    expect(Array.from(lumpyBox(size, 0.3, 0.6, 1).attributes.position!.array)).toEqual(Array.from(p.array));
  });
  it('is actually lumpy, and flat with lumpiness 0', () => {
    const p = g.attributes.position!;
    expect(new Set(Array.from({ length: p.count }, (_, i) => Math.round(p.getZ(i) * 100))).size).toBeGreaterThan(10);
    const flat = lumpyBox(size, 0, 0.6, 1).attributes.position!;
    expect(new Set(Array.from({ length: flat.count }, (_, i) => Math.round(flat.getZ(i) * 100))).size).toBeLessThan(10);
  });
  it('shared edges move together (no cracks)', () => {
    const p = g.attributes.position!;
    const seen = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      // vertices that started at a corner end up at 8 places only if every duplicate moved the same
      const k = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`;
      seen.set(k, (seen.get(k) ?? 0) + 1);
    }
    expect([...seen.values()].some((n) => n >= 3)).toBe(true);
  });
});

describe('helpers', () => {
  it('rng and noise are deterministic and in range', () => {
    const r = rng(5);
    const first = [r(), r(), r()];
    const r2 = rng(5);
    expect([r2(), r2(), r2()]).toEqual(first);
    for (let i = 0; i < 50; i++) {
      const n = noise3(i * 0.37, i * 0.11, i * 0.73, 2);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThanOrEqual(1);
    }
  });
  it('red cell profile is a dimpled disc: thinner in the middle than near the rim', () => {
    const p = redCellProfile(20);
    const mid = p[0]![1];
    const shoulder = Math.max(...p.map(([, y]) => y));
    expect(mid).toBeGreaterThan(0);
    expect(shoulder).toBeGreaterThan(mid * 1.5);
    expect(p[p.length - 1]![1]).toBeLessThan(0);
  });
});
