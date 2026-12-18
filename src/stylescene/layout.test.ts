import { describe, expect, it } from 'vitest';
import { ROOM, WALL, ringAt, ringPoints, rng, veinPaths, wallHeight } from './layout';

describe('stylescene layout', () => {
  it('the ring walks the room outline with unit outward normals', () => {
    const ring = ringPoints();
    expect(ring.length).toBeGreaterThan(30);
    for (const p of ring) {
      expect(Math.hypot(p.nx, p.nz)).toBeCloseTo(1, 6);
      expect(Math.abs(p.x)).toBeLessThanOrEqual(ROOM.hx + 1e-6);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(ROOM.hz + 1e-6);
      expect(p.nx * p.x + p.nz * p.z).toBeGreaterThan(0); // pointing away from the centre
    }
    for (let i = 1; i < ring.length; i++) expect(ring[i]!.s).toBeGreaterThanOrEqual(ring[i - 1]!.s);
  });

  it('ringAt wraps around and stays on the outline', () => {
    const ring = ringPoints();
    const last = ring[ring.length - 1]!;
    const total = last.s + Math.hypot(last.x - ring[0]!.x, last.z - ring[0]!.z);
    const a = ringAt(ring, 3);
    const b = ringAt(ring, 3 + total);
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.z).toBeCloseTo(a.z, 6);
  });

  it('walls are tall on the far side and a low rim on the camera side', () => {
    expect(wallHeight(-1, 0)).toBeCloseTo(WALL.far, 6);
    expect(wallHeight(0, -1)).toBeCloseTo(WALL.far, 6);
    expect(wallHeight(1, 0)).toBeLessThan(WALL.far);
    expect(wallHeight(Math.SQRT1_2, Math.SQRT1_2)).toBeCloseTo(WALL.near, 6);
    // never taller than far, never lower than near
    for (let a = 0; a < 6.3; a += 0.1) {
      const h = wallHeight(Math.cos(a), Math.sin(a));
      expect(h).toBeLessThanOrEqual(WALL.far + 1e-9);
      expect(h).toBeGreaterThanOrEqual(WALL.near - 1e-9);
    }
  });

  it('rng and the veins are deterministic', () => {
    expect(rng(5)()).toBe(rng(5)());
    const a = veinPaths(5, 40, () => true);
    const b = veinPaths(5, 40, () => true);
    expect(a).toEqual(b);
    expect(a.length).toBeGreaterThan(5);
    expect(veinPaths(5, 40, () => false)).toEqual([]);
  });
});
