import { describe, expect, it } from 'vitest';
import type { AdaptationDef } from '../core';
import { CONTENT } from './testkit';
import { DnaSystem } from './dna/DnaSystem';
import type { StockItem, StockKind } from './stock';
import { Shop } from './shop';

const T = { prices: { root: 10, levelUp: 6, chain: 15 }, reroll: { cost: 3, step: 3 }, reach: 2.8 };
const def = (id: string) => ({ id, name: id, desc: '', kind: 'proc', tags: [], risk: 'safe', maxRank: 1, offered: true, needs: [], rules: [], rarity: 'common' }) as unknown as AdaptationDef;
/** 'b' and 'c' are level-ups of upgrades you own; the rest are fresh common ones */
const item = (id: string, rank: Record<string, number>): StockItem => ({ def: def(id), kind: (rank[id] ? 'level' : 'new') as StockKind, rarity: 'common' });
const wallet = (n: number) => {
  const d = new DnaSystem(() => CONTENT.tuning.dna);
  d.add(n);
  return d;
};

function shopOf(rank: Record<string, number> = {}, hands: string[][] = [['a', 'b', 'c']]) {
  let n = 0;
  const s = new Shop(() => T, () => CONTENT.tuning.gen, () => hands[Math.min(n++, hands.length - 1)]!.map((id) => item(id, rank)), (id) => rank[id] ?? 0);
  s.restock();
  return s;
}

describe('Shop prices', () => {
  it('a fresh upgrade costs the root price x its rarity, a level-up the level-up price x the level owned', () => {
    const s = shopOf({ b: 1, c: 2 });
    expect(s.slots.map((c) => s.priceOf(c.item))).toEqual([10, 6, 12]);
  });

  it('the data ships root 10, level up 6 x level, chain 15, reroll 3 (+3 each time)', () => {
    expect(CONTENT.tuning.dna.shop.prices).toEqual({ root: 10, levelUp: 6, chain: 15 });
    expect(CONTENT.tuning.dna.shop.reroll).toEqual({ cost: 3, step: 3 });
  });
});

describe('Shop buying', () => {
  it('pays the price, marks the card sold and keeps it on the shelf (not replaced)', () => {
    const s = shopOf();
    const d = wallet(25);
    const r = s.buy(1, d);
    expect(r).toMatchObject({ ok: true, price: 10 });
    expect(d.balance).toBe(15);
    expect(s.slots).toHaveLength(3);
    expect(s.slots[1]).toMatchObject({ sold: true });
    expect(s.slots[1]!.item.def.id).toBe('b');
  });

  it('refuses when short (nothing taken) and when the card is already sold', () => {
    const s = shopOf();
    const d = wallet(9);
    expect(s.buy(0, d)).toEqual({ ok: false, reason: 'short' });
    expect(d.balance).toBe(9);
    d.add(1);
    expect(s.buy(0, d).ok).toBe(true);
    d.add(20);
    expect(s.buy(0, d)).toEqual({ ok: false, reason: 'sold' });
    expect(s.buy(7, d)).toEqual({ ok: false, reason: 'none' });
  });
});

describe('Shop reroll', () => {
  it('costs 3, then 6, then 9 (+3 each time) and fails when short', () => {
    const s = shopOf({}, [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i'], ['j', 'k', 'l']]);
    const d = wallet(20);
    expect(s.rerollCost).toBe(3);
    expect(s.reroll(d)).toBe(true);
    expect(s.rerollCost).toBe(6);
    expect(s.reroll(d)).toBe(true);
    expect(s.rerollCost).toBe(9);
    expect(d.balance).toBe(20 - 3 - 6);
    expect(s.reroll(wallet(8))).toBe(false);
    expect(s.rerolls).toBe(2);
  });

  it('replaces only the unsold cards; a sold one stays', () => {
    const s = shopOf({}, [['a', 'b', 'c'], ['d', 'e', 'f']]);
    const d = wallet(30);
    s.buy(0, d);
    s.reroll(d);
    expect(s.slots.map((c) => c.item.def.id)).toEqual(['a', 'd', 'e']);
    expect(s.slots[0]!.sold).toBe(true);
    expect(s.slots.slice(1).every((c) => !c.sold)).toBe(true);
  });

  it('never shows a card twice on the shelf, nor a sold card again', () => {
    const s = shopOf({}, [['a', 'b', 'c'], ['a', 'b', 'x']]);
    const d = wallet(30);
    s.buy(0, d);
    s.reroll(d);
    const ids = s.slots.map((c) => c.item.def.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((i) => i === 'a')).toHaveLength(1);
  });

  it('restock (a new level) gives a fresh shelf and the first reroll price again', () => {
    const s = shopOf({}, [['a', 'b', 'c'], ['d', 'e', 'f'], ['g', 'h', 'i']]);
    const d = wallet(30);
    s.buy(0, d);
    s.reroll(d);
    s.restock();
    expect(s.slots.map((c) => c.item.def.id)).toEqual(['g', 'h', 'i']);
    expect(s.slots.every((c) => !c.sold)).toBe(true);
    expect(s.rerollCost).toBe(3);
  });
});
