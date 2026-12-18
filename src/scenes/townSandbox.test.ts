import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../game/combat/HealthComponent';
import { PhysicsWorld } from '../game/physics/World';
import { CONTENT, makeBody, makeCombat } from '../game/testkit';
import { attachBrain, homeward } from '../game/ai/brains';
import { RigidbodyComponent } from '../game/RigidbodyComponent';
import layout from './town.layout.json';
import { buildTownModel } from './townModel';
import { DummyKeeper, townSolids } from './townSandbox';

const dummy = layout.dummy;

describe('town solids', () => {
  const solids = townSolids();
  const inside = (x: number, z: number, r = 0) => solids.some((b) => x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r);

  it('has a box per building, one for the Tree and four edge walls', () => {
    expect(solids).toHaveLength(layout.buildings.length + 1 + 4);
  });

  it('leaves the start, the dummy and every pad (and the gate) walkable', () => {
    expect(inside(layout.playerStart.x, layout.playerStart.z, 0.6)).toBe(false);
    expect(inside(dummy.x, dummy.z, 0.7)).toBe(false);
    for (const s of buildTownModel().spots) expect(inside(s.x, s.z, 0.6)).toBe(false);
  });

  it('walls are tall enough that no dash goes over them', () => {
    for (const b of solids) expect(b.max.y).toBeGreaterThan(10);
  });

  it('keeps a player in the town and out of the buildings', () => {
    const world = new PhysicsWorld();
    for (const b of solids) world.add(b);
    const armory = layout.buildings.find((b) => b.id === 'armory')!;
    const p = makeBody(world, new Vector3(armory.x + armory.w / 2 + 3, 0, armory.z));
    p.run(0.1);
    for (let i = 0; i < 90; i++) p.run(1 / 30, () => p.input.setMove(new Vector2(-1, 0)));
    expect(p.rb.position.x).toBeGreaterThan(armory.x + armory.w / 2); // stopped at the wall, not inside
    const q = makeBody(world, new Vector3(layout.playerStart.x, 0, layout.playerStart.z));
    for (let i = 0; i < 120; i++) q.run(1 / 30, () => q.input.setMove(new Vector2(0, 1)));
    expect(q.rb.position.z).toBeLessThan(layout.bounds.halfZ);
  });
});

describe('the dummy spot', () => {
  it('is clear of every building, the Tree, the gate and every pad', () => {
    const r = dummy.ringRadius + 0.5;
    for (const b of layout.buildings) {
      const gap = Math.hypot(Math.max(0, Math.abs(dummy.x - b.x) - b.w / 2), Math.max(0, Math.abs(dummy.z - b.z) - b.d / 2));
      expect(gap).toBeGreaterThan(r);
    }
    expect(Math.hypot(dummy.x - layout.tree.x, dummy.z - layout.tree.z)).toBeGreaterThan(layout.tree.radius + r);
    for (const s of buildTownModel().spots) expect(Math.hypot(dummy.x - s.x, dummy.z - s.z)).toBeGreaterThan(s.radius + r);
  });

  it('is next to the Armory', () => {
    const a = layout.buildings.find((b) => b.id === 'armory')!;
    expect(Math.hypot(dummy.x - a.x, dummy.z - a.z)).toBeLessThan(14);
  });
});

describe('DummyKeeper', () => {
  it('refills after the reset time without a hit, not before', () => {
    const k = new DummyKeeper(3);
    expect(k.step(10)).toBe(false); // never hit: nothing to refill
    k.hit(900, 1000);
    expect(k.step(2.9)).toBe(false);
    expect(k.step(0.2)).toBe(true);
    expect(k.step(10)).toBe(false); // once
  });

  it('a hit starts the clock over', () => {
    const k = new DummyKeeper(3);
    k.hit(900, 1000);
    k.step(2.5);
    k.hit(800, 1000);
    expect(k.step(2.5)).toBe(false);
    expect(k.step(0.6)).toBe(true);
  });

  it('a hit that leaves it nearly dead refills it at once', () => {
    const k = new DummyKeeper(3);
    expect(k.hit(500, 1000)).toBe(false);
    expect(k.hit(90, 1000)).toBe(true);
  });
});

describe('training dummy', () => {
  const def = CONTENT.characters.get('training_dummy')!;
  const at = new Vector3(dummy.x, 0, dummy.z);
  const hit = (t: ReturnType<typeof makeBody>, amount: number, dir = { x: 1, z: 0 }) => t.ch.get(HealthComponent).damage(amount, { source: null, dir, tags: [] });

  it('is data: a body on its own team with a big health pool and no attacks', () => {
    expect(def.team).toBe('dummy');
    expect(def.stats.maxHp).toBeGreaterThanOrEqual(10000);
    expect(def.slots).toEqual({});
  });

  it('takes a thousand hits and is still standing', () => {
    const fx = makeCombat();
    const t = makeBody(new PhysicsWorld(), at, def, fx);
    for (let i = 0; i < 1000; i++) hit(t, 25);
    expect(t.ch.get(HealthComponent).alive).toBe(true);
  });

  it('a swing of the knight shoves it and it walks back to its spot', () => {
    const fx = makeCombat();
    const world = new PhysicsWorld();
    const player = makeBody(world, new Vector3(at.x, 0, at.z - 1.6), undefined, fx);
    const t = makeBody(world, at, def, fx);
    attachBrain(t.input, t.ch, def, fx.combat);
    const rb = t.ch.get(RigidbodyComponent);
    const hp = t.ch.get(HealthComponent);
    player.input.setAim(new Vector2(0, 1));
    expect(player.cast('swing_1')).toBeTruthy();
    let far = 0;
    for (let i = 0; i < 20; i++) {
      player.run(1 / 30);
      t.run(1 / 30);
      fx.combat.step(1 / 30);
      far = Math.max(far, Math.hypot(rb.position.x - at.x, rb.position.z - at.z));
    }
    expect(hp.hp).toBeLessThan(hp.maxHp); // it took the hit
    expect(far).toBeGreaterThan(0.1); // and was shoved
    t.run(5);
    expect(Math.hypot(rb.position.x - at.x, rb.position.z - at.z)).toBeLessThan(0.2);
  });

  it('never attacks', () => {
    const fx = makeCombat();
    const player = makeBody(new PhysicsWorld(), new Vector3(dummy.x + 1, 0, dummy.z), undefined, fx);
    const t = makeBody(new PhysicsWorld(), at, def, fx);
    attachBrain(t.input, t.ch, def, fx.combat);
    for (let i = 0; i < 300; i++) {
      t.run(1 / 30);
      player.run(1 / 30);
    }
    expect(t.events.filter((e) => e !== 'landed')).toEqual([]);
    expect(player.ch.get(HealthComponent).hp).toBe(player.ch.get(HealthComponent).maxHp);
  });
});

describe('homeward', () => {
  it('points at home, eases off close in and stops at the spot', () => {
    expect(homeward(3, 0, 0, 0)).toEqual({ x: -1, z: 0 });
    const near = homeward(0.6, 0, 0, 0);
    expect(near.x).toBeLessThan(0);
    expect(Math.hypot(near.x, near.z)).toBeLessThan(1);
    expect(homeward(0.05, 0, 0, 0)).toEqual({ x: 0, z: 0 });
  });
});
