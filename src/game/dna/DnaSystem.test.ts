import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { Character } from '../../core';
import { DnaSystem, type DnaTuning, dropOnDeath } from './DnaSystem';

const tuning: DnaTuning = { ...CONTENT.tuning.dna, magnetRadius: 5, magnetSpeed: 10, pickupRadius: 0.5, offer: { choices: 3, maxRisky: 1 } };
const at = { x: 0, y: 0, z: 0 };
const all = [...CONTENT.adaptations.values()];

function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

describe('DnaSystem pouch', () => {
  it('DNA is a currency: add fills the pouch, no bar and no level-ups', () => {
    const d = new DnaSystem(() => tuning);
    d.add(5);
    d.add(40);
    expect([d.balance, d.collected]).toEqual([45, 45]);
  });

  it('spend takes the price and returns true, or takes nothing and returns false when short', () => {
    const d = new DnaSystem(() => tuning);
    d.add(10);
    expect(d.canAfford(10)).toBe(true);
    expect(d.spend(4)).toBe(true);
    expect(d.balance).toBe(6);
    expect(d.spend(7)).toBe(false);
    expect(d.balance).toBe(6);
    expect(d.canAfford(7)).toBe(false);
    expect(d.collected).toBe(10); // spending does not undo what was collected
  });

  it('reset empties the pouch and the floor (a run that ends at home or in death keeps nothing)', () => {
    const d = new DnaSystem(() => tuning);
    d.add(12);
    d.drop({ x: 1, y: 0, z: 0 }, 3);
    d.reset();
    expect([d.balance, d.collected, d.drops.length]).toEqual([0, 0, 0]);
  });

  it('a chain leg keeps the pouch: only the orbs on the floor are left behind (what main.ts resetLeg does)', () => {
    const d = new DnaSystem(() => tuning);
    d.add(12);
    d.drop({ x: 1, y: 0, z: 0 }, 3);
    d.drops.length = 0;
    expect(d.balance).toBe(12);
  });
});

describe('DnaSystem drops', () => {
  it('a drop outside the magnet radius stays put', () => {
    const d = new DnaSystem(() => tuning);
    d.drop({ x: 9, y: 0, z: 0 }, 1);
    d.step(1, at);
    expect(d.drops[0]!.x).toBe(9);
  });

  it('a drop inside the magnet radius flies to the player and is collected', () => {
    const d = new DnaSystem(() => tuning);
    d.drop({ x: 4, y: 0, z: 0 }, 2);
    expect(d.step(0.1, at)).toBe(0);
    expect(d.drops[0]!.x).toBeCloseTo(3, 5);
    let got = 0;
    for (let i = 0; i < 30 && !got; i++) got = d.step(0.1, at);
    expect(got).toBe(2);
    expect(d.drops).toHaveLength(0);
    expect(d.balance).toBe(2);
  });

  it('never overshoots the player', () => {
    const d = new DnaSystem(() => ({ ...tuning, pickupRadius: 0 }));
    d.drop({ x: 1, y: 0, z: 0 }, 1);
    expect(d.step(1, at)).toBe(0);
    expect(d.drops[0]!.x).toBeCloseTo(0, 5);
    expect(d.step(1, at)).toBe(1);
  });

  it('zero-value drops are ignored', () => {
    const d = new DnaSystem(() => tuning);
    d.drop(at, 0);
    expect(d.drops).toHaveLength(0);
  });
});

describe('DnaSystem offer', () => {
  it('offers `choices` distinct adaptations with at most maxRisky risky', () => {
    for (let seed = 1; seed < 40; seed++) {
      const d = new DnaSystem(() => tuning, seeded(seed));
      const pick = d.offer(all, []);
      expect(pick).toHaveLength(3);
      expect(new Set(pick.map((a) => a.id)).size).toBe(3);
      expect(pick.filter((a) => a.risk === 'risky').length).toBeLessThanOrEqual(1);
    }
  });

  it('maxRisky 0 never offers risky ones', () => {
    const d = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, maxRisky: 0 } }), seeded(3));
    for (let i = 0; i < 20; i++) expect(d.offer(all, []).every((a) => a.risk === 'safe')).toBe(true);
  });

  it('skips maxed adaptations, but offers owned ones that can still rank up', () => {
    const d = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, choices: 99 } }), seeded(5));
    const spore = CONTENT.adaptations.get('spore_shot')!;
    const lunge = CONTENT.adaptations.get('lunge')!;
    const ids = (owned: { id: string; rank: number }[]) => d.offer(all, owned).map((a) => a.id);
    expect(ids([{ id: 'spore_shot', rank: spore.maxRank - 1 }])).toContain('spore_shot');
    expect(ids([{ id: 'lunge', rank: lunge.maxRank }])).not.toContain('lunge');
  });

  it('never offers an adaptation with offered: false (lunge is switched off)', () => {
    const d = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, choices: 99 } }), seeded(5));
    expect(CONTENT.adaptations.get('lunge')!.offered).toBe(false);
    for (let i = 0; i < 10; i++) expect(d.offer(all, []).map((a) => a.id)).not.toContain('lunge');
  });

  it('always includes at least one unowned adaptation while any remain', () => {
    const safe = all.filter((a) => a.risk === 'safe' && a.maxRank > 1);
    const owned = safe.slice(0, -1).map((a) => ({ id: a.id, rank: 1 }));
    const have = new Set(owned.map((o) => o.id));
    for (let seed = 1; seed < 40; seed++) {
      const pick = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, maxRisky: 0 } }), seeded(seed)).offer(all, owned);
      expect(pick.some((a) => !have.has(a.id))).toBe(true);
    }
  });

  it('can offer fewer than `choices` when little is left', () => {
    const d = new DnaSystem(() => tuning, seeded(2));
    const owned = all.filter((a) => a.offered !== false).slice(1).map((a) => ({ id: a.id, rank: a.maxRank }));
    expect(d.offer(all, owned)).toHaveLength(1);
  });

  it('is varied across seeds', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 30; seed++) seen.add(new DnaSystem(() => tuning, seeded(seed)).offer(all, []).map((a) => a.id).sort().join());
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('dropOnDeath', () => {
  const germ = CONTENT.characters.get('chaser')!;
  it('a germ drops its dna value where it died; a player does not', () => {
    const d = new DnaSystem(() => tuning);
    const ch = new Character('chaser');
    dropOnDeath(d, ch, germ, () => ({ x: 3, y: 0, z: 4 }));
    ch.events.emit('death', { source: null });
    expect(d.drops).toEqual([{ x: 3, y: 0.4, z: 4, value: germ.dna, color: germ.model!.color }]);
    const me = new Character('player');
    dropOnDeath(d, me, CONTENT.characters.get('player')!, () => at);
    me.events.emit('death', { source: null });
    expect(d.drops).toHaveLength(1);
  });

  it('the unsubscribe stops it', () => {
    const d = new DnaSystem(() => tuning);
    const ch = new Character('chaser');
    dropOnDeath(d, ch, germ, () => at)();
    ch.events.emit('death', { source: null });
    expect(d.drops).toHaveLength(0);
  });
});

describe('offers ignore the germs', () => {
  it('what the germs were made of never changes the offer: same seed, same cards', () => {
    const offerAfter = (germs: string[]) => {
      const d = new DnaSystem(() => tuning, seeded(5));
      for (const g of germs) {
        const def = CONTENT.characters.get(g)!;
        const ch = new Character(g);
        dropOnDeath(d, ch, def, () => at);
        ch.events.emit('death', { source: null });
      }
      d.step(0.016, at);
      return d.offer(all, []).map((a) => a.id);
    };
    const none = offerAfter([]);
    expect(offerAfter(['shelled', 'shelled', 'shelled'])).toEqual(none);
    expect(offerAfter(['spitter', 'brute', 'lobber', 'bloater'])).toEqual(none);
  });
});
