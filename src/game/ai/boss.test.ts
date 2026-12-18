import { Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HealthComponent } from '../combat/HealthComponent';
import { stepCharacter } from '../combat/HitstopComponent';
import { PhysicsWorld } from '../physics/World';
import { RigidbodyComponent } from '../RigidbodyComponent';
import { CONTENT, DT, makeBody, makeCombat } from '../testkit';
import { attachBrain } from './brains';
import { phaseFor, pickPattern } from './boss';

const colossus = CONTENT.bosses.get('colony_colossus')!;
const ctx = { content: () => CONTENT };

/** The player at the origin and the Colony Colossus `dist` m away, summons hosted like main.ts does. */
function arena(dist: number) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const player = makeBody(world, new Vector3(0, 0, 0), undefined, fx);
  const def = CONTENT.characters.get(colossus.character)!;
  const boss = makeBody(world, new Vector3(dist, 0, 0), def, fx);
  attachBrain(boss.input, boss.ch, def, fx.combat, ctx);
  const adds: ReturnType<typeof makeBody>[] = [];
  fx.combat.summoner = (who, x, z) => {
    const add = makeBody(world, new Vector3(x, 0, z), CONTENT.characters.get(who)!, fx);
    adds.push(add);
    return add.ch;
  };
  const bodies = () => [player, boss, ...adds];
  const run = (s: number) => {
    for (let i = 0; i < Math.round(s / DT); i++) {
      for (const b of bodies()) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const seen: string[] = [];
  const log: string[] = [];
  boss.ch.events.on('actionStart', (e) => seen.push(e.id));
  for (const e of ['bossStart', 'bossHp', 'bossPhase', 'bossDead'] as const) boss.ch.events.on(e, () => log.push(e));
  return { player, boss, adds, run, seen, log, health: boss.ch.get(HealthComponent) };
}

describe('colony colossus data', () => {
  it('loads, its character is wired to it and every pattern slot is on the character', () => {
    expect(colossus.phases.map((p) => p.id)).toEqual(['smash', 'shatter']);
    const ch = CONTENT.characters.get(colossus.character)!;
    for (const p of colossus.phases) for (const pat of p.patterns) expect(Object.keys(ch.slots)).toContain(pat.slot);
    expect(colossus.phases[1]!.enter).toBe('dash');
  });
});

describe('pattern + phase picking', () => {
  const p1 = colossus.phases[0]!;
  it('only offers patterns whose range fits the distance', () => {
    expect(pickPattern(p1, 1, 0)!.slot).toBe('secondary'); // stomp: too close for the smash
    expect(pickPattern(p1, 10, 0.99)!.slot).toBe('primary');
    expect(pickPattern(p1, 20, 0)).toBeNull(); // out of every reach: it walks
  });
  it('weights the roll', () => {
    expect(pickPattern(p1, 4, 0)!.slot).toBe('primary'); // smash 3, stomp 2
    expect(pickPattern(p1, 4, 0.9)!.slot).toBe('secondary');
  });
  it('phases only advance', () => {
    expect(phaseFor(colossus, 1)).toBe(0);
    expect(phaseFor(colossus, 0.49)).toBe(1);
    expect(phaseFor(colossus, 0.9, 1)).toBe(1);
  });
});

/** The brain rolls its pattern with Math.random: pin it so the fight tests replay the same fight every run. */
function seedRandom(seed: number) {
  let a = seed;
  vi.spyOn(Math, 'random').mockImplementation(() => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  });
}

describe('the colossus fight', () => {
  beforeEach(() => seedRandom(1));
  afterEach(() => vi.restoreAllMocks());

  it('announces itself, waits a beat, then walks in and attacks', () => {
    const a = arena(12);
    a.run(0.1);
    expect(a.log).toEqual(['bossStart']);
    expect(a.seen).toEqual([]);
    a.run(8);
    expect(a.seen.length).toBeGreaterThan(0);
    expect(a.seen.every((id) => id.startsWith('colossus_'))).toBe(true);
  });

  it('reports hp to the boss bar', () => {
    const a = arena(12);
    a.run(0.1);
    a.health.damage(10, { source: a.player.ch, dir: { x: 1, z: 0 }, tags: [] });
    expect(a.log).toContain('bossHp');
  });

  it('under half hp it roars (invulnerable), then fights faster with its second set of attacks', () => {
    const a = arena(8);
    a.run(0.1);
    const speed = a.boss.rb.stats.moveSpeed;
    a.health.damage(a.health.maxHp * 0.55, { source: a.player.ch, dir: { x: 1, z: 0 }, tags: [] });
    a.run(0.2);
    expect(a.log).toContain('bossPhase');
    expect(a.seen).toContain('colossus_burst');
    expect(a.boss.ch.tags.has('invulnerable')).toBe(true);
    expect(a.boss.rb.stats.moveSpeed).toBeCloseTo(speed * 1.5);
    a.run(14); // the roar, then a few weighted rolls (seeded, so this is the same fight every run)
    expect(a.seen.some((id) => id === 'colossus_ram' || id === 'colossus_spray')).toBe(true);
  });

  it('wears the tag of its phase, so an attack can do more in a later one', () => {
    const a = arena(8);
    a.run(0.1);
    expect(a.boss.ch.tags.list().filter((t) => t.startsWith('phase_'))).toEqual(['phase_smash']);
    a.health.damage(a.health.maxHp * 0.55, { source: a.player.ch, dir: { x: 1, z: 0 }, tags: [] });
    a.run(0.2);
    expect(a.boss.ch.tags.list().filter((t) => t.startsWith('phase_'))).toEqual(['phase_shatter']);
  });

  it('the roar calls adds, and they die with the boss', () => {
    const a = arena(8);
    a.run(0.1);
    a.health.damage(a.health.maxHp * 0.55, { source: a.player.ch, dir: { x: 1, z: 0 }, tags: [] });
    a.run(2.2);
    expect(a.adds.length).toBeGreaterThan(0);
    expect(a.adds.every((b) => b.ch.get(HealthComponent).alive)).toBe(true);
    a.boss.ch.get(HealthComponent).damage(1e6, { source: a.player.ch, dir: { x: 1, z: 0 }, tags: [] });
    a.run(0.5);
    expect(a.log).toContain('bossDead');
    expect(a.adds.every((b) => !b.ch.get(HealthComponent).alive)).toBe(true);
  });

  it('keeps off the player before its attacks reach: it walks in from far away', () => {
    const a = arena(25);
    const d = () => a.boss.ch.get(RigidbodyComponent).position.distanceTo(a.player.ch.get(RigidbodyComponent).position);
    a.run(1.5);
    const before = d();
    a.run(2);
    expect(d()).toBeLessThan(before);
  });
});
