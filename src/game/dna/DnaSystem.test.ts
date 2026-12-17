import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { Character } from '../../core';
import { rollAdaptation } from '../../core/adapt/generate';
import { DnaSystem, type DnaTuning, dropOnDeath } from './DnaSystem';

const tuning: DnaTuning = { ...CONTENT.tuning.dna, magnetRadius: 5, magnetSpeed: 10, pickupRadius: 0.5, firstPick: 4, growth: 2, offer: { choices: 3, maxRisky: 1, pause: true, fedLabel: 'fed by', afterDeath: 0.3 }, weightBoost: 4 };
const at = { x: 0, y: 0, z: 0 };
const all = [...CONTENT.adaptations.values()];

function seeded(seed = 1) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
}

describe('DnaSystem meter', () => {
  it('threshold grows by `growth` per pick; overflow carries over', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.threshold).toBe(4);
    d.add(5);
    expect([d.level, d.pending, d.dna, d.threshold]).toEqual([1, 1, 1, 8]);
    d.add(7);
    expect([d.level, d.pending, d.dna]).toEqual([2, 2, 0]);
  });

  it('one big pickup can earn several picks', () => {
    const d = new DnaSystem(() => tuning);
    d.add(4 + 8 + 3);
    expect([d.pending, d.level, d.dna]).toEqual([2, 2, 3]);
  });

  it('consume spends one pending pick', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.consume()).toBe(false);
    d.add(4);
    expect(d.consume()).toBe(true);
    expect(d.consume()).toBe(false);
  });

  it('dropPending: an unpicked offer leaves the count (taken matches the real list)', () => {
    const d = new DnaSystem(() => tuning);
    d.add(4 + 8);
    d.consume();
    expect([d.level, d.pending, d.taken]).toEqual([2, 1, 1]);
    d.dropPending();
    expect([d.level, d.pending, d.taken]).toEqual([1, 0, 1]);
  });

  it('reads tuning live (hot reload)', () => {
    let t = tuning;
    const d = new DnaSystem(() => t);
    t = { ...tuning, firstPick: 10 };
    expect(d.threshold).toBe(10);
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
    expect(d.dna).toBe(2);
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
    expect(d.drops).toEqual([{ x: 3, y: 0.4, z: 4, value: germ.dna, tags: germ.dnaTags, source: 'chaser', color: germ.model!.color }]);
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

describe('you become what you eat', () => {
  const eat = (d: DnaSystem, n: number, value: number, tags: string[], source: string) => {
    for (let i = 0; i < n; i++) d.drop(at, value, tags, source);
    d.step(0.016, at);
  };
  const byId = (id: string) => CONTENT.adaptations.get(id)!;

  it('eating a drop adds its value to every tag; reset clears the tally', () => {
    const d = new DnaSystem(() => tuning);
    eat(d, 2, 3, ['shockwave', 'dash'], 'shelled');
    eat(d, 1, 2, ['projectile'], 'spitter');
    expect([d.tally.get('shockwave'), d.tally.get('dash'), d.tally.get('projectile')]).toEqual([6, 6, 2]);
    expect(d.share('dash')).toBeCloseTo(6 / 14);
    d.reset();
    expect(d.tally.size).toBe(0);
    expect(d.weightOf(['dash'])).toBe(1);
  });

  it('drops that were never eaten (or have no tags) do not count', () => {
    const d = new DnaSystem(() => tuning);
    d.drop(at, 3, ['dash'], 'shelled');
    d.drop(at, 3);
    d.step(0.016, { x: 50, y: 0, z: 0 });
    expect(d.tally.size).toBe(0);
  });

  it('weight is 1 + share x weightBoost, summed over matching tags and capped at one full share', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.weightOf(['dash'])).toBe(1);
    eat(d, 1, 1, ['dash'], 'shelled');
    eat(d, 1, 1, ['projectile'], 'spitter');
    expect(d.weightOf(['dash'])).toBeCloseTo(1 + 0.5 * 4);
    expect(d.weightOf(['dash', 'projectile'])).toBeCloseTo(5);
    expect(d.weightOf(['dash', 'projectile', 'dash'])).toBeCloseTo(5);
    expect(d.weightOf(['slam'])).toBe(1);
    expect(new DnaSystem(() => ({ ...tuning, weightBoost: 0 })).weightOf(['dash'])).toBe(1);
  });

  it('the offer favours what you ate, and not at all before you ate anything', () => {
    const count = (d: DnaSystem, id: string) => {
      let n = 0;
      const rand = seeded(7);
      for (let i = 0; i < 400; i++) {
        const dd = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, choices: 1 } }), rand);
        for (const [t, v] of d.tally) dd.tally.set(t, v);
        if (dd.offer(all, []).some((a) => a.id === id)) n++;
      }
      return n;
    };
    const none = new DnaSystem(() => tuning);
    const fed = new DnaSystem(() => tuning);
    eat(fed, 3, 3, ['shockwave', 'dash'], 'shelled');
    const base = count(none, 'shockwave_rings');
    const boosted = count(fed, 'shockwave_rings');
    expect(boosted).toBeGreaterThan(base * 2);
    expect(count(fed, 'synapse')).toBeLessThan(count(none, 'synapse'));
  });

  it('still offers a full hand: weights bias the order, they do not filter', () => {
    const d = new DnaSystem(() => tuning, seeded(3));
    eat(d, 5, 3, ['dash'], 'shelled');
    expect(d.offer(all, [])).toHaveLength(3);
  });

  it('fedText names the germs that fed the best matching tag, most first', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.fedText(byId('shockwave_rings').tags)).toBeNull();
    eat(d, 3, 3, ['shockwave', 'dash'], 'shelled');
    eat(d, 1, 2, ['dash'], 'brute');
    expect(d.fedText(byId('shockwave_rings').tags)).toBe('fed by: shelled ×3, brute ×1');
    expect(d.fedText(byId('synapse').tags)).toBeNull();
  });

  it('rolled adaptations carry tags and lean toward the eaten ones', () => {
    const gen = CONTENT.tuning.gen;
    const rand = seeded(11);
    const rolls = (bias?: (t: readonly string[]) => number) =>
      Array.from({ length: 300 }, (_, i) => rollAdaptation(gen, `r${i}`, rand, { allowRisky: false, ...(bias ? { bias } : {}) }).def);
    const plain = rolls();
    expect(plain.every((a) => a.tags.length > 0)).toBe(true);
    const d = new DnaSystem(() => tuning);
    eat(d, 3, 3, ['dash'], 'shelled');
    const biased = rolls((t) => d.weightOf(t));
    const dashy = (l: typeof plain) => l.filter((a) => a.tags.includes('dash')).length;
    expect(dashy(biased)).toBeGreaterThan(dashy(plain) * 1.5);
  });

  it('dropOnDeath passes the germ id and dnaTags on to the drop', () => {
    const d = new DnaSystem(() => tuning);
    const ch = new Character('shelled');
    dropOnDeath(d, ch, CONTENT.characters.get('shelled')!, () => at);
    ch.events.emit('death', { source: null });
    expect(d.drops[0]).toMatchObject({ source: 'shelled', tags: ['shockwave', 'dash'] });
  });
});

describe('DnaSystem offerReady: a pick waits for death skills', () => {
  it('is closed while anything is dying, and for afterDeath seconds after the last one ends', () => {
    const d = new DnaSystem(() => tuning);
    expect(d.offerReady(0.1, false)).toBe(true);
    expect(d.offerReady(0.1, true)).toBe(false);
    expect(d.offerReady(0.1, true)).toBe(false);
    expect(d.offerReady(0.1, false)).toBe(false); // 0.2 s left
    expect(d.offerReady(0.1, false)).toBe(false); // 0.1 s left
    expect(d.offerReady(0.15, false)).toBe(true);
  });

  it('afterDeath 0 opens the moment nothing is dying', () => {
    const d = new DnaSystem(() => ({ ...tuning, offer: { ...tuning.offer, afterDeath: 0 } }));
    expect(d.offerReady(0.1, true)).toBe(false);
    expect(d.offerReady(0.1, false)).toBe(true);
  });

  it('the delay ships in data/tuning/dna.json', () => {
    expect(CONTENT.tuning.dna.offer.afterDeath).toBe(0.3);
  });
});
