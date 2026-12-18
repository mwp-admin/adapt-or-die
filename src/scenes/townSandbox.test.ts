import { Vector2, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../game/combat/HealthComponent';
import { PhysicsWorld } from '../game/physics/World';
import { CONTENT, makeBody, makeCombat } from '../game/testkit';
import { attachBrain } from '../game/ai/brains';
import { RigidbodyComponent } from '../game/RigidbodyComponent';
import { zoneDepth } from './interactables';
import layout from './town.layout.json';
import { buildTownModel } from './townModel';
import { DummyKeeper, townPillars, townSolids } from './townSandbox';

const dummy = layout.dummy;

describe('town solids', () => {
  const solids = townSolids();
  const inside = (x: number, z: number, r = 0) => solids.some((b) => x > b.min.x - r && x < b.max.x + r && z > b.min.z - r && z < b.max.z + r);

  it('has a box per building (the edge is the island rim, not boxes); the Tree trunk is a cylinder', () => {
    expect(solids).toHaveLength(layout.buildings.length);
    expect(townPillars()[0]).toEqual({ x: layout.tree.x, z: layout.tree.z, r: layout.tree.radius, minY: 0, maxY: expect.any(Number) });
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
    for (const c of townPillars()) world.addCylinder(c);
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

describe('the Tree trunk', () => {
  it('is round: a knight walking in from any diagonal slides round it, never closer than its radius', () => {
    const t0 = layout.tree;
    for (const [sx, sz] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const world = new PhysicsWorld();
      for (const c of townPillars()) world.addCylinder(c);
      const p = makeBody(world, new Vector3(t0.x + sx * 5, 0, t0.z + sz * 5));
      p.run(0.1);
      let near = Infinity;
      for (let i = 0; i < 90; i++) {
        p.run(1 / 30, () => p.input.setMove(new Vector2(-sx, -sz).normalize()));
        near = Math.min(near, Math.hypot(p.rb.position.x - t0.x, p.rb.position.z - t0.z));
      }
      expect(near).toBeGreaterThanOrEqual(t0.radius + p.rb.radius - 1e-6);
      expect(near).toBeLessThan(t0.radius + p.rb.radius + 0.05);
    }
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
    for (const s of buildTownModel().spots) expect(zoneDepth(s.zone, dummy.x, dummy.z), s.id).toBeLessThanOrEqual(-dummy.ringRadius); // the glow zones stay off the ring
  });

  it('stands opposite the gate, with room in front of it for the knight to walk', () => {
    expect(dummy.x).toBe(layout.gate.x);
    expect(Math.sign(dummy.z)).toBe(-Math.sign(layout.gate.z));
    expect(Math.abs(dummy.z - layout.gate.z)).toBeGreaterThan(20);
    expect(Math.abs(dummy.z)).toBeLessThanOrEqual(layout.bounds.halfZ - dummy.ringRadius);
    expect(Math.hypot(dummy.x - layout.playerStart.x, dummy.z - layout.playerStart.z)).toBeGreaterThan(dummy.ringRadius + 1);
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

  it('one huge hit leaves it standing: 1 HP at least, no death, no despawn, then the keeper refills it', () => {
    const fx = makeCombat();
    const t = makeBody(new PhysicsWorld(), at, def, fx);
    const h = t.ch.get(HealthComponent);
    const events: string[] = [];
    for (const e of ['death', 'despawn'] as const) t.ch.events.on(e, () => events.push(e));
    const keeper = new DummyKeeper(3);
    t.ch.events.on('damaged', () => keeper.hit(h.hp, h.maxHp) && h.revive()); // the wiring in main.ts spawnDummy
    hit(t, 999);
    expect(h.hp).toBe(h.maxHp - 999);
    for (const amount of [1e6, 1e9]) {
      hit(t, amount);
      expect(h.alive).toBe(true);
      expect(h.hp).toBe(h.maxHp); // big enough to trip the keeper's floor: refilled at once
    }
    h.hp = 5;
    hit(t, 1e6); // without the keeper: it still holds 1 HP
    h.hp = 1;
    expect(hit(t, 50)).toBe(0);
    expect(events).toEqual([]);
    expect(t.ch.tags.has('dead')).toBe(false);
  });

  it('a swing of the knight hurts it but never moves it', () => {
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
    for (let i = 0; i < 40; i++) {
      player.run(1 / 30);
      t.run(1 / 30);
      fx.combat.step(1 / 30);
      far = Math.max(far, Math.hypot(rb.position.x - at.x, rb.position.z - at.z));
    }
    expect(hp.hp).toBeLessThan(hp.maxHp); // it took the hit
    expect(far).toBeLessThan(1e-6); // and stayed planted
  });

  it('cannot be pulled either', () => {
    const fx = makeCombat();
    const t = makeBody(new PhysicsWorld(), at, def, fx);
    t.ch.get(RigidbodyComponent).shove({ x: 1, z: 0 }, 3);
    t.run(1);
    expect(t.ch.get(RigidbodyComponent).position.x).toBeCloseTo(at.x, 6);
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
