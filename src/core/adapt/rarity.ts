// Rarity and level of a shop upgrade, as pure rules. Rarity sets the trigger chance at level 1, how hard the effect hits and
// the price; each level (no cap) adds chance (up to 100%) and power. Numbers are data/tuning/gen.json.
import type { GenDef, Rarity } from '../content/schema';
import { RARITIES } from '../content/schema';

export { RARITIES };
export type { Rarity };

/** Chance a trigger fires at `level` (1 = bought once): the rarity's chance plus `levelChance` per level above 1, at most 1. */
export function triggerChance(gen: GenDef, rarity: Rarity, level: number): number {
  return Math.min(1, gen.rarities[rarity].chance + gen.levelChance * Math.max(0, level - 1));
}

/** Damage multiplier at `level`: the rarity's power times (1 + `levelPower` per level above 1). Never capped. */
export function powerOf(gen: GenDef, rarity: Rarity, level: number): number {
  return gen.rarities[rarity].power * (1 + gen.levelPower * Math.max(0, level - 1));
}

/** Picks a rarity by the table's weights, among `allowed` (the Lab will narrow this). */
export function rollRarity(gen: GenDef, rand: () => number, allowed: readonly Rarity[] = RARITIES): Rarity {
  const list = allowed.length ? allowed : RARITIES;
  let r = rand() * list.reduce((s, x) => s + gen.rarities[x].weight, 0);
  for (const x of list) if ((r -= gen.rarities[x].weight) < 0) return x;
  return list[list.length - 1]!;
}
