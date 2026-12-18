// The Gene Shaper's stock, as pure rules (no three, no DOM): which upgrades are for sale, what they cost, what a reroll costs.
// The stock belongs to a level: leaving the room and coming back shows the same items and the same reroll price, so walking
// away is no free reroll. Items bought stay on the shelf as SOLD and are not replaced. Numbers are data/tuning/dna.json `shop`
// and data/tuning/gen.json (rarity price, stock mix); what is on a shelf is src/game/stock.ts.
import type { Tuning } from '../core';
import type { GenDef } from '../core/content/schema';
import type { DnaSystem } from './dna/DnaSystem';
import { priceOf, type StockItem } from './stock';

export type ShopTuning = Tuning['dna']['shop'];

export interface ShopSlot {
  item: StockItem;
  sold: boolean;
}

export type BuyResult = { ok: true; item: StockItem; price: number } | { ok: false; reason: 'short' | 'sold' | 'none' };

export class Shop {
  slots: ShopSlot[] = [];
  /** rerolls made so far on this level's stock */
  rerolls = 0;

  constructor(
    private tuning: () => ShopTuning,
    private gen: () => GenDef,
    /** a shelf of items (src/game/stock.ts dealStock) */
    private deal: () => StockItem[],
    /** the level the player has in an upgrade now (0 = not owned) */
    private levelOf: (id: string) => number,
  ) {}

  /** A new level: a fresh shelf and the reroll price back at its start. */
  restock(): void {
    this.slots = this.deal().map((item) => ({ item, sold: false }));
    this.rerolls = 0;
  }

  /** What an item costs now (a level-up grows with the level you own). */
  priceOf(item: StockItem): number {
    return priceOf(item, this.levelOf(item.def.id), this.gen(), this.tuning().prices);
  }

  /** What the next reroll costs: `cost`, then `step` more each time. */
  get rerollCost(): number {
    const { reroll } = this.tuning();
    return reroll.cost + reroll.step * this.rerolls;
  }

  /** Buys slot `i` out of `dna`. The item stays on the shelf, marked sold. */
  buy(i: number, dna: DnaSystem): BuyResult {
    const slot = this.slots[i];
    if (!slot) return { ok: false, reason: 'none' };
    if (slot.sold) return { ok: false, reason: 'sold' };
    const price = this.priceOf(slot.item);
    if (!dna.spend(price)) return { ok: false, reason: 'short' };
    slot.sold = true;
    return { ok: true, item: slot.item, price };
  }

  /** Pays for a reroll and replaces the slots still unsold (sold ones stay). False if the pouch is short. */
  reroll(dna: DnaSystem): boolean {
    if (!dna.spend(this.rerollCost)) return false;
    this.rerolls++;
    const fresh = this.deal();
    const kept = new Set(this.slots.filter((c) => c.sold).map((c) => c.item.def.id));
    // an unsold slot takes the next fresh item that is not already on the shelf; none left = the slot keeps its item
    const onShelf = new Set(this.slots.map((c) => c.item.def.id));
    this.slots = this.slots.map((c) => {
      if (c.sold) return c;
      const next = fresh.find((f) => !kept.has(f.def.id) && !(onShelf.has(f.def.id) && f.def.id !== c.item.def.id));
      if (!next) return c;
      fresh.splice(fresh.indexOf(next), 1);
      return { item: next, sold: false };
    });
    return true;
  }
}
