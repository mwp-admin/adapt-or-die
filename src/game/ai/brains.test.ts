import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { attachBrain } from './brains';

function arena(germ: 'chaser' | 'spitter', germAt: Vector3) {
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

  it('a dead chaser stops chasing', () => {
    const a = arena('chaser', new Vector3(8, 0, 0));
    a.g.ch.tags.add('dead');
    a.run(2);
    expect(a.dist()).toBeGreaterThan(7.9);
  });

  it('a spitter backs off from close range and shoots from a distance', () => {
    const a = arena('spitter', new Vector3(4, 0, 0));
    const seen: string[] = [];
    a.g.ch.events.on('actionStart', (e) => seen.push(e.id));
    a.run(1.5);
    expect(a.dist()).toBeGreaterThan(4.5);
    a.run(3);
    expect(a.dist()).toBeGreaterThanOrEqual(7);
    expect(seen).toContain('spit');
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
