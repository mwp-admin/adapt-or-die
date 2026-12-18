import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { ActionController } from './actions';
import { Character, Component } from './character';
import { loadContent } from './content/loader';
import { readDataDir } from './content/readDataDir';
import { num } from './expr';
import { Registry } from './registry';
import { SkillAction } from './skill';

const content = loadContent(readDataDir('data')).content!;
const DT = 1 / 60;

/** Stand-in for ivy's Mover/Rigidbody: plain fields, changed only through scope overrides. */
class FakeBody extends Component {
  steer = 1;
  gravityScale = 1;
  face = 'move';
  velocity = { up: 0, forward: 0 };
}

function setup() {
  const reg = new Registry();
  const spawned: { type: string; tags: string[]; at: number; damage?: number }[] = [];
  const ch = new Character('player');
  const body = ch.add(new FakeBody());
  const ac = ch.add(new ActionController());
  reg.registerTag<number>('steer', { start: (c) => c.scope.override(body, { steer: c.data }) });
  reg.registerTag<number>('gravity', { start: (c) => c.scope.override(body, { gravityScale: c.data }) });
  reg.registerTag<string>('face', { start: (c) => c.scope.override(body, { face: c.data }) });
  reg.registerTag('velocity', {
    schema: z.strictObject({ up: z.number().optional(), down: z.number().optional(), forward: z.number().optional(), hold: z.boolean().optional(), exitSpeed: z.union([z.number(), z.literal('moveSpeed')]).optional() }),
    start: (c) => {
      if (c.data.up !== undefined) body.velocity.up = c.data.up;
    },
  });
  reg.registerTag<{ fill: number }>('charge', {
    update: (c, dt) => {
      c.vars.charge = Math.min(1, (c.vars.charge ?? 0) + dt / c.data.fill);
    },
  });
  let time = 0;
  const spawn = (def: { type: string; damage?: unknown }, ctx: { tags: string[]; vars: object }) =>
    spawned.push({ type: def.type, tags: ctx.tags, at: Math.round(time * 1000) / 1000, damage: def.damage === undefined ? undefined : num(def.damage as number, ctx.vars) });
  const run = (skill: string) => {
    const a = new SkillAction(content.skills.get(skill)!, ch, { registry: reg, spawn });
    expect(ac.tryStart(a)).toBe(true);
    return a;
  };
  const tick = (seconds: number) => {
    for (let t = 0; t < seconds - 1e-9; t += DT) {
      time += DT;
      ch.update(DT);
    }
  };
  return { ch, body, ac, run, tick, spawned };
}

describe('SkillAction', () => {
  it('swing_1 runs windup → strike → recover → follow, spawns the swing in strike, and restores everything', () => {
    const { ch, body, ac, run, tick, spawned } = setup();
    const states: string[] = [];
    ch.events.on('stateStart', (e) => states.push(e.state));
    const a = run('swing_1');
    expect(body.steer).toBe(0); // attacks root the cell (playtest)
    expect(body.face).toBe('aim');
    expect(ch.tags.has('primary')).toBe(true);
    expect(a.interruptible).toBe(false);
    tick(0.1);
    expect(a.state!.name).toBe('strike');
    expect(spawned.filter((s) => s.type === 'swing')).toEqual([{ type: 'swing', tags: ['swing', 'primary', 'melee'], at: 0.083, damage: 14 }]);
    expect(spawned.filter((s) => s.type === 'sfx')).toHaveLength(1); // the whoosh
    tick(0.1);
    expect(a.state!.name).toBe('recover');
    expect(a.interruptible).toBe(false);
    tick(0.16);
    expect(a.state!.name).toBe('follow');
    expect(a.interruptible).toBe(true);
    tick(0.3);
    expect(ac.current).toBeNull();
    expect(states).toEqual(['windup', 'strike', 'recover', 'follow']);
    expect(body).toMatchObject({ steer: 1, face: 'move', gravityScale: 1 });
    expect(ch.tags.list()).toEqual([]);
    expect(ch.overrides.size).toBe(0);
  });

  it('interrupting mid-state restores overrides and tags (End always runs)', () => {
    const { ch, body, ac, run, tick } = setup();
    run('dash');
    expect(ch.tags.has('invulnerable')).toBe(true);
    expect(body.gravityScale).toBe(0);
    tick(0.05);
    ac.forceEnd('death');
    expect(ch.tags.has('invulnerable')).toBe(false);
    expect(ch.tags.has('dash')).toBe(false);
    expect(body).toMatchObject({ steer: 1, face: 'move', gravityScale: 1 });
    expect(ch.overrides.size).toBe(0);
  });

  it('jump: releasing early ends the rise (variable height), even if released during launch', () => {
    const { ac, run, tick, body, ch } = setup();
    ch.tags.add('grounded');
    const a = run('jump');
    expect(body.velocity.up).toBe(11);
    a.signal('release');
    tick(0.05);
    expect(a.state!.name).toBe('rise');
    tick(DT);
    expect(ac.current).toBeNull();
  });

  it('jump: holding keeps the rise (with reduced gravity) up to its cap', () => {
    const { run, tick, body, ch } = setup();
    ch.tags.add('grounded');
    const a = run('jump');
    tick(0.1);
    expect(a.state!.name).toBe('rise');
    expect(body.gravityScale).toBe(0.55);
  });

  it('requires: jump needs grounded', () => {
    const { ch } = setup();
    const a = new SkillAction(content.skills.get('jump')!, ch, { registry: new Registry() });
    expect(a.canStart()).toBe(false);
    ch.tags.add('grounded');
    expect(a.canStart()).toBe(true);
  });

  it('charged_slam: charge writes vars.charge, release ends it, fall ends on landed, impact scales by charge', () => {
    const { ch, run, tick, spawned, ac } = setup();
    const a = run('charged_slam');
    tick(0.3);
    expect(a.vars.charge).toBeCloseTo(0.5, 1);
    a.signal('release');
    tick(DT);
    expect(a.state!.name).toBe('fall');
    tick(0.5);
    expect(a.state!.name).toBe('fall');
    ch.events.emit('landed', { fallHeight: 3 });
    tick(DT);
    expect(a.state!.name).toBe('impact');
    const wave = spawned.find((s) => s.type === 'shockwave')!;
    expect(wave.damage).toBeCloseTo(20 + 30 * a.vars.charge!, 5);
    tick(0.3);
    expect(ac.current).toBeNull();
  });

  it('spear_charge_thrust: the charge sets the thrust count (2 * (1 + floor(4 * charge))), the last thrust is the heavy one', () => {
    const swings = (hold: number) => {
      const { run, tick, spawned } = setup();
      const a = run('spear_charge_thrust');
      tick(hold);
      a.signal('release');
      tick(DT);
      tick(1.2);
      expect(a.done).toBe(true);
      return { swings: spawned.filter((s) => s.type === 'swing').length, damage: spawned.filter((s) => s.type === 'swing').map((s) => s.damage), at: spawned.filter((s) => s.type === 'swing').map((s) => s.at) };
    };
    const quick = swings(0.2); // charge 0.22 -> 2 thrusts
    expect(quick.swings).toBe(2);
    expect(quick.damage).toEqual([10, 16]); // the last one is the heavy one
    const mid = swings(0.7); // charge 0.64 -> 6 thrusts
    expect(mid.swings).toBe(6);
    expect(mid.damage).toEqual([10, 10, 10, 10, 10, 16]);
    const full = swings(1.3);
    expect(full.swings).toBe(10);
    expect(full.damage).toEqual([...Array(9).fill(10), 16]);
    expect(full.at[9]! - full.at[0]!).toBeCloseTo(0.6, 1); // 4 ticks (0.067 s) apart
  });
  it('charged_slam: a fall that starts on the ground exits at once instead of waiting for `landed`', () => {
    const { ch, run, tick, ac } = setup();
    const a = run('charged_slam');
    tick(0.3);
    ch.tags.add('grounded');
    a.signal('release');
    tick(DT);
    expect(a.state!.name).toBe('fall');
    tick(DT);
    expect(a.state!.name).toBe('impact');
    tick(0.5);
    expect(ac.current).toBeNull();
  });

  it('effects with `at` spawn that far into the state (spin at 0.15 s)', () => {
    const { run, tick, spawned } = setup();
    run('spin');
    tick(0.05);
    expect(spawned).toEqual([]);
    tick(0.06); // the whoosh leads the hit by a hair
    expect(spawned.map((s) => s.type)).toEqual(['sfx']);
    tick(0.06);
    expect(spawned.map((s) => s.type)).toEqual(['sfx', 'swing']);
  });

  it('duration is always a cap: fall without landing still ends', () => {
    const { run, tick, ac } = setup();
    run('air_slam');
    tick(2.5);
    expect(ac.current).toBeNull();
  });

  it('bad tag data fails loudly with skill, state and tag', () => {
    const { ch } = setup();
    const reg = new Registry();
    reg.registerTag('velocity', { schema: z.strictObject({ up: z.number() }) });
    const a = new SkillAction(content.skills.get('swing_1')!, ch, { registry: reg, spawn: () => {} });
    expect(() => a.start()).toThrow(/skill swing_1 › state windup › tag velocity/);
  });
});

describe('onInterrupt (a cut-short charge)', () => {
  const other = (s: ReturnType<typeof setup>) =>
    new SkillAction({ id: 'other', tags: [], priority: 5, cooldown: 0, states: [{ name: 'go', duration: 1 }] }, s.ch, { registry: new Registry() });
  const projectiles = (s: ReturnType<typeof setup>) => s.spawned.filter((e) => e.type === 'projectile');

  it('bow_charged_arrow drawn 0.5 s then cut by another action looses one arrow at the charge reached', () => {
    const s = setup();
    s.run('bow_charged_arrow');
    s.tick(0.5);
    expect(projectiles(s)).toHaveLength(0);
    expect(s.ac.tryStart(other(s), { force: true })).toBe(true);
    const arrows = projectiles(s);
    expect(arrows).toHaveLength(1);
    expect(arrows[0]!.damage).toBeCloseTo(7 + 33 * 0.5, 0);
  });

  it('a release is not an interrupt: the arrow comes once, from the loose state', () => {
    const s = setup();
    const a = s.run('bow_charged_arrow');
    s.tick(0.5);
    a.signal('release');
    s.tick(1);
    expect(projectiles(s)).toHaveLength(1);
  });

  it('a forced end, a death and a charge that never opens a fire state loose nothing', () => {
    const s = setup();
    s.run('bow_charged_arrow');
    s.tick(0.5);
    s.ac.forceEnd('interrupted');
    expect(projectiles(s)).toHaveLength(0);
    s.run('bow_charged_arrow');
    s.tick(0.5);
    s.ch.tags.add('dead');
    s.ac.tryStart(other(s), { force: true });
    expect(projectiles(s)).toHaveLength(0);
  });

  it('spear_charge_thrust cut during the charge throws nothing', () => {
    const s = setup();
    s.run('spear_charge_thrust');
    s.tick(0.8);
    s.ac.tryStart(other(s), { force: true });
    expect(s.spawned.filter((e) => e.type === 'swing')).toHaveLength(0);
  });
});
