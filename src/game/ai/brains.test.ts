import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { attachBrain } from './brains';

function arena(germ: 'chaser' | 'spitter' | 'brute' | 'lobber', germAt: Vector3) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const def = CONTENT.characters.get(germ)!;
  const g = makeBody(world, germAt, def, fx);
  attachBrain(g.input, g.ch, def, fx.combat);
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      for (const b of [player, g]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
      fx.combat.step(DT);
  };
  const dist = () => g.ch.get(RigidbodyComponent).position.distanceTo(player.ch.get(RigidbodyComponent).position);
  return { player, g, run, dist, hp: () => player.ch.get(HealthComponent).hp, fx };
}

describe('germ brains', () => {
  it('a chaser closes in and bites through its own skill', () => {
    const a = arena('chaser', new Vector3(8, 0, 0));
    const seen: string[] = [];
    a.g.ch.events.on('actionStart', (e) => seen.push(e.id));
    a.run(3);
    expect(seen).toContain('bite_lunge');
    expect(a.hp()).toBeLessThan(100);
  });

  it('a chaser keeps biting on its cooldown, not every tick', () => {
    const a = arena('chaser', new Vector3(1.5, 0, 0));
    let bites = 0;
    a.g.ch.events.on('actionStart', (e) => e.id === 'bite_lunge' && bites++);
    a.run(4);
    expect(bites).toBeGreaterThanOrEqual(2);
    expect(bites).toBeLessThanOrEqual(3);
  });

  it('a brute hurls its homing glob from range, not up close, and bites when near', () => {
    const far = arena('brute', new Vector3(9, 0, 0));
    const seen: string[] = [];
    far.g.ch.events.on('actionStart', (e) => seen.push(e.id));
    far.run(1.5);
    expect(seen).toContain('brute_hurl');
    const near = arena('brute', new Vector3(2, 0, 0));
    const seenNear: string[] = [];
    near.g.ch.events.on('actionStart', (e) => seenNear.push(e.id));
    near.run(1.5);
    expect(seenNear).not.toContain('brute_hurl');
  });

  it('every third spitter shot is the 3-shot fan, the others the swinging single', () => {
    const a = arena('spitter', new Vector3(8, 0, 0));
    const seen: string[] = [];
    a.g.ch.events.on('actionStart', (e) => ['spit', 'spit_burst'].includes(e.id) && seen.push(e.id));
    a.run(14);
    expect(seen.slice(0, 3)).toEqual(['spit', 'spit', 'spit_burst']);
  });

  it('a lobber lobs at the player and the shot lands on it, wherever it walked to meanwhile', () => {
    const a = arena('lobber', new Vector3(9, 0, 0));
    let landing: { x: number; z: number } | undefined;
    for (let i = 0; i < 400 && !landing; i++) {
      a.run(0.05);
      landing = a.fx.combat.transients.lobs[0]?.to;
    }
    expect(landing).toBeDefined();
    const p = a.player.ch.get(RigidbodyComponent).position;
    expect(Math.hypot(landing!.x - p.x, landing!.z - p.z)).toBeLessThan(0.6);
  });

  it('a dead chaser stops chasing', () => {
    const a = arena('chaser', new Vector3(8, 0, 0));
    a.g.ch.tags.add('dead');
    a.run(2);
    expect(a.dist()).toBeGreaterThan(7.9);
  });

  it('a spitter walks to a spot, stops and shoots, even with the target in its face', () => {
    const a = arena('spitter', new Vector3(1.5, 0, 0));
    const shots: number[] = [];
    let time = 0;
    a.g.ch.events.on('actionStart', (e) => e.id === 'spit' && shots.push(time));
    for (let i = 0; i < 80; i++) {
      a.run(0.1);
      time += 0.1;
    }
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(shots[0]!).toBeLessThan(3.5);
  });

  it('a spitter is standing still when it shoots', () => {
    const a = arena('spitter', new Vector3(16, 0, 0));
    const speeds: number[] = [];
    const body = a.g.ch.get(RigidbodyComponent);
    a.g.ch.events.on('actionStart', (e) => e.id === 'spit' && speeds.push(Math.hypot(body.velocity.x, body.velocity.z)));
    a.run(8);
    expect(speeds.length).toBeGreaterThanOrEqual(1);
    for (const v of speeds) expect(v).toBeLessThan(0.5);
  });

  it('a spitter closes in from far away', () => {
    const a = arena('spitter', new Vector3(16, 0, 0));
    const before = a.dist();
    a.run(1.5);
    expect(a.dist()).toBeLessThan(before - 2);
  });

  it('an unknown brain name fails loudly', () => {
    const fx = makeCombat();
    const b = makeBody(new PhysicsWorld(), new Vector3(), CONTENT.characters.get('chaser')!, fx);
    const def = { ...CONTENT.characters.get('chaser')!, input: { ai: 'nope' } };
    expect(() => attachBrain(b.input, b.ch, def, fx.combat)).toThrow(/nope/);
  });
});
