import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { StatusComponent } from './effects/status';
import { PhysicsWorld } from './physics/World';
import { Run } from './run';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

function setup() {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const g = makeBody(world, new Vector3(0, 0, 1.5), CONTENT.characters.get('chaser')!, fx);
  let resets = 0;
  const run = new Run(p.ch, () => resets++);
  const step = (s: number) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      stepCharacter(p.ch, DT);
      run.step(DT);
    }
  };
  const kill = () =>
    p.ch.get(HealthComponent).damage(1e6, { source: g.ch, dir: { x: 0, z: 1 }, tags: [] });
  return { p, g, run, step, kill, resets: () => resets };
}

describe('Run', () => {
  it('counts time and kills only while playing', () => {
    const { run, step, kill } = setup();
    step(1);
    run.countKill();
    expect(run.time).toBeCloseTo(1, 1);
    expect(run.kills).toBe(1);
    kill();
    step(1);
    run.countKill();
    expect(run.dead).toBe(true);
    expect(run.time).toBeCloseTo(1, 1);
    expect(run.kills).toBe(1);
  });

  it('the death screen waits for the die skill to finish', () => {
    const { run, step, kill } = setup();
    let shown = 0;
    run.onDeath(() => shown++);
    kill();
    expect(run.dead).toBe(true);
    expect(shown).toBe(0);
    step(0.5);
    expect(shown).toBe(1);
  });

  it('restart revives: HP, tags, no adaptations, can die again', () => {
    const { p, run, step, kill, resets } = setup();
    p.ad.grant('mitosis');
    kill();
    step(0.5);
    expect(p.ch.tags.has('dead')).toBe(true);
    let restarted = 0;
    run.onRestarted(() => restarted++);
    run.restart();
    expect(resets()).toBe(1);
    expect(restarted).toBe(1);
    expect(run.state).toBe('playing');
    expect(run.time).toBe(0);
    const hp = p.ch.get(HealthComponent);
    expect(hp.hp).toBe(hp.maxHp);
    expect(p.ch.tags.has('dead')).toBe(false);
    expect(p.ad.owned()).toEqual([]);
    // dying again plays the whole sequence again
    let shown = 0;
    run.onDeath(() => shown++);
    kill();
    step(0.5);
    expect(run.dead).toBe(true);
    expect(shown).toBe(1);
  });

  it('restart mid-fight cancels the running action and statuses', () => {
    const { p, run, step } = setup();
    p.cast('swing_1');
    step(0.05);
    expect(p.ac.current).not.toBeNull();
    p.ch.add(new StatusComponent()).apply('infected', 5, 1, null);
    expect(p.ch.tags.has('infected')).toBe(true);
    run.restart();
    expect(p.ac.current).toBeNull();
    expect(p.ch.tags.has('infected')).toBe(false);
  });

  it('a win stops the clock, counts nothing more, and a later death does not turn it into a loss', () => {
    const { run, step, kill } = setup();
    step(1);
    let wins = 0;
    run.onWin(() => wins++);
    run.chambers = 3;
    run.win();
    run.win(); // once
    expect(run.state).toBe('won');
    expect(run.over).toBe(true);
    expect(run.dead).toBe(false);
    expect(wins).toBe(1);
    step(1);
    run.countKill();
    expect(run.time).toBeCloseTo(1, 1);
    expect(run.kills).toBe(0);
    kill();
    step(0.5);
    expect(run.state).toBe('won');
    run.restart();
    expect(run.state).toBe('playing');
    expect(run.chambers).toBe(0);
    expect(run.over).toBe(false);
  });

  it('a death first means a win cannot happen', () => {
    const { run, step, kill } = setup();
    kill();
    step(0.5);
    run.win();
    expect(run.state).toBe('dead');
  });
});
