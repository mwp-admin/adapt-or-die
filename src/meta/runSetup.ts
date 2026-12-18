// What a run needs to know about where it is going: the incursion picked on the body map, with the boss rolled for this visit.
// The run loop reads this (level size, biome tint, boss); the hub builds it. Pure data, no DOM, no Three.
import type { Town } from './town';
import type { IncursionDef } from './schema';

/** Bosses that have a fight in the game. Every other boss in an incursion's pool is rolled and shown, but the fight is the first one here until step 5. */
export const FIGHTABLE_BOSSES: readonly string[] = ['colony_colossus'];

export interface RunSetup {
  incursion: string;
  name: string;
  biome: string;
  threat: number;
  features: string[];
  /** the boss rolled for this visit (what the card showed) */
  boss: string;
  /** the boss the run actually fights: `boss` when it exists in the game, else the first fightable one */
  fightBoss: string;
  /** the resources this run's ore nodes hold (an incursion's own list until the body map's run sites bring theirs) */
  resources: string[];
  /** generated-level size: chambers and side branches are [min, max] (and `packs`, when the data sets it) */
  level: NonNullable<IncursionDef['level']> | null;
  /** the biome's look: the arena leans toward `color` by `mix` */
  tint: NonNullable<IncursionDef['tint']> | null;
}

export function runSetup(town: Town, incursionId: string): RunSetup {
  const inc = town.meta.incursions.get(incursionId);
  if (!inc) throw new Error(`unknown incursion "${incursionId}"`);
  const boss = town.bossFor(incursionId) ?? FIGHTABLE_BOSSES[0]!;
  return {
    incursion: inc.id,
    name: inc.name,
    biome: inc.biome,
    threat: inc.threat,
    features: [...inc.features],
    boss,
    fightBoss: FIGHTABLE_BOSSES.includes(boss) ? boss : FIGHTABLE_BOSSES[0]!,
    resources: Object.keys(inc.loot).filter((r) => town.meta.resources.has(r)),
    level: inc.level ?? null,
    tint: inc.tint ?? null,
  };
}

/** "3-4 chambers, 1-2 side branches" for the card. */
export function levelSizeText(level: RunSetup['level']): string {
  if (!level) return `${'?'} chambers`;
  const range = ([a, b]: readonly [number, number]) => (a === b ? `${a}` : `${a}-${b}`);
  return `${range(level.chambers)} chambers, ${range(level.branches)} side branches`;
}
