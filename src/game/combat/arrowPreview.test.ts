import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { stepCharacter } from './HitstopComponent';
import { box, PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';
import { pendingProjectile, previewShots } from './arrowPreview';

const bow = CONTENT.skills.get('bow_charged_arrow')!;
const arrow = pendingProjectile(bow, 0)!;

/** A bow at the origin facing +Z with germs placed around it, and a way to loose the real arrow at a charge. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  fx.combat.walls = () => world.boxes;
  fx.combat.pillars = () => world.cylinders;
  const loose = (who: TestBody, charge: number) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: { charge }, baseTags: ['test'], depth: 0 };
    spawn(arrow, makeEffectContext(init, arrow, (d, c) => spawn(d, c)));
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const preview = (charge: number, dir = { x: 0, z: 1 }) =>
    previewShots(arrow, { charge }, { x: 0, y: 0, z: 0 }, dir, world.boxes, world.cylinders, targets.map((t) => ({ x: t.rb.position.x, z: t.rb.position.z, r: t.rb.radius })));
  return { world, fx, p, targets, loose, run, preview };
}

describe('bow aim preview', () => {
  it('finds the arrow the charging skill will loose, and nothing on skills that do not shoot', () => {
    expect(arrow.type).toBe('projectile');
    expect(pendingProjectile(bow, 1)).toBeNull(); // already loosed
    for (const id of ['spear_charge_thrust', 'heavy_slam_charged', 'bow_shot']) {
      const def = CONTENT.skills.get(id);
      if (def) expect(pendingProjectile(def, 0), id).toBeNull();
    }
  });

  it('the line is as long as the arrow flies at this charge, and grows as the charge fills', () => {
    const { preview } = arena([]);
    const [a] = preview(0);
    const [b] = preview(1);
    expect(a!.length).toBeCloseTo(16);
    expect(b!.length).toBeCloseTo(26);
    expect(a!.wall).toBe(false);
    expect(b!.size).toBeCloseTo(0.4); // the arrow's real hit radius at full charge
  });

  it('ends where a fired arrow dies: at the wall face, at any charge', () => {
    for (const charge of [0, 0.4, 1]) {
      const { world, fx, p, loose, run, preview } = arena([]);
      world.add(box(0, 1.5, 6, 6, 3, 1)); // face at z = 5.5
      loose(p, charge);
      const shot = fx.combat.transients.projectiles[0]!;
      run(2);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      const [line] = preview(charge);
      expect(line!.wall).toBe(true);
      expect(line!.x1).toBeCloseTo(shot.x, 5);
      expect(line!.z1).toBeCloseTo(shot.z, 5);
    }
  });

  it('ends where a fired arrow runs out of range in the open', () => {
    const { fx, p, loose, run, preview } = arena([]);
    loose(p, 0.5);
    const shot = fx.combat.transients.projectiles[0]!;
    run(3);
    const [line] = preview(0.5);
    expect(line!.z1).toBeCloseTo(shot.z, 4);
  });

  it('a pierce-all arrow marks every germ on the line up to the wall, not the ones off it or behind it', () => {
    const { world, targets, preview } = arena([[0, 3], [0.2, 5], [3, 4], [0, 8]]);
    world.add(box(0, 1.5, 6.5, 6, 3, 1)); // face at z = 6
    const [line] = preview(0.5);
    expect(line!.hits).toEqual([0, 1]);
    expect(targets).toHaveLength(4);
  });

  it('a lower shot flies over a low box (no wall, no end marker)', () => {
    const { world, preview } = arena([]);
    world.add(box(0, 0.15, 6, 6, 0.3, 1));
    expect(preview(0.5)[0]!.wall).toBe(false);
  });

  it('fans like the real shot: two arrows 10 degrees apart', () => {
    const lines = previewShots({ ...arrow, count: 2 }, { charge: 0.5 }, { x: 0, y: 0, z: 0 }, { x: 0, z: 1 }, [], [], []);
    expect(lines).toHaveLength(2);
    const ang = lines.map((l) => Math.atan2(l.x1 - l.x0, l.z1 - l.z0));
    expect(Math.abs(ang[1]! - ang[0]!)).toBeCloseTo((10 * Math.PI) / 180, 5);
  });
});
