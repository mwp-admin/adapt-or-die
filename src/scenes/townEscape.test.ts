import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../game/physics/World';
import { makeBody } from '../game/testkit';
import layout from './town.layout.json';
import { insideOutline, islandOutline } from './townIsland';
import { townKeepIn, townPillars, townSolids } from './townSandbox';

const poly = islandOutline();

/** Hold `dir` and tap dash every 10 steps for 2.5 s; returns how many steps ended outside the island. */
function outsideSteps(start: [number, number], dir: [number, number], keepIn: boolean): number {
  const world = new PhysicsWorld();
  if (keepIn) world.keepIn = townKeepIn(poly);
  for (const s of townSolids()) world.add(s);
  for (const c of townPillars()) world.addCylinder(c);
  const p = makeBody(world, new Vector3(start[0], 0, start[1]));
  p.run(0.1);
  let outside = 0;
  for (let k = 0; k < 150; k++) {
    p.run(1 / 30, () => {
      p.input.setMove(new Vector2(dir[0], dir[1]));
      if (k % 10 === 0) p.cast('dash');
    });
    if (!insideOutline(poly, p.rb.position.x, p.rb.position.z)) outside++;
  }
  return outside;
}

const DIRS: [number, number][] = [[-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]];

describe('town island: the knight never ends a step off the ground', () => {
  it('dashing out of the pocket south of the gym stays inside, in every direction', () => {
    const { x, z } = layout.buildings.find((b) => b.id === 'marrow_gym')!;
    for (const start of [[-14, 13.7], [-17.45, 13.0], [x - 5, 13.3]] as [number, number][]) {
      for (const d of DIRS) expect(outsideSteps(start, d, true), `from ${start} dir ${d} (gym at ${x},${z})`).toBe(0);
    }
  });

  it('dashing into each of the four corners stays inside', () => {
    const { halfX, halfZ } = layout.bounds;
    const corners: [number, number, number, number][] = [[-1, 1, -1, 1], [1, 1, 1, 1], [1, -1, 1, -1], [-1, -1, -1, -1]];
    for (const [sx, sz, dx, dz] of corners) {
      for (const inset of [3, 4.5]) {
        const start: [number, number] = [sx * (halfX - inset), sz * (halfZ - inset)];
        for (const d of [[dx, dz], [dx, 0], [0, dz], [dx, -dz], [-dx, dz]] as [number, number][]) {
          expect(outsideSteps(start, d, true), `corner ${sx},${sz} from ${start} dir ${d}`).toBe(0);
        }
      }
    }
  });

  it('the rim alone holds the gym pocket now that the gym is moved off the corner', () => {
    for (const d of DIRS) expect(outsideSteps([-14, 13.7], d, false), `dir ${d}`).toBe(0);
  });
});
