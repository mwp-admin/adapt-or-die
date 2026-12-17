import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

/** Real spawn stack: a swing kills a chaser; it staggers on a hit, dies on the kill, then despawns. */
describe('reactions on spawned characters', () => {
  function arena(germ = 'chaser', dist = 1.5) {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const g = makeBody(world, new Vector3(0, 0, dist), CONTENT.characters.get(germ)!, fx);
    const run = (s: number) => {
      for (let i = 0; i < Math.round(s / DT); i++) for (const b of [p, g]) stepCharacter(b.ch, DT);
    };
    run(0.1);
    return { p, g, run };
  }

  it('a non-lethal hit staggers the germ', () => {
    const { p, g, run } = arena();
    const seen: string[] = [];
    g.ch.events.on('actionStart', (e) => seen.push(e.id));
    p.cast('swing_1');
    run(0.1);
    expect(seen).toContain('stagger');
  });

  it('a lethal hit plays die, then despawns once', () => {
    const { p, g, run } = arena();
    const seen: string[] = [];
    let despawns = 0;
    g.ch.events.on('actionStart', (e) => seen.push(e.id));
    g.ch.events.on('despawn', () => despawns++);
    g.ch.get(HealthComponent).hp = 1;
    p.cast('swing_1');
    run(0.1);
    expect(seen).toEqual(['die']);
    expect(despawns).toBe(0);
    run(0.5);
    expect(despawns).toBe(1);
  });

  it('a hit cuts the germ\'s bite wind-up and shoves it back short and quick (knockback 5 x 0.12 m), then it stops dead', () => {
    const { p, g, run } = arena();
    g.cast('bite_lunge');
    run(0.2);
    const z0 = g.rb.position.z;
    p.cast('swing_1');
    run(0.3); // windup 0.08 + hitstop 0.06 + shove 0.1
    expect(g.ac.current?.id ?? '').not.toBe('bite_lunge');
    const pushed = g.rb.position.z - z0;
    expect(pushed).toBeGreaterThan(0.5);
    expect(pushed).toBeLessThan(0.7);
    run(0.3);
    expect(g.rb.position.z - z0).toBeCloseTo(pushed, 2);
  });

  it('poise: the brute shrugs off light hits (no stagger, no push) but a finisher breaks it', () => {
    const { p, g, run } = arena('brute', 2.2);
    const seen: string[] = [];
    g.ch.events.on('actionStart', (e) => seen.push(e.id));
    const hp = g.ch.get(HealthComponent).hp;
    const z0 = g.rb.position.z;
    p.cast('swing_1');
    run(0.6);
    expect(g.ch.get(HealthComponent).hp).toBeLessThan(hp);
    expect(seen).not.toContain('stagger');
    expect(Math.abs(g.rb.position.z - z0)).toBeLessThan(0.05);
    p.cast('swing_3');
    run(0.6);
    expect(seen).toContain('stagger');
    expect(g.rb.position.z - z0).toBeGreaterThan(0.3);
  });
});
