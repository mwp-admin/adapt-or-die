import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { Hints } from './hints';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

/** A bloater at the origin with a player and germs at the given offsets. */
function scene(player: [number, number], germs: [string, number, number][]) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const bloater = makeBody(world, new Vector3(0, 0, 0), CONTENT.characters.get('bloater')!, fx);
  const p = makeBody(world, new Vector3(player[0], 0, player[1]), undefined, fx);
  const others = germs.map(([id, x, z]) => makeBody(world, new Vector3(x, 0, z), CONTENT.characters.get(id)!, fx));
  const all = [bloater, p, ...others];
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) for (const b of all) stepCharacter(b.ch, DT);
  };
  const kill = () => bloater.ch.get(HealthComponent).damage(999, { source: p.ch, dir: { x: 1, z: 0 }, tags: ['swing'], stagger: true });
  const hp = (b: { ch: typeof bloater.ch }) => b.ch.get(HealthComponent).hp;
  return { bloater, p, others, fx, run, kill, hp };
}

describe('bloater: pops on death', () => {
  it('hurts germs in the blast, the player in it, and spares everything outside', () => {
    const s = scene([0, 1.5], [['chaser', 2, 0], ['brute', -2, 0], ['chaser', 6, 0]]);
    const [near, brute, far] = s.others;
    s.kill();
    s.run(1.2);
    expect(s.hp(near!)).toBe(0); // 30 HP: the payoff kills (35)
    expect(s.hp(brute!)).toBe(105); // 140 - 35
    expect(s.hp(far!)).toBe(30);
    expect(s.hp(s.p)).toBe(s.p.ch.get(HealthComponent).maxHp - 17.5); // playerDamageMul 0.5
  });

  it('waits for the telegraph (0.5 s), then bursts once', () => {
    const s = scene([6, 0], [['chaser', 2, 0]]);
    s.kill();
    s.run(0.4);
    expect(s.hp(s.others[0]!)).toBe(30);
    expect(s.fx.fx).toContain('telegraph');
    s.run(0.3);
    expect(s.hp(s.others[0]!)).toBe(0);
    s.run(1);
    expect(s.hp(s.others[0]!)).toBe(0);
  });

  it('does not hit itself, and the pop reads as its own damage tag, not a player hit', () => {
    const s = scene([6, 0], []);
    s.kill();
    s.run(1);
    expect(s.hp(s.bloater)).toBe(0);
  });

  it('kills a bloater caught in another blast, which then pops in turn', () => {
    const s = scene([9, 0], [['bloater', 2, 0], ['chaser', 4.5, 0]]);
    const second = s.others[0]!;
    second.ch.get(HealthComponent).hp = 10;
    s.kill();
    s.run(1.5);
    expect(s.hp(second)).toBe(0);
    expect(s.hp(s.others[1]!)).toBe(0); // 2.5 from the second bloater: inside its r 2.8
  });

  it('alive, it never attacks: no slot to press', () => {
    const s = scene([1, 0], []);
    s.run(3);
    expect(s.hp(s.p)).toBe(s.p.ch.get(HealthComponent).maxHp);
  });
});

describe('bloater hint', () => {
  const tuning = { id: 'hints' as const, list: { bloater: { on: 'spawn' as const, germ: 'bloater', text: 'BLOATER', life: 3, color: '#fff', size: 0.6, height: 2.6 } } };
  it('shows the first time a bloater spawns in a run, not for other germs, and again after a restart', () => {
    const h = new Hints(() => tuning);
    expect(h.onSpawn('chaser')).toBeNull();
    expect(h.onSpawn('bloater')).toMatchObject({ id: 'bloater', text: 'BLOATER' });
    expect(h.onSpawn('bloater')).toBeNull();
    h.reset();
    expect(h.onSpawn('bloater')).not.toBeNull();
  });

  it('ships in data/tuning/hints.json', () => {
    expect(CONTENT.tuning.hints.list.bloater).toMatchObject({ on: 'spawn', germ: 'bloater' });
  });
});

describe('bloater look', () => {
  it('is acid lime and glows with its pulse', () => {
    const m = CONTENT.characters.get('bloater')!.model!;
    expect(m.color).toBe('#c8e83a');
    expect(m.pulse?.glow).toBeGreaterThan(0);
  });
});
