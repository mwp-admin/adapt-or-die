import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from './combat/HealthComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT, makeBody, makeCombat } from './testkit';

describe('player wired to the adaptation runtime', () => {
  it('runs a granted proc through the real slot press (spore shot spawns a projectile)', () => {
    const b = makeBody();
    b.ad.grant('spore_shot');
    b.ad.grant('spore_shot');
    b.ad.grant('spore_shot'); // rank 3: 60% chance, so retry a few presses
    b.run(0.1);
    let fired = false;
    const watch = () => (fired ||= b.fx.combat.transients.projectiles.length > 0);
    for (let i = 0; i < 20 && !fired; i++) {
      b.input.press('primary');
      b.run(0.05, watch);
      b.input.release('primary');
      b.run(0.6, watch);
    }
    expect(fired).toBe(true);
  });

  it('lunge: a primary swing closes distance to a germ in front, and not without the adaptation', () => {
    const travelled = (grant: boolean) => {
      const fx = makeCombat();
      const p = makeBody(undefined, new Vector3(), undefined, fx);
      makeBody(undefined, new Vector3(0, 0, 5), CONTENT.characters.get('chaser')!, fx);
      if (grant) p.ad.grant('lunge');
      p.input.setAim(p.v2(0, 1));
      p.run(0.1);
      p.input.press('primary');
      p.run(0.3);
      return p.rb.position.z;
    };
    expect(travelled(true)).toBeGreaterThan(travelled(false) + 1);
  });

  it('reports ownership through ad.owned() and emits adaptationChanged', () => {
    const b = makeBody();
    const changes: unknown[] = [];
    b.ch.events.on('adaptationChanged', (e) => changes.push([e.id, e.rank]));
    b.ad.grant('lunge');
    b.ad.revoke('lunge');
    expect(changes).toEqual([['lunge', 1], ['lunge', 0]]);
    expect(b.ad.owned()).toEqual([]);
  });

  it('world queries find the nearest living enemy of the asker', () => {
    const world = new PhysicsWorld();
    const fx = makeCombat();
    const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
    const chaser = CONTENT.characters.get('chaser')!;
    const near = makeBody(world, new Vector3(2, 0, 0), chaser, fx);
    makeBody(world, new Vector3(6, 0, 0), chaser, fx);
    const hit = fx.combat.nearestEnemy(p.ch, fx.combat.position(p.ch));
    expect(hit?.ch).toBe(near.ch);
    expect(fx.combat.nearestEnemy(p.ch, { x: 0, y: 0, z: 0 }, near.ch)?.pos.x).toBe(6);
    near.ch.get(HealthComponent).damage(999, { source: p.ch, dir: { x: 1, z: 0 }, tags: [] });
    expect(fx.combat.nearestEnemy(p.ch, { x: 0, y: 0, z: 0 })?.pos.x).toBe(6);
  });
});
