import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type EffectDef, makeEffectContext } from '../../core';
import { stepCharacter } from './HitstopComponent';
import { HealthComponent } from './HealthComponent';
import { box, PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat, type TestBody } from '../testkit';

/** A player at the origin facing +Z, germs placed around it. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  /** Spawn an effect straight from its def, as a proc or a skill state would. */
  const fire = (who: TestBody, def: EffectDef, origin?: { pos?: { x: number; y: number; z: number }; dir?: { x: number; y: number; z: number } }) => {
    const spawn = (d: EffectDef, c: ReturnType<typeof makeEffectContext>) => who.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: who.ch, action: null, vars: {}, baseTags: ['test'], depth: 0, origin };
    spawn(def, makeEffectContext(init, def, (d, c) => spawn(d, c)));
  };
  fx.combat.walls = () => world.boxes;
  fx.combat.pillars = () => world.cylinders;
  return { p, targets, fx, run, fire, world };
}
const hp = (t: TestBody) => t.ch.get(HealthComponent).hp;

describe('projectile', () => {
  it('flies along the facing, hits the first germ once for its damage, then ends', () => {
    const { p, targets, fx, run, fire } = arena([[0, 5], [0, 9]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 16 });
    expect(fx.combat.transients.projectiles).toHaveLength(1);
    run(2);
    expect(hp(targets[0]!)).toBe(22);
    expect(hp(targets[1]!)).toBe(30); // stopped at the first
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('pierce: flies through every germ on its line, hitting each once, and ends at the end of its range', () => {
    const { p, targets, fx, run, fire } = arena([[0, 4], [0, 7], [0, 10]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 16, pierce: 99, impactSfx: 'proj_impact' });
    run(0.6);
    expect(fx.combat.transients.projectiles).toHaveLength(1); // still flying after the first hits
    run(2);
    for (const t of targets) expect(hp(t)).toBe(22); // each hit once
    expect(fx.sfx.filter((x) => x.name === 'proj_impact')).toHaveLength(3); // a sound per germ
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('pierce N passes N germs and stops on the next', () => {
    const { p, targets, fx, run, fire } = arena([[0, 4], [0, 7], [0, 10]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 16, pierce: 1 });
    run(3);
    expect(targets.map(hp)).toEqual([22, 22, 30]);
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('a piercing shot still ends on a structure', () => {
    const { p, targets, fx, run, fire } = arena([[0, 4], [0, 10]]);
    fx.combat.onProjectile = (pr) => pr.z >= 7;
    fire(p, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 16, pierce: 99 });
    run(3);
    expect(targets.map(hp)).toEqual([22, 30]);
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('the charged arrow pierces at any charge; the plain arrow and the volleys do not', () => {
    const pierce = (id: string) => CONTENT.skills.get(id)!.states.flatMap((st) => st.effects ?? []).find((e) => e.type === 'projectile')!.pierce;
    expect(pierce('bow_charged_arrow')).toBeGreaterThan(0);
    expect(pierce('bow_shot')).toBeUndefined();
    expect(pierce('volley')).toBeUndefined();
    expect(pierce('volley_wide')).toBeUndefined();
  });

  it('ends on a structure the level says it struck (ore, a cyst) and plays its impact sound, without a germ in the way', () => {
    const { p, targets, fx, run, fire } = arena([[4, 3]]);
    const seen: number[] = [];
    fx.combat.onProjectile = (pr) => (seen.push(pr.z), pr.z >= 5);
    fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16, impactSfx: 'proj_impact' });
    run(2);
    expect(seen.length).toBeGreaterThan(1);
    expect(Math.max(...seen)).toBeLessThan(5.5); // asked every tick, gone the tick it struck
    expect(fx.combat.transients.projectiles).toHaveLength(0);
    expect(hp(targets[0]!)).toBe(30);
    expect(fx.sfx.map((s) => s.name)).toContain('proj_impact');
  });

  describe('walls', () => {
    /** A wall across the line at z = 6 (face at 5.5), 3 m high and 6 m wide. */
    const wallAt6 = (world: PhysicsWorld, height = 3) => world.add(box(0, height / 2, 6, 6, height, 1));

    it('a shot fired into a wall ends at its face, plays the impact sound there, and never reaches the germ behind', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 9]]);
      wallAt6(world);
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16, impactSfx: 'proj_impact' });
      const shot = fx.combat.transients.projectiles[0]!;
      run(0.6);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      expect(shot.z).toBeCloseTo(5.5, 5);
      expect(shot.x).toBeCloseTo(0, 5);
      expect(fx.sfx.filter((x) => x.name === 'proj_impact')).toHaveLength(1);
      run(2);
      expect(hp(targets[0]!)).toBe(30);
    });

    it('a shot too fast to land inside the wall (one step crosses it) still stops at the face', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 9]]);
      wallAt6(world);
      fire(p, { type: 'projectile', damage: 8, speed: 900, range: 16 });
      const shot = fx.combat.transients.projectiles[0]!;
      run(0.1);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      expect(shot.z).toBeCloseTo(5.5, 5);
      expect(hp(targets[0]!)).toBe(30);
    });

    it('a piercing shot hits the germs in front of the wall and ends at it', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 3], [0, 9]]);
      wallAt6(world);
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16, pierce: 99 });
      run(3);
      expect(targets.map(hp)).toEqual([22, 30]);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
    });

    it('a swinging (sine) shot stops at the wall too', () => {
      const { p, fx, run, fire, world } = arena([]);
      wallAt6(world);
      fire(p, { type: 'projectile', speed: 8, range: 16, path: 'sine', wobble: 0.5, wobbleHz: 1 });
      const shot = fx.combat.transients.projectiles[0]!;
      run(2);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      expect(shot.z).toBeCloseTo(5.5, 1);
    });

    it('a germ shot stops at a wall between it and the player', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 10]]);
      const spit = { type: 'projectile', damage: 8, speed: 10, range: 16 };
      const aim = { dir: { x: 0, y: 0, z: -1 } };
      fire(targets[0]!, spit, aim);
      run(2);
      expect(hp(p)).toBe(92); // the same shot lands with no wall in the way
      wallAt6(world);
      fire(targets[0]!, spit, aim);
      run(2);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      expect(hp(p)).toBe(92);
    });

    it('flies over a box lower than the shot, and past a wall it does not cross', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 9]]);
      wallAt6(world, 0.3); // lower than the shot's 0.6 m height
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16 });
      run(2);
      expect(hp(targets[0]!)).toBe(22);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      world.boxes.length = 0;
      world.add(box(5, 1.5, 6, 2, 3, 1)); // off to the side
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16 });
      run(2);
      expect(hp(targets[0]!)).toBe(14);
    });

    it('a shot stops at a cylinder\'s round face, not at a square around it', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 9]]);
      world.addCylinder({ x: 0, z: 6, r: 1, minY: 0, maxY: 3 });
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16, impactSfx: 'proj_impact' });
      const shot = fx.combat.transients.projectiles[0]!;
      run(0.8);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
      expect(shot.z).toBeCloseTo(5, 5); // the near edge of the circle
      expect(fx.sfx.filter((x) => x.name === 'proj_impact')).toHaveLength(1);
      expect(hp(targets[0]!)).toBe(30);
    });

    it('a shot passing a cylinder without touching it flies on; one clipping its side stops', () => {
      const { p, targets, fx, run, fire, world } = arena([[0, 9]]);
      world.addCylinder({ x: 1.05, z: 6, r: 1, minY: 0, maxY: 3 }); // 0.05 m clear of the line
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16 });
      run(2);
      expect(hp(targets[0]!)).toBe(22);
      world.cylinders[0]!.x = 0.9; // now it bites 0.1 m into the line
      fire(p, { type: 'projectile', damage: 8, speed: 10, range: 16 });
      run(2);
      expect(hp(targets[0]!)).toBe(22);
      expect(fx.combat.transients.projectiles).toHaveLength(0);
    });

    it('a shot starting inside a box is not eaten by it', () => {
      const { p, fx, run, fire, world } = arena([]);
      world.add(box(0, 1.5, 0, 2, 3, 2));
      fire(p, { type: 'projectile', speed: 10, range: 4 });
      run(0.1);
      expect(fx.combat.transients.projectiles).toHaveLength(1);
    });
  });

  it('misses germs off its line and dies at the end of its range', () => {
    const { p, targets, fx, run, fire } = arena([[4, 3]]);
    fire(p, { type: 'projectile', damage: 8, speed: 10, range: 6 });
    run(1);
    expect(hp(targets[0]!)).toBe(30);
    expect(fx.combat.transients.projectiles).toHaveLength(0);
  });

  it('count + spread fan the shots out around the aim', () => {
    const { p, fx, fire } = arena([]);
    fire(p, { type: 'projectile', count: 3, spread: 20 });
    const dirs = fx.combat.transients.projectiles.map((q) => Math.round((Math.atan2(q.dir.x, q.dir.z) * 180) / Math.PI));
    expect(dirs).toEqual([-20, 0, 20]);
  });

  it('path sine swings it sideways by `wobble` and back, ending on the straight line', () => {
    const { p, fx, run, fire } = arena([]);
    fire(p, { type: 'projectile', speed: 8, range: 40, path: 'sine', wobble: 1, wobbleHz: 1 });
    const q = fx.combat.transients.projectiles[0]!;
    let max = 0;
    for (let i = 0; i < 60; i++) {
      run(DT);
      max = Math.max(max, Math.abs(q.x));
    }
    expect(max).toBeGreaterThan(0.95);
    expect(max).toBeLessThan(1.05);
    run(0.5); // one second in total: a whole cycle
    expect(Math.abs(q.x)).toBeLessThan(0.05);
  });

  it('a straight shot has no sideways drift', () => {
    const { p, fx, run, fire } = arena([]);
    fire(p, { type: 'projectile', speed: 8, range: 40 });
    run(1);
    expect(fx.combat.transients.projectiles[0]!.x).toBeCloseTo(0, 6);
  });

  it('homing bends the shot toward a germ, at most `homing` deg/s, and a straight one misses it', () => {
    const miss = arena([[6, 6]]);
    miss.fire(miss.p, { type: 'projectile', damage: 5, speed: 6, range: 20, size: 0.5 });
    miss.run(4);
    expect(hp(miss.targets[0]!)).toBe(30);
    const { p, targets, fx, run, fire } = arena([[6, 6]]);
    fire(p, { type: 'projectile', damage: 5, speed: 6, range: 20, size: 0.5, homing: 90 });
    run(0.5);
    const turned = Math.atan2(fx.combat.transients.projectiles[0]!.dir.x, fx.combat.transients.projectiles[0]!.dir.z);
    expect(turned).toBeGreaterThan(0.5);
    expect(turned).toBeLessThanOrEqual(Math.PI / 4 + 1e-6); // 90 deg/s x 0.5 s
    run(4);
    expect(hp(targets[0]!)).toBe(25);
  });

  it('the shot carries its own trail look', () => {
    const { p, fx, fire } = arena([]);
    fire(p, { type: 'projectile', trailLife: 2, trailWidth: 1.5 });
    expect(fx.combat.transients.projectiles[0]).toMatchObject({ trailLife: 2, trailWidth: 1.5 });
  });

  it('chain jumps to the nearest germ it has not hit, and never hits the same one twice', () => {
    const { p, targets, run, fire } = arena([[0, 4], [3, 4], [-3, 6]]);
    fire(p, { type: 'projectile', damage: 5, speed: 20, range: 20, chain: 2 });
    run(2);
    expect(targets.map(hp)).toEqual([25, 25, 25]);
  });

  it('emits hit and kill, and runs onHit children on the target (infection spreads)', () => {
    const { p, targets, run, fire } = arena([[0, 3]]);
    const seen: string[] = [];
    p.ch.events.on('hit', () => seen.push('hit'));
    p.ch.events.on('kill', () => seen.push('kill'));
    fire(p, { type: 'projectile', damage: 99, speed: 20, onHit: [{ type: 'status', status: 'infected', duration: 5 }] });
    run(0.5);
    expect(seen).toEqual(['hit', 'kill']);
    expect(hp(targets[0]!)).toBe(0);
  });

  it('fired by a germ, it hurts the player and not other germs', () => {
    const { p, targets, run, fire } = arena([[0, 6], [0, 3]]);
    // Spitter at z=6 shooting back along -Z: the germ in between is on its own team.
    targets[0]!.rb.position.set(0, 0, 6);
    fire(targets[0]!, { type: 'projectile', damage: 8, speed: 20, range: 20 }, { pos: { x: 0, y: 0, z: 6 }, dir: { x: 0, y: 0, z: -1 } });
    run(1);
    expect(hp(targets[1]!)).toBe(30);
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp - 8);
  });
});

describe('hitbox', () => {
  it('hits germs in front for its duration, once each, with knockback', () => {
    const { p, targets, fx, run, fire } = arena([[0, 1.2], [0, -3]]);
    fire(p, { type: 'hitbox', radius: 0.8, duration: 0.2, damage: 10, knockback: 6 });
    run(0.5);
    expect(hp(targets[0]!)).toBe(20);
    expect(targets[0]!.rb.position.z).toBeGreaterThan(1.2);
    expect(hp(targets[1]!)).toBe(30);
    expect(fx.combat.transients.hitboxes).toHaveLength(0);
  });

  it('bite_lunge from a germ lands damage on the player', () => {
    const { p, targets, run } = arena([[0, 0.9]]);
    const g = targets[0]!;
    g.input.setAim(g.v2(0, -1)); // the brain aims at the player standing at the origin
    g.cast('bite_lunge');
    run(1.2);
    expect(hp(p)).toBeLessThan(p.ch.get(HealthComponent).maxHp);
  });
});

describe('ring', () => {
  it('expands to its radius, hitting each germ once when the front reaches it', () => {
    const { p, targets, fx, run, fire } = arena([[3, 0], [0, -5], [9, 0]]);
    fire(p, { type: 'ring', radius: 7, speed: 12, damage: 8 });
    run(0.1); // front at 1.2: nobody yet
    expect(targets.map(hp)).toEqual([30, 30, 30]);
    run(1);
    expect(targets.map(hp)).toEqual([22, 22, 30]);
    expect(fx.combat.transients.rings).toHaveLength(0);
  });

  it('count sends staggered rings, but a germ is hit once per ring', () => {
    const { p, targets, run, fire } = arena([[3, 0]]);
    fire(p, { type: 'ring', count: 2, radius: 7, speed: 12, damage: 8 });
    run(2);
    expect(hp(targets[0]!)).toBe(14);
  });
});

describe('a dashing (invulnerable) player passes through everything hostile', () => {
  /** a germ at z=6 firing back along -Z at the player at the origin */
  const spit = { pos: { x: 0, y: 0, z: 6 }, dir: { x: 0, y: 0, z: -1 } };

  it('germ spit flies on through the dash: not eaten, not marked hit, and lands once the dash is over', () => {
    const { p, targets, fx, run, fire } = arena([[0, 6]]);
    const maxHp = p.ch.get(HealthComponent).maxHp;
    const dash = p.ch.tags.add('invulnerable');
    fire(targets[0]!, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 20 }, spit);
    run(0.6); // the shot is on the cell now (z ~ 0)
    expect(hp(p)).toBe(maxHp);
    expect(fx.combat.transients.projectiles).toHaveLength(1); // still flying
    expect(fx.combat.transients.projectiles[0]!.hit.has(p.ch)).toBe(false);
    dash();
    run(0.3); // the dash ended while the shot was still inside the cell's reach
    expect(hp(p)).toBe(maxHp - 8);
  });

  it('a spit that leaves the dashing cell behind flies to the end of its range', () => {
    const { p, targets, fx, run, fire } = arena([[0, 6]]);
    p.ch.tags.add('invulnerable');
    fire(targets[0]!, { type: 'projectile', damage: 8, speed: 10, size: 0.3, range: 14 }, spit);
    run(0.9);
    expect(fx.combat.transients.projectiles).toHaveLength(1);
    expect(fx.combat.transients.projectiles[0]!.z).toBeLessThan(-2);
    run(1);
    expect(fx.combat.transients.projectiles).toHaveLength(0);
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp);
  });

  it('a slam ring gives no push to a dashing cell; it lands if the dash ends before the front arrives, not if the front reached the cell during the dash', () => {
    const slam = (endDashAt: number) => {
      const { p, targets, run, fire } = arena([[0, 8]]);
      const dash = p.ch.tags.add('invulnerable');
      fire(targets[0]!, { type: 'ring', radius: 12, speed: 8, damage: 8, knockback: 6, height: 1 }, { pos: { x: 0, y: 0, z: 8 }, dir: { x: 0, y: 0, z: -1 } });
      run(endDashAt);
      expect(p.rb.position.z).toBeCloseTo(0, 5); // no push while it is on, or just past, the cell
      expect(p.rb.velocity.length()).toBeCloseTo(0, 5);
      expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp);
      dash();
      run(1);
      return hp(p);
    };
    const full = CONTENT.characters.get('player')!.stats!.maxHp!;
    expect(slam(0.5)).toBe(full - 8); // front at 4 m of 8: the dash ended first, the wave still comes and hits
    expect(slam(1.0)).toBe(full); // front at 8 m: it went through the dashing cell, which dodged it
    expect(slam(1.6)).toBe(full);
  });

  it('a lunge hitbox neither hurts nor shoves a dashing cell', () => {
    const { p, targets, run, fire, fx } = arena([[0, 0.9]]);
    const g = targets[0]!;
    p.ch.tags.add('invulnerable');
    fire(g, { type: 'hitbox', radius: 1.2, duration: 0.3, damage: 10, knockback: 8 }, { pos: { x: 0, y: 0, z: 0.9 }, dir: { x: 0, y: 0, z: -1 } });
    run(0.4);
    expect(p.rb.position.z).toBeCloseTo(0, 5);
    expect(hp(p)).toBe(p.ch.get(HealthComponent).maxHp);
    expect(fx.combat.transients.hitboxes).toHaveLength(0);
  });

  it('a lava / acid pool puts no status or slow on a dashing cell, and does once the dash ends', () => {
    const { p, targets, run, fire } = arena([[0, 6]]);
    const dash = p.ch.tags.add('invulnerable');
    fire(targets[0]!, { type: 'zone', radius: 2, duration: 3, dps: 6, slow: 0.5, status: 'acid' }, { pos: { x: 0, y: 0, z: 0 }, dir: { x: 0, y: 0, z: 1 } });
    run(0.5);
    expect(p.ch.tags.has('acid')).toBe(false);
    dash();
    run(0.2);
    expect(p.ch.tags.has('acid')).toBe(true);
  });
});

describe('live caps', () => {
  it('the oldest projectiles, rings and lobs go once more than the cap are alive', () => {
    const { p, fx, fire } = arena([]);
    fx.combat.transients.limits = () => ({ projectiles: 3, rings: 2, lobs: 1 });
    for (let i = 0; i < 5; i++) fire(p, { type: 'projectile', damage: 1, speed: 1, range: 50 }, { dir: { x: 0, y: 0, z: 1 }, pos: { x: i, y: 0, z: 0 } });
    for (let i = 0; i < 4; i++) fire(p, { type: 'ring', damage: 1, radius: 20, speed: 1 }, { pos: { x: i, y: 0, z: 0 } });
    for (let i = 0; i < 3; i++) fire(p, { type: 'lob', time: 5 }, { pos: { x: i, y: 0, z: 0 } });
    fx.combat.step(DT);
    const t = fx.combat.transients;
    expect([t.projectiles.length, t.rings.length, t.lobs.length]).toEqual([3, 2, 1]);
    expect(t.projectiles.map((q) => Math.round(q.x))).toEqual([2, 3, 4]); // the newest stay
    expect(t.rings.map((r) => r.x)).toEqual([2, 3]);
    expect(t.lobs[0]!.from.x).toBe(2);
  });

  it('no limits set = nothing dropped', () => {
    const { p, fx, fire } = arena([]);
    for (let i = 0; i < 40; i++) fire(p, { type: 'projectile', damage: 1, speed: 1, range: 50 });
    fx.combat.step(DT);
    expect(fx.combat.transients.projectiles).toHaveLength(40);
  });

  it('data caps are far above what the boss and the player fire today', () => {
    expect(CONTENT.config.liveCaps.projectiles).toBeGreaterThanOrEqual(100);
    expect(CONTENT.config.liveCaps.lobs).toBeGreaterThanOrEqual(40);
    expect(CONTENT.config.liveCaps.rings).toBeGreaterThanOrEqual(30);
  });
});
