// The Gene Shaper's stock, as pure rules (no three, no DOM): which cards are for sale, what they cost, what a reroll costs.
// The stock belongs to a level: leaving the room and coming back shows the same cards and the same reroll price, so walking
// away is no free reroll. Cards bought stay on the shelf as SOLD and are not replaced. Numbers are data/tuning/dna.json `shop`.
import type { AdaptationDef, Tuning } from '../core';
import type { DnaSystem } from './dna/DnaSystem';

export type ShopTuning = Tuning['dna']['shop'];

export interface ShopCard {
  def: AdaptationDef;
  sold: boolean;
}

export type BuyResult = { ok: true; def: AdaptationDef; price: number } | { ok: false; reason: 'short' | 'sold' | 'none' };

export class Shop {
  cards: ShopCard[] = [];
  /** rerolls made so far on this level's stock */
  rerolls = 0;

  constructor(
    private tuning: () => ShopTuning,
    /** the card source: the weapon-aware offer (3 cards) */
    private deal: () => AdaptationDef[],
    /** the rank the player has in an adaptation now (0 = not owned) */
    private rankOf: (id: string) => number,
  ) {}

  /** A new level: a fresh shelf and the reroll price back at its start. */
  restock(): void {
    this.cards = this.deal().map((def) => ({ def, sold: false }));
    this.rerolls = 0;
  }

  /** What a card costs now: a new adaptation `root`, a rank-up `levelUp` x the rank owned. */
  priceOf(def: AdaptationDef): number {
    const { prices } = this.tuning();
    const rank = this.rankOf(def.id);
    return rank > 0 ? prices.levelUp * rank : prices.root;
  }

  /** What the next reroll costs: `cost`, then `step` more each time. */
  get rerollCost(): number {
    const { reroll } = this.tuning();
    return reroll.cost + reroll.step * this.rerolls;
  }

  /** Buys card `i` out of `dna`. The card stays on the shelf, marked sold. */
  buy(i: number, dna: DnaSystem): BuyResult {
    const card = this.cards[i];
    if (!card) return { ok: false, reason: 'none' };
    if (card.sold) return { ok: false, reason: 'sold' };
    const price = this.priceOf(card.def);
    if (!dna.spend(price)) return { ok: false, reason: 'short' };
    card.sold = true;
    return { ok: true, def: card.def, price };
  }

  /** Pays for a reroll and replaces the cards still unsold (sold ones stay). False if the pouch is short. */
  reroll(dna: DnaSystem): boolean {
    if (!dna.spend(this.rerollCost)) return false;
    this.rerolls++;
    const fresh = this.deal();
    const kept = new Set(this.cards.filter((c) => c.sold).map((c) => c.def.id));
    // an unsold slot takes the next fresh card that is not already on the shelf; none left = the slot keeps its card
    const onShelf = new Set(this.cards.map((c) => c.def.id));
    this.cards = this.cards.map((c) => {
      if (c.sold) return c;
      const next = fresh.find((f) => !kept.has(f.id) && !(onShelf.has(f.id) && f.id !== c.def.id));
      if (!next) return c;
      fresh.splice(fresh.indexOf(next), 1);
      return { def: next, sold: false };
    });
    return true;
  }
}
