// The Gene Shaper's stock: rarity table, chance and power by level (no cap), the mix of fresh / level-up / chain items, the free starter.
import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta/loader';
import { Town } from '../meta/town';
import { powerOf, rollRarity, triggerChance } from '../core/adapt/rarity';
import { RARITIES, type AdaptationDef } from '../core/content/schema';
import { CONTENT } from './testkit';
import { dealStarter, dealStock, priceOf, type StockContext } from './stock';

const GEN = CONTENT.tuning.gen;
const PRICES = CONTENT.tuning.dna.shop.prices;

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

let n = 0;
const ctx = (over: Partial<StockContext> = {}): StockContext => ({ gen: GEN, choices: 3, owned: [], presets: [], rand: seeded(1), nextId: () => `rolled_${++n}`, ...over });
const ownedOf = (defs: AdaptationDef[], level = 1) => defs.map((def) => ({ def, level }));

describe('the rarity table (data)', () => {
  it('ships Common 25% x1 x1, Uncommon 40% x1.3 x1.5, Rare 60% x1.7 x2, Legendary 100% x2.2 x3', () => {
    const row = (r: (typeof RARITIES)[number]) => [GEN.rarities[r].chance, GEN.rarities[r].power, GEN.rarities[r].price];
    expect(RARITIES.map(row)).toEqual([[0.25, 1, 1], [0.4, 1.3, 1.5], [0.6, 1.7, 2], [1, 2.2, 3]]);
  });

  it('a level adds 10% chance up to 100%, and power with no cap', () => {
    expect(triggerChance(GEN, 'common', 1)).toBeCloseTo(0.25);
    expect(triggerChance(GEN, 'common', 3)).toBeCloseTo(0.45);
    expect(triggerChance(GEN, 'rare', 4)).toBeCloseTo(0.9);
    expect(triggerChance(GEN, 'rare', 5)).toBe(1);
    expect(triggerChance(GEN, 'legendary', 1)).toBe(1);
    expect(triggerChance(GEN, 'common', 500)).toBe(1);
    for (const r of RARITIES) for (let l = 1; l < 60; l++) expect(powerOf(GEN, r, l + 1)).toBeGreaterThan(powerOf(GEN, r, l));
  });

  it('rolls rarities by weight (seeded) and only among the allowed ones', () => {
    const count: Record<string, number> = {};
    const r2 = seeded(9);
    for (let i = 0; i < 4000; i++) {
      const r = rollRarity(GEN, r2);
      count[r] = (count[r] ?? 0) + 1;
    }
    expect(count.common!).toBeGreaterThan(count.uncommon!);
    expect(count.uncommon!).toBeGreaterThan(count.rare!);
    expect(count.rare!).toBeGreaterThan(count.legendary!);
    expect(count.legendary!).toBeGreaterThan(0);
    const only = seeded(2);
    for (let i = 0; i < 200; i++) expect(['common', 'uncommon']).toContain(rollRarity(GEN, only, ['common', 'uncommon']));
  });
});

describe('the free starter', () => {
  it('is three fresh Common upgrades: no presets, no level-ups, no chains, no negative effect', () => {
    const owned = ownedOf(dealStarter(ctx()).map((i) => i.def));
    for (let seed = 1; seed < 40; seed++) {
      const items = dealStarter(ctx({ rand: seeded(seed), owned, presets: [...CONTENT.adaptations.values()].filter((a) => a.rarity) }));
      expect(items).toHaveLength(3);
      for (const it of items) {
        expect(it.kind).toBe('new');
        expect(it.rarity).toBe('common');
        expect(it.def.rarity).toBe('common');
        expect(it.def.negative).toBeUndefined();
        expect(it.def.id.startsWith('rolled_')).toBe(true);
      }
    }
  });
});

describe('the shelf', () => {
  it('with nothing owned it only sells fresh upgrades, each with a rarity', () => {
    for (let seed = 1; seed < 60; seed++) {
      const items = dealStock(ctx({ rand: seeded(seed) }));
      expect(items).toHaveLength(3);
      for (const it of items) {
        expect(it.kind).toBe('new');
        expect(it.def.rarity).toBe(it.rarity);
      }
    }
  });

  it('mixes fresh upgrades, level-ups of what you own and chains onto what you own', () => {
    const base = dealStarter(ctx({ rand: seeded(11) })).map((i) => i.def).filter((d) => d.kind === 'proc');
    const mine = [...base];
    while (mine.length < 3) mine.push(dealStarter(ctx({ rand: seeded(20 + mine.length) }))[0]!.def);
    const kinds = new Set<string>();
    for (let seed = 1; seed < 200; seed++) {
      for (const it of dealStock(ctx({ rand: seeded(seed), owned: ownedOf(mine, 2) }))) {
        kinds.add(it.kind);
        if (it.kind === 'level') expect(mine.map((d) => d.id)).toContain(it.def.id);
        if (it.kind === 'chain') {
          const rule = it.def.rules[0] as unknown as { proc: { on: string; match: string[] } };
          expect(rule.proc.on).toBe('proc');
          expect(mine.filter((d) => d.rules.some((r) => 'proc' in r)).map((d) => d.id)).toContain(rule.proc.match[0]);
        }
      }
    }
    expect([...kinds].sort()).toEqual(['chain', 'level', 'new']);
  });

  it('never puts the same upgrade (or the same level-up) twice on one shelf', () => {
    const mine = dealStarter(ctx({ rand: seeded(3) })).map((i) => i.def);
    for (let seed = 1; seed < 100; seed++) {
      const ids = dealStock(ctx({ rand: seeded(seed), owned: ownedOf(mine), choices: 4 })).map((i) => i.def.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('rolls no rarity above the allowed ones (what the Lab will set)', () => {
    for (let seed = 1; seed < 100; seed++) {
      for (const it of dealStock(ctx({ rand: seeded(seed), rarities: ['common', 'uncommon'] }))) expect(['common', 'uncommon']).toContain(it.rarity);
    }
  });

  it('hand-made presets are for sale as fresh upgrades with their own rarity, until you own them', () => {
    const presets = [...CONTENT.adaptations.values()].filter((a) => a.rarity);
    expect(presets.map((p) => p.id)).toEqual(expect.arrayContaining(['spore_shot', 'acid_grenade', 'cytokine_storm']));
    let seenPreset = false;
    for (let seed = 1; seed < 100; seed++) {
      for (const it of dealStock(ctx({ rand: seeded(seed), presets }))) if (!it.def.id.startsWith('rolled_')) (seenPreset = true), expect(it.rarity).toBe(it.def.rarity);
    }
    expect(seenPreset).toBe(true);
  });

  it('a negative effect is on the item and says what it costs', () => {
    const risky = Array.from({ length: 400 }, (_, i) => dealStock(ctx({ rand: seeded(i + 1) }))).flat().filter((it) => it.def.risk === 'risky');
    expect(risky.length).toBeGreaterThan(10);
    for (const it of risky) expect(it.def.negative!.length).toBeGreaterThan(0);
    expect(CONTENT.adaptations.get('cytokine_storm')!.negative).toBeTruthy();
  });
});

describe('prices', () => {
  const item = (kind: 'new' | 'level' | 'chain', rarity: (typeof RARITIES)[number]) => ({ def: {} as AdaptationDef, kind, rarity });
  it('fresh = root x rarity price, chain = chain x rarity price, level-up = level-up x the level you own', () => {
    expect(priceOf(item('new', 'common'), 0, GEN, PRICES)).toBe(10);
    expect(priceOf(item('new', 'uncommon'), 0, GEN, PRICES)).toBe(15);
    expect(priceOf(item('new', 'rare'), 0, GEN, PRICES)).toBe(20);
    expect(priceOf(item('new', 'legendary'), 0, GEN, PRICES)).toBe(30);
    expect(priceOf(item('chain', 'common'), 0, GEN, PRICES)).toBe(15);
    expect(priceOf(item('chain', 'rare'), 0, GEN, PRICES)).toBe(30);
    expect(priceOf(item('level', 'legendary'), 1, GEN, PRICES)).toBe(6);
    expect(priceOf(item('level', 'legendary'), 7, GEN, PRICES)).toBe(42);
  });
});

describe('the Lab sets the rarities', () => {
  it('the stock never rolls a rarity above the Lab level (fresh, chains and presets)', () => {
    const { meta, errors } = loadMeta(readDataDir('data/meta'));
    expect(errors).toEqual([]);
    const mine = dealStarter(ctx({ rand: seeded(3) })).map((i) => i.def);
    const presets = [...CONTENT.adaptations.values()].filter((a) => a.rarity);
    for (let lab = 0; lab <= 3; lab++) {
      const town = new Town(meta!);
      town.state.buildings.adaptation_lab = lab;
      const allowed = town.rarities();
      expect(allowed).toEqual(RARITIES.slice(0, lab + 1));
      const seen = new Set<string>();
      for (let seed = 1; seed < 150; seed++) {
        for (const it of dealStock(ctx({ rand: seeded(seed), rarities: allowed, presets, owned: ownedOf(mine) }))) {
          seen.add(it.rarity);
          expect(allowed, `${it.kind} ${it.def.id} is ${it.rarity} at Lab ${lab}`).toContain(it.rarity);
          expect(allowed).toContain(it.def.rarity);
        }
      }
      // every allowed rarity does show up (the Lab is worth building)
      expect([...seen].sort()).toEqual([...allowed].sort());
    }
  });
});
