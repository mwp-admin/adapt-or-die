// Rolled adaptations (tuning/gen.json): every roll is valid data, and every trigger x payload
// pair and every boost does something in the real runtime (more germ damage than without it).
import { Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rollAdaptation } from '../core/adapt/generate';
import type { AdaptationDef } from '../core';
import type { GenDef } from '../core/content/schema';
import { HealthComponent } from './combat/HealthComponent';
import { stepCharacter } from './combat/HitstopComponent';
import { PhysicsWorld } from './physics/World';
import { CONTENT, DT, makeBody, makeCombat } from './testkit';

afterEach(() => vi.restoreAllMocks());

const GEN = CONTENT.tuning.gen;

/** Deterministic 0..1 stream. */
function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

/** Only this trigger + payload (or boost), never risky. */
function only(parts: Partial<Pick<GenDef, 'triggers' | 'payloads' | 'boosts'>>, procShare: number): GenDef {
  return { ...GEN, ...parts, procShare, riskyChance: 0 };
}

let n = 0;
function install(def: AdaptationDef): string {
  CONTENT.adaptations.set(def.id, def);
  return def.id;
}

/** Germ HP lost while the player does `drive`, with `grant` owned (or nothing). */
function damageDealt(grant: string | null, drive: (a: ReturnType<typeof arena>) => void, layout = PROCS): number {
  const a = arena(layout);
  if (grant) a.p.ad.grant(grant);
  const before = a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
  drive(a);
  a.run(1.5);
  const after = a.targets.reduce((s, t) => s + Math.max(0, t.ch.get(HealthComponent).hp), 0);
  // where they ended up too, so a knockback change shows
  const moved = a.targets.reduce((s, t) => s + Math.hypot(t.rb.position.x, t.rb.position.z), 0);
  if (grant) a.p.ad.revoke(grant);
  return before - after + (layout === PROCS ? 0 : moved);
}

/** Procs: one germ in swing range with low HP (so swings kill it), the rest spread around. */
const PROCS = { low: true, at: [[0, 1.6], [1.2, -2.4], [-1.2, -2.4], [0, 5], [3, -1]] }; // behind the player: the swings (140-180 degrees, 2.8-3.2 m) never reach them, a 3 m blast does
/** Boosts: tough germs, one ahead, one just outside the swing's arc, one just outside its reach, one just outside a ring. */
const BOOSTS = { low: false, at: [[0, 1.6], [1.87, -0.33], [0, 3.7], [0, 7.3]] };

function arena(layout = PROCS) {
  const world = new PhysicsWorld();
  const fx = makeCombat();
  const p = makeBody(world, new Vector3(), undefined, fx);
  const chaser = CONTENT.characters.get('chaser')!;
  // One in swing range (low HP, so swings kill it), the rest spread around.
  const targets = layout.at.map(([x, z]) => makeBody(world, new Vector3(x, 0, z), chaser, fx));
  if (layout.low) targets[0]!.ch.get(HealthComponent).hp = 10;
  else for (const t of targets) t.ch.get(HealthComponent).hp = 500; // nobody dies, so extra damage shows
  p.input.setAim(p.v2(0, 1));
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      for (const b of [p, ...targets]) stepCharacter(b.ch, DT);
      fx.combat.step(DT);
    }
  };
  const tap = (button: 'primary' | 'dash') => {
    p.input.press(button);
    run(0.1);
    p.input.release(button);
    run(button === 'primary' ? 0.3 : 0.5); // inside the combo window
  };
  run(0.3); // land first, so primary is a swing and not an air slam
  return { p, targets, run, tap };
}

const DRIVE: Record<string, (a: ReturnType<typeof arena>) => void> = {
  hit: (a) => [1, 2, 3].forEach(() => a.tap('primary')),
  swing: (a) => [1, 2, 3].forEach(() => a.tap('primary')),
  shot_hit: (a) => [1, 2, 3].forEach(() => a.tap('primary')), // the ranged twins of hit / swing fire on the same primary events
  shoot: (a) => [1, 2, 3].forEach(() => a.tap('primary')),
  finisher: (a) => [1, 2, 3].forEach(() => a.tap('primary')),
  kill: (a) => [1, 2, 3].forEach(() => a.tap('primary')),
  dash: (a) => a.tap('dash'),
  hurt: (a) => a.p.ch.get(HealthComponent).damage(5, { source: null, dir: { x: 0, z: 1 }, tags: ['bite'] }),
  pulse: (a) => a.run(3.5),
  eat: (a) => a.p.ch.events.emit('eat', { tags: ['dna'], amount: 1 }),
};

describe('rolling', () => {
  it('2000 rolls are all valid adaptations with a name and a description', () => {
    const rand = seeded(7);
    const names = new Set<string>();
    for (let i = 0; i < 2000; i++) {
      const { def } = rollAdaptation(GEN, `rolled_${i}`, rand);
      expect(def.name.length).toBeGreaterThan(0);
      expect(def.desc).not.toMatch(/\{\w+\}/); // every placeholder filled
      expect(def.rarity).toBe('common');
      if (def.risk === 'risky') expect(def.negative?.length).toBeGreaterThan(0);
      else expect(def.negative).toBeUndefined();
      names.add(def.name);
    }
    expect(names.size).toBeGreaterThan(60);
  });

  it('allowRisky: false never rolls a risky one; avoid skips sigs on the table', () => {
    const rand = seeded(3);
    const seen = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const r = rollAdaptation(GEN, `rolled_${i}`, rand, { allowRisky: false, avoid: seen });
      expect(r.def.risk).toBe('safe');
      expect(seen.has(r.sig)).toBe(false);
      seen.add(r.sig);
    }
  });

  it('a risky roll is stronger than the same safe roll and carries a drawback rule', () => {
    const g = only({ triggers: [GEN.triggers.find((t) => t.id === 'dash')!], payloads: [GEN.payloads.find((p) => p.id === 'burst')!] }, 1);
    const safe = rollAdaptation({ ...g, roll: [1, 1] }, 'rolled_a', () => 0.99).def;
    const risky = rollAdaptation({ ...g, roll: [1, 1], riskyChance: 1 }, 'rolled_b', () => 0.5).def;
    const dmg = (d: AdaptationDef) => ((d.rules[0] as unknown as { proc: { spawn: { damage: number } } }).proc.spawn.damage);
    expect(risky.risk).toBe('risky');
    expect(dmg(risky)).toBeGreaterThan(dmg(safe));
    expect(risky.rules.length).toBe(2);
  });
});

describe('every trigger x payload does damage in the world', () => {
  for (const trigger of GEN.triggers) {
    for (const payload of GEN.payloads) {
      it(`${trigger.id} -> ${payload.id}`, () => {
        vi.spyOn(Math, 'random').mockReturnValue(0); // every chance roll succeeds
        const id = install(rollAdaptation(only({ triggers: [trigger], payloads: [payload] }, 1), `rolled_t${n++}`, seeded(n)).def);
        const drive = DRIVE[trigger.id]!;
        expect(damageDealt(id, drive)).toBeGreaterThan(damageDealt(null, drive));
      });
    }
  }
});

describe('every boost changes the game', () => {
  // Boosts need something to boost: swings for swing boosts, a dash ring / spores for proc and projectile ones.
  const helper: Record<string, string> = {};
  for (const boost of GEN.boosts) {
    it(boost.id, () => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const id = install(rollAdaptation({ ...only({ boosts: [boost] }, 0), roll: [1, 1] }, `rolled_b${n++}`, seeded(n)).def);
      const needs = boost.match.includes('swing') ? null : boost.match.includes('projectile') ? 'spores' : 'ring';
      if (needs && !helper[needs]) {
        const g = only({ triggers: [GEN.triggers.find((t) => t.id === 'swing')!], payloads: [GEN.payloads.find((p) => p.id === needs)!] }, 1);
        // chance-based trigger so the chance boost has something to lift
        helper[needs] = install(rollAdaptation({ ...g, roll: [1, 1] }, `rolled_h${n++}`, () => 0.5).def);
      }
      const drive = (a: ReturnType<typeof arena>) => {
        if (needs) a.p.ad.grant(helper[needs]!);
        a.tap('primary');
        a.tap('primary');
      };
      const isChance = boost.stat === 'chance';
      if (isChance) {
        // the boosted chance has to win a roll the base chance loses
        vi.spyOn(Math, 'random').mockReturnValue(0.32);
      }
      expect(damageDealt(id, drive, BOOSTS)).not.toBe(damageDealt(null, drive, BOOSTS));
    });
  }
});

describe('every drawback bites', () => {
  /** Player HP lost (and germ HP lost) while driving, with the risky roll owned. */
  function run(drawbackId: string, trigger: string, drive: (a: ReturnType<typeof arena>) => void) {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const drawback = GEN.drawbacks.find((d) => d.id === drawbackId)!;
    const g = { ...only({ triggers: [GEN.triggers.find((t) => t.id === trigger)!], payloads: [GEN.payloads.find((p) => p.id === 'burst')!], boosts: GEN.boosts }, 1), drawbacks: [drawback], riskyChance: 1 };
    const { def } = rollAdaptation(g, `rolled_d${n++}`, () => 0.5);
    expect(def.risk).toBe('risky');
    const id = install(def);
    const a = arena(BOOSTS);
    const hp = () => a.p.ch.get(HealthComponent).hp;
    const germs = () => a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
    const [hp0, germs0] = [hp(), germs()];
    a.p.ad.grant(id);
    drive(a);
    a.run(1);
    return { lostHp: hp0 - hp(), dealt: germs0 - germs() };
  }

  it('trigger_cost: each proc costs 1 HP, and does not loop', () => {
    const r = run('trigger_cost', 'dash', (a) => a.tap('dash'));
    expect(r.lostHp).toBe(1);
  });
  it('hurt_more: getting hit costs 3 extra HP, once', () => {
    // a small hit: the test player must survive it to pay the drawback
    const hit = (a: ReturnType<typeof arena>) => a.p.ch.get(HealthComponent).damage(1, { source: null, dir: { x: 0, z: 1 }, tags: ['bite'] });
    const base = (() => { const a = arena(BOOSTS); const h0 = a.p.ch.get(HealthComponent).hp; hit(a); a.run(1); return h0 - a.p.ch.get(HealthComponent).hp; })();
    expect(run('hurt_more', 'dash', hit).lostHp).toBe(base + 3);
  });
  it('dash_cost: each dash costs 2 HP', () => {
    expect(run('dash_cost', 'finisher', (a) => a.tap('dash')).lostHp).toBe(2);
  });
  it('weak_swings: swings deal less damage', () => {
    const swing = (a: ReturnType<typeof arena>) => { a.tap('primary'); a.tap('primary'); };
    const withDrawback = run('weak_swings', 'dash', swing).dealt;
    const a = arena(BOOSTS);
    const before = a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
    swing(a);
    a.run(1);
    const plain = before - a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
    expect(withDrawback).toBeLessThan(plain);
  });
});

describe('rarity, level and chains in the runtime', () => {
  const dashRing = (rarity: 'common' | 'uncommon' | 'rare' | 'legendary', id: string) => {
    const g = only({ triggers: [GEN.triggers.find((t) => t.id === 'dash')!], payloads: [GEN.payloads.find((p) => p.id === 'burst')!] }, 1);
    return install(rollAdaptation({ ...g, roll: [1, 1] }, id, () => 0.5, { rarity }).def);
  };
  const chances = (rarity: Parameters<typeof dashRing>[0], levels: number) => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const id = dashRing(rarity, `rolled_c${n++}`);
    const a = arena(BOOSTS);
    const seen: number[] = [];
    a.p.ch.events.on('procRoll', (r) => r.adaptation === id && seen.push(r.chance));
    for (let i = 0; i < levels; i++) a.p.ad.grant(id);
    a.tap('dash');
    return seen[0]!;
  };

  it('the trigger chance is the rarity chance, +10% a level, 100% at most (the rule own chance is not used)', () => {
    expect(chances('common', 1)).toBeCloseTo(0.25);
    expect(chances('uncommon', 1)).toBeCloseTo(0.4);
    expect(chances('rare', 1)).toBeCloseTo(0.6);
    expect(chances('legendary', 1)).toBeCloseTo(1);
    expect(chances('common', 4)).toBeCloseTo(0.55);
    expect(chances('rare', 9)).toBeCloseTo(1);
  });

  it('a Legendary always fires and a Common mostly does not (seeded rolls over 200 dashes)', () => {
    const fires = (rarity: Parameters<typeof dashRing>[0]) => {
      const g = only({ triggers: [GEN.triggers.find((t) => t.id === 'finisher')!], payloads: [GEN.payloads.find((p) => p.id === 'burst')!] }, 1);
      const id = install(rollAdaptation({ ...g, roll: [1, 1] }, `rolled_f${n++}`, () => 0.5, { rarity }).def);
      const a = arena(BOOSTS);
      let ok = 0;
      a.p.ch.events.on('procRoll', (r) => r.adaptation === id && r.ok && ok++);
      a.p.ad.grant(id);
      const rand = seeded(4);
      vi.spyOn(Math, 'random').mockImplementation(rand);
      for (let i = 0; i < 200; i++) a.p.ch.events.emit('finisher', { skill: 'x', tags: ['finisher'] });
      return ok;
    };
    expect(fires('legendary')).toBe(200);
    const common = fires('common');
    expect(common).toBeGreaterThan(30);
    expect(common).toBeLessThan(80);
  });

  it('a higher rarity and a higher level hit harder, and the level has no cap', () => {
    const dmg = (rarity: Parameters<typeof dashRing>[0], levels: number) => {
      vi.spyOn(Math, 'random').mockReturnValue(0);
      const id = dashRing(rarity, `rolled_p${n++}`);
      const a = arena(BOOSTS);
      for (let i = 0; i < levels; i++) a.p.ad.grant(id);
      const before = a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
      a.tap('dash');
      a.run(1);
      return before - a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
    };
    expect(dmg('uncommon', 1)).toBeGreaterThan(dmg('common', 1));
    expect(dmg('legendary', 1)).toBeGreaterThan(dmg('rare', 1));
    expect(dmg('common', 5)).toBeGreaterThan(dmg('common', 2));
    expect(dmg('common', 40)).toBeGreaterThan(dmg('common', 20));
  });

  it('a chain fires when the upgrade it hangs on triggers, and not on its own', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const base = dashRing('common', `rolled_b${n++}`);
    const chain = install(rollAdaptation(GEN, `rolled_ch${n++}`, () => 0.5, { rarity: 'common', after: CONTENT.adaptations.get(base)! }).def);
    const lone = arena(BOOSTS);
    const loneRolls: string[] = [];
    lone.p.ch.events.on('procRoll', (r) => r.ok && loneRolls.push(r.adaptation));
    lone.p.ad.grant(chain);
    lone.tap('dash');
    expect(loneRolls).toEqual([]); // without the upgrade it hangs on, nothing happens
    const a = arena(BOOSTS);
    const rolls: string[] = [];
    a.p.ch.events.on('procRoll', (r) => r.ok && rolls.push(r.adaptation));
    a.p.ad.grant(chain);
    a.p.ad.grant(base);
    a.tap('dash');
    expect(rolls).toContain(base);
    expect(rolls).toContain(chain);
    expect(CONTENT.adaptations.get(chain)!.desc).toContain('triggers');
  });

  it('a boost grows with every level, uncapped', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const boost = GEN.boosts.find((b) => b.id === 'heavy_swings')!;
    const id = install(rollAdaptation({ ...only({ boosts: [boost] }, 0), roll: [1, 1] }, `rolled_g${n++}`, seeded(2)).def);
    const dmg = (levels: number) => {
      const a = arena(BOOSTS);
      for (let i = 0; i < levels; i++) a.p.ad.grant(id);
      const before = a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
      a.tap('primary');
      a.run(1);
      return before - a.targets.reduce((s, t) => s + t.ch.get(HealthComponent).hp, 0);
    };
    expect(dmg(3)).toBeGreaterThan(dmg(1));
    expect(dmg(30)).toBeGreaterThan(dmg(10));
  });
});
