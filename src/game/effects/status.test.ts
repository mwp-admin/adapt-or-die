import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { type Character, type EffectDef, makeEffectContext, type SpawnEffect } from '../../core';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { MoverComponent } from '../MoverComponent';
import { STATUS_TICK, StatusComponent } from './status';

function setup() {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const germ = makeBody(world, new Vector3(0, 0, 3), CONTENT.characters.get('chaser')!, fx);
  const spawn: SpawnEffect = (def, ctx) => player.registry.effects.get(def.type)!.spawn(ctx, def);
  /** Spawn an effect owned by the player, like a proc does. */
  const fire = (def: EffectDef, target?: Character) => {
    const init = { ch: player.ch, action: null, vars: { rank: 2 }, baseTags: ['proc', 'test'], depth: 1, origin: { target } };
    spawn(def, makeEffectContext(init, def, spawn));
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) for (const b of [player, germ]) stepCharacter(b.ch, DT);
  };
  const hp = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
  return { player, germ, fire, run, hp };
}

describe('status', () => {
  it('tags the target, deals dps in ticks, then expires and removes the tag', () => {
    const { germ, player, fire, run, hp } = setup();
    fire({ type: 'status', status: 'infected', duration: 2, dps: [3, 6] }, germ.ch);
    expect(germ.ch.tags.has('infected')).toBe(true);
    expect(player.ch.tags.has('infected')).toBe(false);
    const start = hp(germ);
    run(1.01);
    expect(start - hp(germ)).toBeCloseTo(6, 5); // rank 2: 6 dps for 1s
    run(2);
    expect(germ.ch.tags.has('infected')).toBe(false);
    expect(start - hp(germ)).toBeLessThanOrEqual(12.001); // 2s of 6 dps, no more after expiry
  });

  it('a silent status tags its ticks `silent` (no floating number), a plain one does not', () => {
    const { germ, player, run } = setup();
    const seen: (readonly string[])[] = [];
    germ.ch.events.on('damaged', (e) => seen.push(e.tags));
    const comp = germ.ch.add(new StatusComponent());
    comp.apply('acid', 1, 6, player.ch, 1, true);
    comp.apply('infected', 1, 6, player.ch);
    run(STATUS_TICK + 0.05);
    expect(seen.find((t) => t.includes('acid'))).toContain('silent');
    expect(seen.find((t) => t.includes('infected'))).not.toContain('silent');
  });

  it('refreshes instead of stacking, keeping the stronger dps', () => {
    const { germ, fire, run, hp } = setup();
    fire({ type: 'status', status: 'infected', duration: 1, dps: 3 }, germ.ch);
    fire({ type: 'status', status: 'infected', duration: 1, dps: 6 }, germ.ch);
    const start = hp(germ);
    run(2);
    expect(start - hp(germ)).toBeCloseTo(6, 5); // one copy, 6 dps for 1s
    expect(germ.ch.get(StatusComponent).has('infected')).toBe(false);
  });

  it('does not stagger the victim', () => {
    const { germ, fire, run } = setup();
    fire({ type: 'status', status: 'infected', duration: 1, dps: 3 }, germ.ch);
    run(STATUS_TICK + 0.1);
    expect(germ.ch.tags.has('staggered')).toBe(false);
    expect(germ.ac.current?.id ?? '').not.toMatch(/stagger|hurt/);
  });

  it('puts the status on the owner when there is no target, and not on the dead', () => {
    const { player, germ, fire } = setup();
    fire({ type: 'status', status: 'burning', duration: 1 });
    expect(player.ch.tags.has('burning')).toBe(true);
    germ.ch.get(HealthComponent).damage(999, { source: null, dir: { x: 0, z: 0 }, tags: [] });
    fire({ type: 'status', status: 'infected', duration: 1 }, germ.ch);
    expect(germ.ch.tags.has('infected')).toBe(false);
  });

  it('a status kill reports the killer and removes the tag', () => {
    const { germ, fire, run, hp } = setup();
    const kills: unknown[] = [];
    germ.ch.events.on('death', (e) => kills.push(e));
    fire({ type: 'status', status: 'infected', duration: 60, dps: 1000 }, germ.ch);
    run(STATUS_TICK + 0.1);
    expect(hp(germ)).toBe(0);
    expect(kills).toHaveLength(1);
    expect(germ.ch.tags.has('infected')).toBe(false);
  });
});

describe('damageSelf', () => {
  it('hurts the owner without staggering, even at 0 damage tags', () => {
    const { player, fire, hp } = setup();
    const before = hp(player);
    fire({ type: 'damageSelf', tags: ['drawback'], damage: 1 });
    expect(hp(player)).toBe(before - 1);
    expect(player.ac.current?.id ?? '').not.toMatch(/stagger|hurt/);
  });
});

/** A player and germs standing where asked, in one combat world that knows the statuses' data. */
function field(germs: [number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, -6), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const bodies = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  const spawn: SpawnEffect = (def, ctx) => player.registry.effects.get(def.type)!.spawn(ctx, def);
  /** the player's `status` effect (data defaults) lands on `who` */
  const hit = (status: string, who: { ch: Character }, extra: Partial<EffectDef> = {}, depth = 1) => {
    const def: EffectDef = { type: 'status', status, ...extra };
    spawn(def, makeEffectContext({ ch: player.ch, action: null, vars: { rank: 1 }, baseTags: ['proc', 'test'], depth, origin: { target: who.ch } }, def, spawn));
  };
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [player, ...bodies]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const hpOf = (b: { ch: Character }) => b.ch.get(HealthComponent).hp;
  const applies: { tags: readonly string[]; depth?: number; target: Character }[] = [];
  player.ch.events.on('apply', (e) => applies.push(e as never));
  const speed = (b: { ch: Character }) => b.ch.get(MoverComponent).speedMul;
  return { player, bodies, hit, run, hpOf, applies, speed, comp: (b: { ch: Character }) => b.ch.get(StatusComponent) };
}

describe('statuses as data (data/tuning/statuses.json)', () => {
  const S = CONTENT.tuning.statuses.statuses;

  it('lists Frozen, Electrocuted, Poisoned and Ablaze, each readable by a particle recipe that exists', () => {
    expect(Object.keys(S).sort()).toEqual(['ablaze', 'electrocuted', 'frozen', 'poisoned']);
    for (const [id, d] of Object.entries(S)) expect(CONTENT.tuning.particles.recipes[d.look.recipe], `${id} look`).toBeDefined();
  });

  it('a status the data does not list stays a plain timed tag with the numbers the effect gives (infected, acid, lava)', () => {
    const f = field([[0, 0]]);
    f.hit('infected', f.bodies[0]!, { duration: 2, dps: 6 });
    expect(f.comp(f.bodies[0]!).names()).toEqual(['infected']);
    f.run(1.01);
    expect(f.hpOf(f.bodies[0]!)).toBeCloseTo(CONTENT.characters.get('chaser')!.stats.maxHp - 6, 5);
    expect(f.comp(f.bodies[0]!).stunned).toBe(false);
  });
});

describe('Poisoned: damage over time that stacks', () => {
  it('each application adds a stack: damage is dps x stacks, one copy, the duration refreshes', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    const dps = CONTENT.tuning.statuses.statuses.poisoned!.dps;
    f.hit('poisoned', g);
    f.hit('poisoned', g);
    f.hit('poisoned', g);
    expect(f.comp(g).stacksOf('poisoned')).toBe(3);
    expect(f.comp(g).names()).toEqual(['poisoned']);
    const start = f.hpOf(g);
    f.run(1.01);
    expect(start - f.hpOf(g)).toBeCloseTo(dps * 3, 5);
  });

  it('stacks have no cap', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    for (let i = 0; i < 40; i++) f.hit('poisoned', g);
    expect(f.comp(g).stacksOf('poisoned')).toBe(40);
  });

  it('lasts its data duration and then goes, tag and all', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    f.hit('poisoned', g);
    expect(g.ch.tags.has('poisoned')).toBe(true);
    f.run(CONTENT.tuning.statuses.statuses.poisoned!.duration + 0.2);
    expect(g.ch.tags.has('poisoned')).toBe(false);
    expect(f.comp(g).stacksOf('poisoned')).toBe(0);
  });

  it('emits `apply` on the first application only, with the status among its tags', () => {
    const f = field([[0, 0]]);
    f.hit('poisoned', f.bodies[0]!);
    f.hit('poisoned', f.bodies[0]!);
    expect(f.applies).toHaveLength(1);
    expect(f.applies[0]!.tags).toEqual(expect.arrayContaining(['proc', 'test', 'poisoned']));
    expect(f.applies[0]!.target).toBe(f.bodies[0]!.ch);
  });

  it('a poison kill reports the kill to the source, tagged with the status', () => {
    const f = field([[0, 0]]);
    const kills: (readonly string[])[] = [];
    f.player.ch.events.on('kill', (e) => kills.push((e as { tags: readonly string[] }).tags));
    f.hit('poisoned', f.bodies[0]!, { dps: 1000 });
    f.run(STATUS_TICK + 0.1);
    expect(kills).toHaveLength(1);
    expect(kills[0]).toEqual(expect.arrayContaining(['status', 'dot', 'poisoned']));
  });
});

describe('Frozen: slowed, then frozen solid', () => {
  const F = CONTENT.tuning.statuses.statuses.frozen!;

  it('the walk starts at the data slow and ramps down to nothing over the ramp time', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    f.hit('frozen', g);
    f.run(0.1);
    expect(f.speed(g)).toBeLessThan(1);
    expect(f.speed(g)).toBeCloseTo(F.slow!.from * (1 - 0.1 / F.slow!.ramp), 1);
    f.run(F.slow!.ramp / 2);
    const half = f.speed(g);
    expect(half).toBeLessThan(F.slow!.from * 0.6);
    expect(half).toBeGreaterThan(0.05);
    expect(f.comp(g).stunned).toBe(false);
    f.run(F.slow!.ramp / 2 + 0.2);
    expect(f.speed(g)).toBe(0);
  });

  it('frozen solid it is stunned: the tag, no walking, no casting', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    f.hit('frozen', g);
    f.run(F.slow!.ramp + 0.2);
    expect(g.ch.tags.has('stunned')).toBe(true);
    expect(f.comp(g).stunned).toBe(true);
    g.input.press('primary');
    f.run(0.3);
    expect(g.events).not.toContain('chaser_bite');
    expect(g.ac.current).toBeNull();
  });

  it('a hit repeated chills further: two applications freeze sooner than one', () => {
    const one = field([[0, 0]]);
    one.hit('frozen', one.bodies[0]!);
    one.run(1);
    const two = field([[0, 0]]);
    two.hit('frozen', two.bodies[0]!);
    two.hit('frozen', two.bodies[0]!);
    two.hit('frozen', two.bodies[0]!);
    two.run(1);
    expect(two.speed(two.bodies[0]!)).toBeLessThan(one.speed(one.bodies[0]!));
  });

  it('freezing cuts what the germ was doing', () => {
    const f = field([[0, 0.8]]);
    const g = f.bodies[0]!;
    f.player.ch.get(HealthComponent).hp = 9999;
    g.cast(CONTENT.characters.get('chaser')!.slots.primary!.tap![0]!);
    f.run(0.02);
    expect(g.ac.current).not.toBeNull();
    for (let i = 0; i < 14; i++) f.hit('frozen', g); // each application chills further: frozen solid at once
    f.run(0.1);
    expect(f.comp(g).stunned).toBe(true);
    expect(g.ac.current).toBeNull();
  });

  it('thaws when it ends: the walk, the tag and the cast come back', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    f.hit('frozen', g);
    f.run(F.duration + 0.3);
    expect(f.speed(g)).toBe(1);
    expect(g.ch.tags.has('frozen')).toBe(false);
    expect(g.ch.tags.has('stunned')).toBe(false);
  });
});

describe('Electrocuted: stun bursts, and the shock jumps to touching germs', () => {
  const E = CONTENT.tuning.statuses.statuses.electrocuted!;

  it('stuns in short bursts: stunned at the first burst, free between bursts, stunned again `every` s later', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    f.hit('electrocuted', g);
    f.run(0.05);
    expect(f.comp(g).stunned).toBe(true);
    f.run(E.stun!.length + 0.1);
    expect(f.comp(g).stunned).toBe(false);
    expect(g.ch.tags.has('electrocuted')).toBe(true);
    f.run(E.stun!.every - E.stun!.length - 0.1 + 0.1);
    expect(f.comp(g).stunned).toBe(true);
  });

  it('a stunned germ cannot cast, and a free one can', () => {
    const f = field([[0, 0.8]]);
    const g = f.bodies[0]!;
    f.hit('electrocuted', g);
    f.run(0.05);
    g.input.press('primary');
    f.run(0.1);
    expect(g.ac.current).toBeNull();
    g.input.release('primary');
    f.run(E.stun!.length + 0.1);
    expect(f.comp(g).stunned).toBe(false);
    g.input.press('primary');
    f.run(0.1);
    expect(g.ac.current).not.toBeNull();
  });

  it('jumps to a germ it touches, not to one across the room; `apply` fires for the jump one level deeper', () => {
    const f = field([[0, 0], [0.9, 0], [8, 0]]);
    const [a, near, far] = f.bodies as [typeof f.bodies[0], typeof f.bodies[0], typeof f.bodies[0]];
    f.hit('electrocuted', a, {}, 1);
    f.run(0.1);
    expect(near.ch.tags.has('electrocuted')).toBe(true);
    expect(far.ch.tags.has('electrocuted')).toBe(false);
    expect(f.applies.map((e) => [e.target, e.depth])).toEqual([[a.ch, 1], [near.ch, 2]]);
  });

  it('a chain of touching germs lights up one after the other, and it all dies out: two germs never keep each other shocked', () => {
    const f = field([[0, 0], [0.9, 0], [1.8, 0]]);
    f.hit('electrocuted', f.bodies[0]!);
    f.run(1.2);
    for (const b of f.bodies) expect(b.ch.tags.has('electrocuted')).toBe(true);
    f.run(E.duration + E.jump!.duration + 1);
    for (const b of f.bodies) expect(b.ch.tags.has('electrocuted'), 'out').toBe(false);
  });

  it('deals no damage by itself', () => {
    const f = field([[0, 0]]);
    const start = f.hpOf(f.bodies[0]!);
    f.hit('electrocuted', f.bodies[0]!);
    f.run(E.duration + 0.2);
    expect(f.hpOf(f.bodies[0]!)).toBe(start);
  });
});

describe('Ablaze: burning damage over time that spreads on death', () => {
  const A = CONTENT.tuning.statuses.statuses.ablaze!;

  it('burns for dps, then goes out', () => {
    const f = field([[0, 0]]);
    const g = f.bodies[0]!;
    const start = f.hpOf(g);
    f.hit('ablaze', g);
    f.run(1.01);
    expect(start - f.hpOf(g)).toBeCloseTo(A.dps, 5);
    f.run(A.duration + 0.2);
    expect(g.ch.tags.has('ablaze')).toBe(false);
    expect(start - f.hpOf(g)).toBeLessThanOrEqual(A.dps * A.duration + 0.001);
  });

  it('a burning germ that dies sets the germs near it alight, and not the ones far away', () => {
    const f = field([[0, 0], [1.4, 0], [9, 0]]);
    const [a, near, far] = f.bodies as [typeof f.bodies[0], typeof f.bodies[0], typeof f.bodies[0]];
    f.hit('ablaze', a);
    expect(near.ch.tags.has('ablaze')).toBe(false);
    a.ch.get(HealthComponent).damage(9999, { source: f.player.ch, dir: { x: 0, z: 0 }, tags: ['primary'] }); // killed by something else
    f.run(0.1);
    expect(near.ch.tags.has('ablaze')).toBe(true);
    expect(far.ch.tags.has('ablaze')).toBe(false);
  });

  it('the fire it spreads spreads on again when that germ dies: a line of germs burns down one by one', () => {
    const f = field([[0, 0], [1.4, 0], [4.4, 0]]); // a reaches b, b reaches c, a does not reach c
    const [a, b, c] = f.bodies as [typeof f.bodies[0], typeof f.bodies[0], typeof f.bodies[0]];
    f.hit('ablaze', a, { dps: 1000 });
    f.run(STATUS_TICK + 0.2);
    expect(a.ch.get(HealthComponent).alive).toBe(false);
    expect(b.ch.tags.has('ablaze')).toBe(true);
    expect(c.ch.tags.has('ablaze')).toBe(false);
    b.ch.get(HealthComponent).damage(9999, { source: f.player.ch, dir: { x: 0, z: 0 }, tags: [] });
    f.run(0.1);
    expect(c.ch.tags.has('ablaze')).toBe(true);
  });

  it('the germs it spreads to are an `apply` for the source one level deeper (chains can use it)', () => {
    const f = field([[0, 0], [1.4, 0]]);
    f.hit('ablaze', f.bodies[0]!, {}, 1);
    f.bodies[0]!.ch.get(HealthComponent).damage(9999, { source: f.player.ch, dir: { x: 0, z: 0 }, tags: [] });
    f.run(0.1);
    expect(f.applies.map((e) => e.depth)).toEqual([1, 2]);
    expect(f.applies[1]!.tags).toContain('ablaze');
  });
});
