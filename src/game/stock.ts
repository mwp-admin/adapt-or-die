// What the Gene Shaper sells, as pure rules (no three, no DOM). Each slot is one of: a fresh upgrade ("When <trigger>,
// <effect>" with a rarity), a level-up of an upgrade you own, or a chain (a new effect on the proc of one you own).
// Weights, rarities and the preset share are data/tuning/gen.json; the rarity the Lab allows narrows `rarities`.
import { rollAdaptation, type Rand } from '../core/adapt/generate';
import { rollRarity } from '../core/adapt/rarity';
import type { AdaptationDef, GenDef, Rarity } from '../core/content/schema';
import { RARITIES } from '../core/content/schema';

export type StockKind = 'new' | 'level' | 'chain';

export interface StockItem {
  def: AdaptationDef;
  kind: StockKind;
  /** the upgrade's rarity (a level-up keeps the rarity of the one you own) */
  rarity: Rarity;
}

export interface StockContext {
  gen: GenDef;
  /** how many slots */
  choices: number;
  /** the upgrades the player owns now */
  owned: readonly { def: AdaptationDef; level: number }[];
  /** the hand-made presets that are not owned yet and fit the weapon */
  presets: readonly AdaptationDef[];
  /** the tags the kit provides (weapon + owned upgrades): parts that need more are not rolled */
  kit?: ReadonlySet<string>;
  /** the rarities that may be rolled (all of them until the Lab narrows it) */
  rarities?: readonly Rarity[];
  rand: Rand;
  /** a fresh id for a rolled upgrade */
  nextId: () => string;
}

const rarityOf = (def: AdaptationDef): Rarity => def.rarity ?? 'common';
const hasProc = (def: AdaptationDef): boolean => def.rules.some((r) => 'proc' in r);

/** `n` fresh upgrades (or presets), none the same as another on the table. */
function fresh(ctx: StockContext, n: number, sigs: Set<string>, presets: AdaptationDef[], rarityFor: () => Rarity, allowRisky = true): StockItem[] {
  const out: StockItem[] = [];
  while (out.length < n) {
    if (presets.length && ctx.rand() < ctx.gen.presetShare) {
      const def = presets.splice(Math.floor(ctx.rand() * presets.length), 1)[0]!;
      out.push({ def, kind: 'new', rarity: rarityOf(def) });
      continue;
    }
    const rarity = rarityFor();
    const r = rollAdaptation(ctx.gen, ctx.nextId(), ctx.rand, { avoid: sigs, rarity, allowRisky, ...(ctx.kit ? { kit: ctx.kit } : {}) });
    sigs.add(r.sig);
    out.push({ def: r.def, kind: 'new', rarity });
  }
  return out;
}

/** The free pick at the start of a run: `choices` fresh Common upgrades (never presets, never a level-up, never with a negative effect). */
export function dealStarter(ctx: StockContext): StockItem[] {
  return fresh({ ...ctx, gen: { ...ctx.gen, presetShare: 0 } }, ctx.choices, new Set(), [], () => 'common', false);
}

/** A shelf: each slot picks its kind by `gen.stock` weights among what is possible (no level-up with nothing owned, no chain without an owned proc). */
export function dealStock(ctx: StockContext): StockItem[] {
  const { gen, rand } = ctx;
  const allowed = ctx.rarities ?? RARITIES;
  const rarityFor = () => rollRarity(gen, rand, allowed);
  const presets = ctx.presets.filter((d) => allowed.includes(rarityOf(d)));
  const levelable = ctx.owned.filter((o) => o.def.rarity);
  const chainable = ctx.owned.filter((o) => hasProc(o.def));
  const sigs = new Set<string>();
  const out: StockItem[] = [];
  const usedLevel = new Set<string>();
  const usedChain = new Set<string>();
  while (out.length < ctx.choices) {
    const canLevel = levelable.some((o) => !usedLevel.has(o.def.id));
    const canChain = chainable.some((o) => !usedChain.has(o.def.id));
    const w = { fresh: gen.stock.fresh, level: canLevel ? gen.stock.level : 0, chain: canChain ? gen.stock.chain : 0 };
    let r = rand() * (w.fresh + w.level + w.chain);
    const kind = (r -= w.fresh) < 0 ? 'fresh' : (r -= w.level) < 0 ? 'level' : 'chain';
    if (kind === 'level') {
      const pool = levelable.filter((o) => !usedLevel.has(o.def.id));
      const o = pool[Math.floor(rand() * pool.length)]!;
      usedLevel.add(o.def.id);
      out.push({ def: o.def, kind: 'level', rarity: rarityOf(o.def) });
    } else if (kind === 'chain') {
      const pool = chainable.filter((o) => !usedChain.has(o.def.id));
      const o = pool[Math.floor(rand() * pool.length)]!;
      usedChain.add(o.def.id);
      const rarity = rarityFor();
      const rolled = rollAdaptation(gen, `chain_${ctx.nextId()}`, rand, { rarity, after: o.def, ...(ctx.kit ? { kit: ctx.kit } : {}) });
      out.push({ def: rolled.def, kind: 'chain', rarity });
    } else {
      out.push(...fresh(ctx, 1, sigs, presets, rarityFor));
    }
  }
  return out;
}

/** What an item costs: a fresh upgrade `root` and a chain `chain` times the rarity's price, a level-up `levelUp` times the level you own. */
export function priceOf(item: StockItem, level: number, gen: GenDef, prices: { root: number; levelUp: number; chain: number }): number {
  if (item.kind === 'level') return prices.levelUp * Math.max(1, level);
  return Math.round((item.kind === 'chain' ? prices.chain : prices.root) * gen.rarities[item.rarity].price);
}
