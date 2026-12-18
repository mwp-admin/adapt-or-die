// The Gym perk in a run: each perk changes the one stat it names, by the number in its data, and taking it off puts the knight back.
import { describe, expect, it } from 'vitest';
import { SlotController } from '../core';
import { perkBonuses, type PerkDef } from '../meta';
import { loadMeta } from '../meta/loader';
import { readDataDir } from '../core/content/readDataDir';
import { HealthComponent } from './combat/HealthComponent';
import { DnaSystem } from './dna/DnaSystem';
import { applyBonuses, type PerkRig } from './perks';
import { CONTENT, DT, makeBody } from './testkit';

const meta = loadMeta(readDataDir('data/meta')).meta!;
const perk = (id: string): PerkDef => meta.perks.get(id)!;

function rig() {
  const t = makeBody();
  const health = t.ch.get(HealthComponent);
  const slots = t.ch.get(SlotController);
  const dna = new DnaSystem(() => CONTENT.tuning.dna);
  const r: PerkRig = { health, stats: t.rb.stats, slots, dna, base: { maxHp: health.maxHp, moveSpeed: t.rb.stats.moveSpeed } };
  const give = (id?: string) => applyBonuses(r, perkBonuses(id ? perk(id) : undefined));
  return { t, health, slots, dna, give, base: r.base };
}

/** Frames (s) from a primary press until the swing is over. */
function swingSeconds(id?: string): number {
  const { t, give } = rig();
  give(id);
  t.run(0.1);
  t.input.tap('primary');
  let n = 0;
  t.run(DT);
  while (t.ac.current && n < 600) {
    t.run(DT);
    n++;
  }
  return n * DT;
}

describe('Gym perks in a run', () => {
  it('no perk: every number is the plain one', () => {
    const { health, slots, dna, give, base, t } = rig();
    give();
    expect(health.maxHp).toBe(base.maxHp);
    expect(health.takenMul).toBe(1);
    expect(t.rb.stats.moveSpeed).toBe(base.moveSpeed);
    expect(slots.attackSpeed).toBe(1);
    expect(dna.gainMul).toBe(1);
  });

  it('Vitality +30 max HP, Swift +15% move speed', () => {
    const { health, give, base, t } = rig();
    give('vitality');
    expect(health.maxHp).toBe(base.maxHp + 30);
    give('swift');
    expect(health.maxHp).toBe(base.maxHp);
    expect(t.rb.stats.moveSpeed).toBeCloseTo(base.moveSpeed * 1.15);
    give();
    expect(t.rb.stats.moveSpeed).toBe(base.moveSpeed);
  });

  it('Thick Membrane: -20% damage taken, but self damage (a drawback) is not cut', () => {
    const { health, give, t } = rig();
    give('thick_membrane');
    const hit = (tags: string[]) => {
      t.run(1); // the last hit's i-frames are over
      health.hp = health.maxHp;
      health.damage(10, { source: t.ch, tags } as never);
      return health.maxHp - health.hp;
    };
    expect(hit(['melee'])).toBeCloseTo(8);
    expect(hit(['self'])).toBeCloseTo(10);
    give();
    expect(hit(['melee'])).toBeCloseTo(10);
  });

  it('Metabolism: +25% DNA from pickups, the remainder carries over', () => {
    const { dna, give } = rig();
    give('metabolism');
    const pick = (n: number) => {
      dna.drop({ x: 0, y: 0, z: 0 }, n);
      return dna.step(DT, { x: 0, y: 0, z: 0 });
    };
    expect([pick(1), pick(1), pick(1), pick(1)]).toEqual([1, 1, 1, 2]); // 1.25, 2.5, 3.75, 5 in total
    expect(dna.balance).toBe(5);
    give();
    expect(pick(4)).toBe(4);
  });

  it('Haste: a swing ends sooner (+15% attack speed)', () => {
    const plain = swingSeconds();
    const hasty = swingSeconds('haste');
    expect(plain).toBeGreaterThan(0.2);
    expect(hasty).toBeLessThan(plain * 0.92);
    expect(hasty).toBeGreaterThan(plain * 0.8);
  });

  it('Cilia: two dashes back to back, the third waits; a charge returns one cooldown after it was spent', () => {
    const cd = CONTENT.skills.get('dash')!.cooldown as number;
    const dashes = (extra: boolean) => {
      const { t, give } = rig();
      give(extra ? 'cilia' : undefined);
      t.run(0.1);
      const out: number[] = [];
      for (let i = 0; i < 3; i++) {
        t.input.tap('dash');
        t.run(0.5);
        out.push(t.count('dash'));
      }
      return { out, t };
    };
    expect(dashes(false).out).toEqual([1, 1, 1]);
    const { out, t } = dashes(true);
    expect(out).toEqual([1, 2, 2]);
    t.run(cd); // the first charge is back
    t.input.tap('dash');
    t.run(0.5);
    expect(t.count('dash')).toBe(3);
  });

  it('the plain dash keeps its single cooldown after a perk is taken off', () => {
    const { t, give, slots } = rig();
    give('cilia');
    give();
    t.run(0.1);
    t.input.tap('dash');
    t.run(0.3);
    expect(slots.cooldownLeft('dash')).toBeGreaterThan(CONTENT.skills.get('dash')!.cooldown as number - 0.6);
  });
});
