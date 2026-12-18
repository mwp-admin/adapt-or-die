import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, type EffectDef, makeEffectContext, type SpawnEffect } from '../../core';
import type { GameEvent } from '../../core';
import { StatusComponent } from '../effects/status';
import { stepCharacter } from './HitstopComponent';
import { HealthComponent } from './HealthComponent';
import { box, PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';

/** A player at the origin facing +Z with germs around it; every event the player's bus sees is recorded. */
function arena(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const events: { type: string; ev: GameEvent }[] = [];
  p.ch.events.on('*', (type, ev) => events.push({ type, ev: ev as GameEvent }));
  const of = (type: string) => events.filter((e) => e.type === type).map((e) => e.ev);
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  /** Spawn an effect as a proc would: tagged `proc` + `test`, depth 1, ancestry [test]. */
  const fire = (def: EffectDef, origin?: { pos?: { x: number; y: number; z: number }; dir?: { x: number; y: number; z: number }; target?: Character }) => {
    const spawn: SpawnEffect = (d, c) => p.registry.effects.get(d.type)!.spawn(c, d);
    const init = { ch: p.ch, action: null, vars: {}, baseTags: ['proc', 'test'], depth: 1, chain: ['test'], origin };
    spawn(def, makeEffectContext(init, def, spawn));
  };
  fx.combat.walls = () => world.boxes;
  return { p, targets, fx, run, fire, world, events, of };
}

describe('impact', () => {
  it('a lob landing emits impact with the effect tags, depth, chain and the landing point, before its onGround children', () => {
    const { fire, run, of, events } = arena([[0, 8]]);
    fire({ type: 'lob', tags: ['acid'], time: 0.5, range: 12, onGround: [{ type: 'zone', duration: 1 }] });
    run(0.3);
    expect(of('impact')).toHaveLength(0);
    run(0.4);
    const [ev] = of('impact');
    expect(of('impact')).toHaveLength(1);
    expect(ev!.tags).toEqual(expect.arrayContaining(['lob', 'acid', 'proc', 'test']));
    expect(ev!.depth).toBe(1);
    expect(ev!.chain).toEqual(['test']);
    expect(ev!.pos).toMatchObject({ x: 0, z: 8 });
    expect(events.map((e) => e.type)).toContain('impact');
  });

  it('a lob with no onGround still emits impact', () => {
    const { fire, run, of } = arena([]);
    fire({ type: 'lob', time: 0.3, range: 8 });
    run(0.5);
    expect(of('impact')).toHaveLength(1);
  });
});

describe('expire', () => {
  it('a shot that runs out of range emits expire where it ended, and runs onExpire there', () => {
    const { fire, run, of } = arena([]);
    fire({ type: 'projectile', tags: ['bolt'], speed: 10, range: 5, onExpire: [{ type: 'ring', radius: 2 }] });
    run(0.3);
    expect(of('expire')).toHaveLength(0);
    run(0.5);
    const [ev] = of('expire');
    expect(of('expire')).toHaveLength(1);
    expect(ev!.tags).toEqual(expect.arrayContaining(['projectile', 'bolt', 'proc', 'test']));
    expect(ev!.pos!.z).toBeCloseTo(5, 1);
    expect(ev!.pos!.y).toBeCloseTo(0);
  });

  it('a shot that hits a germ ends in a hit, not an expire (and onExpire does not run)', () => {
    const { fire, run, of, fx } = arena([[0, 4]]);
    fire({ type: 'projectile', damage: 5, speed: 10, range: 12, onExpire: [{ type: 'ring', radius: 2 }] });
    run(1.5);
    expect(of('hit')).toHaveLength(1);
    expect(of('expire')).toHaveLength(0);
    expect(fx.combat.transients.rings).toHaveLength(0);
  });

  it('a shot stopped by a wall expires at the wall face', () => {
    const { fire, run, of, world } = arena([]);
    world.add(box(0, 1.5, 6, 6, 3, 1));
    fire({ type: 'projectile', speed: 10, range: 12 });
    run(1);
    expect(of('expire')).toHaveLength(1);
    expect(of('expire')[0]!.pos!.z).toBeCloseTo(5.5, 3);
  });

  it('a piercing shot that flew through germs and ran out of range still expires once', () => {
    const { fire, run, of } = arena([[0, 3]]);
    fire({ type: 'projectile', damage: 1, speed: 10, range: 8, pierce: 99 });
    run(1.2);
    expect(of('hit')).toHaveLength(1);
    expect(of('expire')).toHaveLength(1);
  });

  it('a zone emits expire when it closes and runs onExpire at its centre; a shot dropped by the live cap does not', () => {
    const { fire, run, of, fx } = arena([]);
    fire({ type: 'zone', tags: ['pool'], duration: 0.5, radius: 2, onExpire: [{ type: 'ring', radius: 2 }] }, { pos: { x: 3, y: 0, z: 2 } });
    run(0.3);
    expect(of('expire')).toHaveLength(0);
    run(0.4);
    const [ev] = of('expire');
    expect(ev!.tags).toEqual(expect.arrayContaining(['zone', 'pool']));
    expect(ev!.pos).toMatchObject({ x: 3, z: 2 });
    expect(fx.combat.transients.rings).toHaveLength(1);
    expect(fx.combat.transients.rings[0]).toMatchObject({ x: 3, z: 2 });

    fx.combat.transients.limits = () => ({ projectiles: 1, rings: 9, lobs: 9 });
    fire({ type: 'projectile', speed: 1, range: 50 });
    fire({ type: 'projectile', speed: 1, range: 50 });
    run(0.1);
    expect(of('expire')).toHaveLength(1); // still just the zone
  });
});

describe('hop', () => {
  it('a chain shot emits hop for each jump, naming the germ it turns to', () => {
    const { fire, run, of, targets } = arena([[0, 4], [3, 6], [-3, 7]]);
    fire({ type: 'projectile', damage: 1, speed: 12, range: 14, chain: 2 });
    run(2);
    const hops = of('hop');
    expect(of('hit')).toHaveLength(3);
    expect(hops).toHaveLength(2);
    expect(hops[0]!.target).toBe(targets[1]!.ch);
    expect(hops[1]!.target).toBe(targets[2]!.ch);
    expect(hops[0]!.tags).toEqual(expect.arrayContaining(['projectile', 'proc', 'test']));
  });

  it('no germ to hop to: no hop', () => {
    const { fire, run, of } = arena([[0, 4]]);
    fire({ type: 'projectile', damage: 1, speed: 12, range: 14, chain: 2 });
    run(1);
    expect(of('hop')).toHaveLength(0);
  });
});

describe('apply + status source tags', () => {
  it('a status emits apply once when it starts (not on a refresh) with the effect tags and the status name', () => {
    const { fire, run, of, targets } = arena([[0, 3]]);
    const germ = targets[0]!;
    fire({ type: 'status', tags: ['venom'], status: 'poison', duration: 2, dps: 2 }, { target: germ.ch });
    fire({ type: 'status', tags: ['venom'], status: 'poison', duration: 2, dps: 2 }, { target: germ.ch });
    run(0.1);
    const evs = of('apply');
    expect(evs).toHaveLength(1);
    expect(evs[0]!.tags).toEqual(expect.arrayContaining(['status', 'venom', 'proc', 'test', 'poison']));
    expect(evs[0]!.target).toBe(germ.ch);
    expect(evs[0]!.depth).toBe(1);
    expect(evs[0]!.chain).toEqual(['test']);
  });

  it('a zone applies its status once to whoever walks in, not every tick', () => {
    const { fire, run, of } = arena([[0, 3]]);
    fire({ type: 'zone', tags: ['pool'], status: 'acid', duration: 2, radius: 2, dps: 1 }, { pos: { x: 0, y: 0, z: 3 } });
    run(1);
    const evs = of('apply');
    expect(evs).toHaveLength(1);
    expect(evs[0]!.tags).toEqual(expect.arrayContaining(['zone', 'pool', 'acid']));
  });

  it('a DoT kill carries the applying effect tags, so a rule can say "killed by my acid"; it is still a fresh depth-0 kill', () => {
    const { fire, run, of, targets } = arena([[0, 3]]);
    const germ = targets[0]!;
    germ.ch.get(HealthComponent).hp = 1;
    fire({ type: 'status', tags: ['venom'], status: 'poison', duration: 2, dps: 10 }, { target: germ.ch });
    run(1);
    const [kill] = of('kill');
    expect(kill!.tags).toEqual(expect.arrayContaining(['status', 'dot', 'poison', 'venom', 'proc', 'test']));
    expect(kill!.depth).toBeUndefined();
    expect(kill!.chain).toBeUndefined();
  });

  it('a status applied with no source (old call) emits nothing and keeps the old kill tags', () => {
    const { p, run, of, targets } = arena([[0, 3]]);
    const germ = targets[0]!;
    germ.ch.get(HealthComponent).hp = 1;
    germ.ch.add(new StatusComponent()).apply('poison', 2, 10, p.ch);
    run(1);
    expect(of('apply')).toHaveLength(0);
    expect(of('kill')[0]!.tags).toEqual(['status', 'dot', 'poison']);
  });
});
