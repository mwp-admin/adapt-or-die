// One test per shipped adaptation: grant it through the real runtime and assert what it does to the world.
// (Data that validates but no-ops is the bug class this file guards.)
import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Button } from './input/Input';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

afterEach(() => vi.restoreAllMocks());

/** The player at `at`, aiming +z, with germs placed on the floor. Every body and the combat world step together. */
function arena(germs: [number, number][], grants: [string, number][] = [], at = new Vector3()) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, at, undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  const targets = germs.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  for (const [id, rank] of grants) for (let i = 0; i < rank; i++) p.ad.grant(id);
  p.input.setAim(p.v2(0, 1));
  const run = (seconds: number, each?: () => void) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      each?.();
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const hp = (b: { ch: typeof p.ch }) => b.ch.get(HealthComponent).hp;
  const tap = (button: Button, after = 0.1) => {
    p.input.press(button);
    run(after);
    p.input.release(button);
  };
  return { p, targets, fx, run, hp, tap };
}

/** Every proc roll succeeds. */
const alwaysProc = () => vi.spyOn(Math, 'random').mockReturnValue(0);

/** The most projectiles that were in flight at once during `seconds`. */
function peakProjectiles(a: ReturnType<typeof arena>, seconds: number): number {
  let peak = 0;
  a.run(seconds, () => (peak = Math.max(peak, a.fx.combat.transients.projectiles.length)));
  return peak;
}

describe('spore_shot (proc)', () => {
  it('a primary cast fires a spore that damages the germ ahead', () => {
    alwaysProc();
    const a = arena([[0, 6]], [['spore_shot', 1]]);
    const start = a.hp(a.targets[0]!);
    a.run(0.1);
    a.tap('primary');
    a.run(1);
    expect(a.hp(a.targets[0]!)).toBeLessThanOrEqual(start - 6);
  });

  it('nothing fires without the adaptation', () => {
    alwaysProc();
    const a = arena([[0, 6]]);
    a.run(0.1);
    a.tap('primary');
    expect(peakProjectiles(a, 1)).toBe(0);
  });
});

describe('mitosis (mod): projectiles split, +1 per rank', () => {
  const shots = (rank: number) => {
    alwaysProc();
    const a = arena([], [['spore_shot', 1], ...(rank ? [['mitosis', rank] as [string, number]] : [])]);
    a.run(0.1);
    a.tap('primary');
    return peakProjectiles(a, 0.3);
  };
  it('one spore alone, two at rank 1, four at rank 3', () => {
    expect(shots(0)).toBe(1);
    expect(shots(1)).toBe(2);
    expect(shots(3)).toBe(4);
  });
});

describe('synapse (mod): projectiles chain to more germs', () => {
  const second = (synapse: boolean) => {
    alwaysProc();
    const a = arena([[0, 4], [3, 4]], [['spore_shot', 1], ...(synapse ? [['synapse', 1] as [string, number]] : [])]);
    a.run(0.1);
    a.tap('primary');
    a.run(1.5);
    return { first: a.hp(a.targets[0]!), second: a.hp(a.targets[1]!) };
  };
  it('jumps to the next germ; without it the second germ is untouched', () => {
    expect(second(false).second).toBe(30);
    const chained = second(true);
    expect(chained.first).toBeLessThan(30);
    expect(chained.second).toBeLessThan(30);
  });
});

describe('cytokine_storm (risky mod): chances double, every proc costs 1 HP', () => {
  it('doubles the spore chance and charges the owner a hit point per proc', () => {
    alwaysProc();
    const a = arena([], [['spore_shot', 1], ['cytokine_storm', 1]]);
    const rolls: number[] = [];
    a.p.ch.events.on('procRoll', (r) => r.adaptation === 'spore_shot' && rolls.push(r.chance));
    const full = a.hp(a.p);
    a.run(0.1);
    a.tap('primary');
    a.run(0.3);
    expect(rolls[0]).toBeCloseTo(0.5, 5); // Common, level 1 is 25%
    expect(a.hp(a.p)).toBe(full - 1);
  });

  it('without it the spore costs nothing', () => {
    alwaysProc();
    const a = arena([], [['spore_shot', 1]]);
    const full = a.hp(a.p);
    a.run(0.1);
    a.tap('primary');
    a.run(0.3);
    expect(a.hp(a.p)).toBe(full);
  });
});

describe('infection (proc)', () => {
  it('a primary hit infects the germ, and it takes damage over time', () => {
    alwaysProc();
    const a = arena([[0, 1.5]], [['infection', 1]]);
    a.run(0.1);
    a.tap('primary', 0.3);
    expect(a.targets[0]!.ch.tags.has('infected')).toBe(true);
    const before = a.hp(a.targets[0]!);
    a.run(1.2);
    expect(a.hp(a.targets[0]!)).toBeLessThan(before);
  });

  it('an infected germ that dies spreads it to the nearest germ', () => {
    alwaysProc();
    const a = arena([[0, 1.5], [4, 1.5]], [['infection', 1]]);
    a.run(0.1);
    a.tap('primary', 0.3);
    const [first, other] = a.targets;
    expect(other!.ch.tags.has('infected')).toBe(false);
    first!.ch.get(HealthComponent).hp = 1; // the next hit kills it
    a.run(0.6);
    a.tap('primary', 0.3);
    expect(first!.ch.get(HealthComponent).alive).toBe(false);
    a.run(1);
    expect(other!.ch.tags.has('infected')).toBe(true);
  });

  it('a germ that dies of the infection itself also spreads it', () => {
    alwaysProc();
    const a = arena([[0, 1.5], [4, 1.5]], [['infection', 1]]);
    a.run(0.1);
    a.tap('primary', 0.3);
    const [first, other] = a.targets;
    a.run(0.8); // the swing is over; only the infection is left
    first!.ch.get(HealthComponent).hp = 1; // its next tick kills it
    a.run(1);
    expect(first!.ch.get(HealthComponent).alive).toBe(false);
    expect(other!.ch.tags.has('infected')).toBe(true);
  });

  it('plain germs are not infected without the adaptation', () => {
    const a = arena([[0, 1.5]]);
    a.run(0.1);
    a.tap('primary', 0.3);
    expect(a.targets[0]!.ch.tags.has('infected')).toBe(false);
  });
});

describe('shockwave_rings (proc)', () => {
  const dashed = (rank: number, germs: [number, number][]) => {
    alwaysProc();
    const a = arena(germs, rank ? [['shockwave_rings', rank]] : []);
    a.run(0.1);
    a.p.input.tap('dash');
    a.run(2);
    return a;
  };
  it('a dash sends a ring that hits germs in its radius and spares the far ones', () => {
    const a = dashed(1, [[3, 0], [12, 0]]);
    expect(a.hp(a.targets[0]!)).toBe(30 - 8);
    expect(a.hp(a.targets[1]!)).toBe(30);
  });

  it('nothing happens on a dash without it', () => {
    const a = dashed(0, [[3, 0]]);
    expect(a.hp(a.targets[0]!)).toBe(30);
  });

  it('rank 3 sends three rings, so a germ in range is hit three times', () => {
    const a = dashed(3, [[3, 0]]);
    expect(a.hp(a.targets[0]!)).toBeLessThan(30 - 8 * 2);
  });
});

describe('charged_slam (rewrite)', () => {
  const slam = (rank: number, germ: [number, number]) => {
    const a = arena([germ], rank ? [['charged_slam', rank]] : [], new Vector3(0, 6, 0));
    a.run(0.1);
    a.p.input.press('primary');
    a.run(0.5); // charge ~0.3 at 0.6/s
    const charging = a.p.ac.current?.id;
    a.p.input.release('primary');
    a.run(2.5);
    return { a, charging, hp: a.hp(a.targets[0]!) };
  };

  it('holding primary in the air charges the slam, and releasing lands it on a germ below', () => {
    const r = slam(1, [0, 2]);
    expect(r.charging).toBe('charged_slam');
    expect(r.hp).toBeLessThan(30);
    expect(r.a.fx.vfx).toContain('shockwave');
  });

  it('without the adaptation, holding primary in the air does not start it', () => {
    const r = slam(0, [0, 2]);
    expect(r.charging).not.toBe('charged_slam');
  });

  it('rank 2 widens the slam: a germ just outside the rank 1 radius is only hit at rank 2', () => {
    expect(slam(1, [4.6, 0]).hp).toBe(30);
    expect(slam(2, [4.6, 0]).hp).toBeLessThan(30);
  });
});
