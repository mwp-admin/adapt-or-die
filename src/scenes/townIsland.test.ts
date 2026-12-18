import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../game/physics/World';
import { makeBody } from '../game/testkit';
import layout from './town.layout.json';
import { buildTownModel } from './townModel';
import { distToOutline, insideOutline, islandOutline, islandRim } from './townIsland';
import { townPillars, townSolids } from './townSandbox';

const poly = islandOutline();
const rim = islandRim(layout, poly);
const R = 0.6; // the knight's radius

describe('island outline', () => {
  it('sits inside the town bounds, with the ground a rounded shape (the corners are cut)', () => {
    for (const p of poly) {
      expect(Math.abs(p.x)).toBeLessThanOrEqual(layout.bounds.halfX + 1e-6);
      expect(Math.abs(p.z)).toBeLessThanOrEqual(layout.bounds.halfZ + 1e-6);
    }
    expect(insideOutline(poly, 0, 0)).toBe(true);
    expect(insideOutline(poly, layout.bounds.halfX - 0.5, layout.bounds.halfZ - 0.5)).toBe(false); // the square corner is sky
    expect(insideOutline(poly, layout.bounds.halfX + 1, 0)).toBe(false);
  });

  it('holds every building, the Tree, the gate, the dummy ring and every pad with room for the knight to stand beside them', () => {
    const inside = (x: number, z: number, room: number, what: string) => {
      expect(insideOutline(poly, x, z), what).toBe(true);
      expect(distToOutline(poly, x, z), what).toBeGreaterThan(room);
    };
    for (const b of layout.buildings) for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) inside(b.x + (sx! * b.w) / 2, b.z + (sz! * b.d) / 2, 0.3, `${b.id} corner`);
    inside(layout.tree.x, layout.tree.z, layout.tree.radius, 'tree');
    inside(layout.dummy.x, layout.dummy.z, layout.dummy.ringRadius, 'dummy ring');
    inside(layout.playerStart.x, layout.playerStart.z, R, 'start');
    for (const s of buildTownModel().spots) inside(s.x, s.z, R, `${s.id} pad`);
    inside(layout.gate.x, layout.gate.z - layout.gate.d / 2 - R, 0.3, 'north of the gate');
  });
});

describe('island rim', () => {
  it('is a wall of upright cylinders outside the ground: none reaches in, none blocks a point of the visible floor', () => {
    expect(rim.length).toBeGreaterThan(40);
    for (const c of rim) {
      expect(insideOutline(poly, c.x, c.z)).toBe(false);
      expect(c.r - distToOutline(poly, c.x, c.z)).toBeLessThan(0.05);
      expect(c.maxY).toBeGreaterThan(10);
    }
    // no wall hides in the middle of the ground: every point of the floor more than a hair from the edge is clear of every cylinder
    for (let x = -layout.bounds.halfX; x <= layout.bounds.halfX; x += 0.5) {
      for (let z = -layout.bounds.halfZ; z <= layout.bounds.halfZ; z += 0.5) {
        if (!insideOutline(poly, x, z) || distToOutline(poly, x, z) < 0.2) continue;
        for (const c of rim) expect(Math.hypot(x - c.x, z - c.z)).toBeGreaterThan(c.r);
      }
    }
  });

  it('has no gaps: every point of the outline is within 20 cm of a cylinder (the scallop between two)', () => {
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      for (let u = 0; u < 1; u += 0.25) {
        const x = a.x + (b.x - a.x) * u;
        const z = a.z + (b.z - a.z) * u;
        const gap = Math.min(...rim.map((c) => Math.hypot(x - c.x, z - c.z) - c.r));
        expect(gap).toBeLessThan(0.2);
      }
    }
  });

  it('is what the sim collides with: the building boxes and the Tree plus the rim, no box walls', () => {
    expect(townSolids()).toHaveLength(layout.buildings.length);
    expect(townPillars()).toHaveLength(1 + rim.length);
  });

  it('stops a knight walking, dashing or shoved at the edge, all the way round, and lets it stand at the edge', () => {
    const solids = townSolids();
    const pillars = townPillars();
    let touched = 0;
    for (let i = 0; i < poly.length; i += 5) {
      const a = poly[(i + poly.length - 1) % poly.length]!;
      const b = poly[(i + 1) % poly.length]!;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const out = { x: (b.z - a.z) / len, z: -(b.x - a.x) / len }; // outward
      const start = { x: poly[i]!.x - out.x * 3, z: poly[i]!.z - out.z * 3 };
      if (!insideOutline(poly, start.x, start.z) || distToOutline(poly, start.x, start.z) < 1) continue;
      // a building or the Tree between the start and the edge: nothing to learn here
      const blocked = (x: number, z: number) =>
        layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + 1.2 && Math.abs(z - b.z) < b.d / 2 + 1.2) || Math.hypot(x - layout.tree.x, z - layout.tree.z) < layout.tree.radius + 1.2;
      if ([0, 0.5, 1, 1.5, 2, 2.5, 3.2].some((t) => blocked(poly[i]!.x - out.x * t, poly[i]!.z - out.z * t))) continue;
      for (const mode of ['walk', 'dash', 'shove'] as const) {
        const world = new PhysicsWorld();
        for (const s of solids) world.add(s);
        for (const c of pillars) world.addCylinder(c);
        const p = makeBody(world, new Vector3(start.x, 0, start.z));
        p.run(0.1);
        if (mode === 'shove') p.rb.velocity.set(out.x * 40, 0, out.z * 40);
        for (let k = 0; k < 90; k++) {
          p.run(1 / 30, () => {
            p.input.setMove(new Vector2(out.x, out.z));
            if (mode === 'dash' && k % 20 === 0) p.cast('dash');
          });
          const { x, z } = p.rb.position;
          expect(insideOutline(poly, x, z), `${mode} at point ${i} step ${k}`).toBe(true);
        }
        // it got to the edge (a building may block the way: those are skipped by the distance check below)
        const d = distToOutline(poly, p.rb.position.x, p.rb.position.z);
        if (d < p.rb.radius + 0.3) touched++;
        expect(d).toBeGreaterThan(p.rb.radius - 0.25); // never through the wall of the rim
      }
    }
    expect(touched).toBeGreaterThan(20);
  });
});
