// What a run needs to know about where it is going: the incursion picked on the body map, with the boss rolled for this visit.
// The run loop reads this (level size, biome tint, boss); the hub builds it. Pure data, no DOM, no Three.
import type { Town } from './town';
import type { IncursionDef } from './schema';
import { resourcePool, siteLevel } from './sites';

/** Bosses that have a fight in the game. Every other boss in an incursion's pool is rolled and shown, but the fight is the first one here until step 5. */
export const FIGHTABLE_BOSSES: readonly string[] = ['colony_colossus'];

export interface RunSetup {
  incursion: string;
  /** the run site picked on the zoomed map (null for a run that did not come from one) */
  site: string | null;
  name: string;
  biome: string;
  threat: number;
  features: string[];
  /** the boss rolled for this visit (what the card showed) */
  boss: string;
  /** the boss the run actually fights: `boss` when it exists in the game, else the first fightable one */
  fightBoss: string;
  /** the resources this run's ore nodes hold (a run site's list; without a site, the part's resource pool, which its region card lists) */
  resources: string[];
  /** generated-level size: chambers and side branches are [min, max] (and `packs`, when the data sets it) */
  level: NonNullable<IncursionDef['level']> | null;
  /** the biome's look: the arena leans toward `color` by `mix` */
  tint: NonNullable<IncursionDef['tint']> | null;
  /** what drifts through the air: red cells, air bubbles or electric clouds */
  floaters: NonNullable<IncursionDef['floaters']>;
}

/** With a `siteId` the run takes the site's resources, boss and size; without one the boss is the incursion's rolled one (?autostart, tests). */
export function runSetup(town: Town, incursionId: string, siteId?: string): RunSetup {
  const inc = town.meta.incursions.get(incursionId);
  if (!inc) throw new Error(`unknown incursion "${incursionId}"`);
  const site = siteId ? town.sitesFor(incursionId).find((s) => s.id === siteId) : undefined;
  if (siteId && !site) throw new Error(`unknown site "${siteId}" on "${incursionId}"`);
  const boss = site?.boss ?? town.bossFor(incursionId) ?? FIGHTABLE_BOSSES[0]!;
  return {
    incursion: inc.id,
    site: site?.id ?? null,
    name: site ? `${inc.name} · ${site.name}` : inc.name,
    resources: site ? [...site.resources] : resourcePool(inc).filter((r) => town.meta.resources.has(r)),
    biome: inc.biome,
    threat: inc.threat,
    features: [...inc.features],
    boss,
    fightBoss: FIGHTABLE_BOSSES.includes(boss) ? boss : FIGHTABLE_BOSSES[0]!,
    level: inc.level ? siteLevel(inc.level, site?.size ?? 0) : null,
    tint: inc.tint ?? null,
    floaters: inc.floaters ?? 'cells',
  };
}

/**
 * The resources a level's ore nodes may hold: the run's own list, the one its card showed. Only a level with no setup in a
 * sandbox (?autostart, ?debug) holds every resource; in the hub a missing setup holds none, so ore never drops what no card listed.
 */
export function oreResources(setup: Pick<RunSetup, 'resources'> | null, everything: readonly string[], hub: boolean): readonly string[] {
  return setup ? setup.resources : hub ? [] : everything;
}

/** "3-4 chambers, 1-2 side branches" for the card. */
export function levelSizeText(level: RunSetup['level']): string {
  if (!level) return `${'?'} chambers`;
  const range = ([a, b]: readonly [number, number]) => (a === b ? `${a}` : `${a}-${b}`);
  return `${range(level.chambers)} chambers, ${range(level.branches)} side branches`;
}
