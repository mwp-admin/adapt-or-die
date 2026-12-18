// Zod schemas for data/meta/**: resources, buildings, incursions, weapons, perks, blueprints, meta config.
// Strict like core: unknown fields are errors. docs/META_FORMAT.md explains them.
import { z } from 'zod';
import { Rule } from '../core/content/schema';

const id = z.string().regex(/^[a-z][a-z0-9_]*$/, 'ids are lowercase words: a-z, 0-9, _');
const count = z.number().int().min(0);

/** { oxygen: 10, iron: 2 }: keys are resource ids (checked against data/meta/resources on load). */
export const Cost = z.record(id, count.min(1));
export type CostDef = z.infer<typeof Cost>;

/** "building:level" (e.g. "armory:1"): met when that building is at that level or higher. */
const requirement = z.string().regex(/^[a-z][a-z0-9_]*:\d+$/, 'requirements read "building_id:level", e.g. "tree:1"');

/** "kind:id": what a building level unlocks. Kinds are the ones the game knows how to equip or offer. */
export const UNLOCK_KINDS = ['weapon', 'incursion'] as const;
export type UnlockKind = (typeof UNLOCK_KINDS)[number];
const unlock = z.string().regex(new RegExp(`^(${UNLOCK_KINDS.join('|')}):[a-z][a-z0-9_]*$`), `unlocks read "kind:id", kind is one of ${UNLOCK_KINDS.join(', ')}`);

const hexColor = z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color is #rrggbb');
const publicPath = (ext: string) => z.string().regex(new RegExp(`^(?!/)(?!.*\\.\\.)[\\w./-]+\\.${ext}$`), `a .${ext} path under public/ (no leading slash)`);

/**
 * One resource = one file in data/meta/resources/<id>.json. Adding a resource means adding that file (and its icon); no code.
 * Costs, run sites and ore nodes name resources by id; the loader fails on an id with no file here.
 */
export const Resource = z.strictObject({
  id,
  name: z.string().min(1),
  /** place in the inventory grid (low first); ties and missing go by id */
  order: z.number().int().optional(),
  /** inventory tooltip: where in the game it is found (no other text) */
  foundIn: z.string().min(1),
  /** inventory icon, a .png under public/ */
  icon: publicPath('png'),
  /** the ore node's mesh in runs, a .glb under public/; without it the node is a crystal tinted with `color` */
  model: publicPath('glb').optional(),
  /** crystal tint in the world and on the HUD */
  color: hexColor,
  /** pickups an ore node of this resource drops when broken: [min, max], inclusive */
  drop: z.tuple([count.min(1), count.min(1)]).refine(([a, b]) => a <= b, 'drop must be [min, max]'),
});
export type ResourceDef = z.infer<typeof Resource>;

/** Level 0 is the ruin (cost must be empty); levels[i] is what it costs to reach level i. */
const BuildingLevel = z.strictObject({
  cost: Cost.default({}),
  /** Another building's level that must be reached before this level can be bought, "building_id:level" (the Armory's L2 needs "tree:2"). Works for any building. */
  requires: requirement.optional(),
  unlocks: z.array(unlock).default([]),
  /** Granted to the stash after every run while the building is at this level. Not cumulative. No building uses it right now. */
  produces: Cost.optional(),
  /** Named multipliers this level adds, read with `Town.boost(name)`: { someStat: 0.5 } = +50%. Not cumulative: the current level's value. */
  boosts: z.record(z.string().regex(/^[a-zA-Z][a-zA-Z0-9]*$/, "boost names are camelCase words"), z.number()).default({}),
  /** Shown on the building panel. */
  text: z.string().optional(),
});

export const Building = z.strictObject({
  id,
  name: z.string().min(1),
  text: z.string().optional(),
  levels: z.array(BuildingLevel).min(2, 'a building needs level 0 (ruin) and at least level 1'),
});
export type BuildingDef = z.infer<typeof Building>;
export type BuildingLevelDef = z.infer<typeof BuildingLevel>;

/** How a body part rolls its run sites. Every field has a default, so a part with no `sites` block still gets sites from its loot table. */
export const IncursionSites = z.strictObject({
  /** how many sites show on the zoomed map: [min, max], at most the number of slots in body_map.layout.json */
  count: z.tuple([z.number().int().min(1).max(8), z.number().int().min(1).max(8)]).refine(([a, b]) => a <= b, 'count must be [min, max]').default([4, 6]),
  /** the resources a site here can offer; default: the keys of the incursion's `loot` */
  resources: z.array(id).optional(),
  /** how many of them one site carries: [min, max] (cut to the pool size) */
  perSite: z.tuple([z.number().int().min(1).max(5), z.number().int().min(1).max(5)]).refine(([a, b]) => a <= b, 'perSite must be [min, max]').default([2, 3]),
  /** a site is smaller or bigger than the incursion's `level` by up to this many chambers */
  sizeSpread: z.number().int().min(0).max(2).default(1),
  /** one name per map spot, in the order of body_map.shapes.json `regions.<id>.sites` (a site is named after the spot it sits on); at least `count` max */
  names: z.array(z.string().min(1)).default([]),
});
export type IncursionSitesDef = z.infer<typeof IncursionSites>;

export const Incursion = z.strictObject({
  id,
  name: z.string().min(1),
  biome: id,
  /** combat rooms before the boss room (the old room-by-room run; a `level` replaces it) */
  rooms: z.number().int().min(1).max(8),
  /** GDD 0.7: a run is ONE generated level (atlas, src/world/level). chambers/branches are [min, max]; `packs` = how many germ packs the level holds (vex's rollPacks) */
  level: z
    .strictObject({
      chambers: z.tuple([z.number().int().min(2).max(8), z.number().int().min(2).max(8)]).refine(([a, b]) => a <= b, 'chambers must be [min, max]'),
      branches: z.tuple([z.number().int().min(0).max(3), z.number().int().min(0).max(3)]).refine(([a, b]) => a <= b, 'branches must be [min, max]'),
      packs: z.number().int().min(1).max(30).optional(),
    })
    .optional(),
  /** GDD 0.5: the encounter picks families by `threat`, so the body part lists no enemies. Legacy: kept optional. */
  enemies: z.array(id).default([]),
  /** how far up the germ tiers it reaches: 1 = tier 1 only, 2 adds tier 2, 3+ all tiers and more elites */
  threat: z.number().int().min(1),
  /** environment features of the arena (only acid_pool is real today): rooms and hazards read them */
  features: z.array(id).default([]),
  /** boss pool in unlock order: one is rolled per visit from those whose data/meta/bosses entry is met (GDD 5.1) */
  bosses: z.array(id).min(1),
  /** the boss of the first visit, whatever the roll (the first Lungs visit is always the Colony Colossus) */
  firstBoss: id.optional(),
  /** per run: resource -> [min, max] before the boss drop */
  loot: z.record(id, z.tuple([count, count]).refine(([a, b]) => a <= b, 'loot range must be [min, max]')),
  requires: requirement.optional(),
  /** the run sites the body map shows when this body part is zoomed into (src/meta/sites.ts) */
  sites: IncursionSites.prefault({}),
  /** the biome's look in a run: the arena's fog, lights, floor and walls lean toward `color` by `mix` (0..1) */
  tint: z.strictObject({ color: z.string().regex(/^#[0-9a-fA-F]{6}$/, 'color is #rrggbb'), mix: z.number().min(0).max(1) }).optional(),
  text: z.string().optional(),
  /** one line for the hover popup on the body map */
  blurb: z.string().optional(),
  /** general info about the biome, one paragraph each: the side panel of the region view */
  info: z.array(z.string().min(1)).default([]),
});
export type IncursionDef = z.infer<typeof Incursion>;

/**
 * What a boss means to the town (data/meta/bosses/<id>.json; the fight itself is data/bosses/<id>.json).
 * The blueprint belongs to the boss, not to the body part: whichever incursion it is fought in, a win drops it.
 */
export const BossMeta = z
  .strictObject({
    id,
    /** the blueprint this boss always drops on a win (when not found yet) */
    blueprint: id.optional(),
    /** or: one blueprint of this tier that is not found yet (rolled) */
    blueprintTier: z.number().int().min(1).max(3).optional(),
    /** building level that puts the boss in the per-visit roll, e.g. "tree:1"; none = from the start */
    requires: requirement.optional(),
  })
  .refine((b) => Number(b.blueprint !== undefined) + Number(b.blueprintTier !== undefined) === 1, { message: 'set exactly one of "blueprint" or "blueprintTier"' });
export type BossMetaDef = z.infer<typeof BossMeta>;

/** The weapon's mesh in the player's hand (game/render/HeldWeapon.ts): a GLB with the grip at its origin and the tip along +Y, 1 unit = 1 m. */
export const Held = z.strictObject({
  file: z.string().regex(/^[\w./-]+\.glb$/, 'a .glb path under public/'),
  /** shift from the hand bone, metres in the bone's own axes */
  pos: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  /** turn from the hand bone, degrees about x, y, z (three's `YXZ` order: roll z, then pitch x, then yaw y) */
  rot: z.tuple([z.number(), z.number(), z.number()]).default([0, 0, 0]),
  scale: z.number().positive().default(1),
});
export type HeldDef = z.infer<typeof Held>;

/** How a button shows on the HUD's ability bar: an icon name (src/ui/icons.ts) and a label. */
export const HudAbility = z.strictObject({ icon: id, name: z.string().min(1) });

/**
 * A weapon's mastery, on once the Armory is at L3 and the weapon is in the hands: `skills` lays a partial skill over each skill id it names
 * (`extends` rules: objects by key, arrays by index, `{}` keeps an element), so the skill keeps its id, clips and sounds.
 */
export const Mastery = z.strictObject({
  name: z.string().min(1),
  /** one line for the Armory panel */
  text: z.string().min(1),
  skills: z.record(id, z.record(z.string(), z.unknown())),
});
export type MasteryDef = z.infer<typeof Mastery>;

/** The Armory level that gives every weapon its mastery. */
export const MASTERY_ARMORY_LEVEL = 3;

/** The perk `weapon` has at this Armory level: its mastery from L3 on, nothing before. */
export const masteryOf = (weapon: { mastery?: MasteryDef }, armoryLevel: number): MasteryDef | undefined => (armoryLevel >= MASTERY_ARMORY_LEVEL ? weapon.mastery : undefined);

export const Weapon = z.strictObject({
  id,
  name: z.string().min(1),
  /** skill ids in data/skills: combo steps on tap, alternate on hold */
  combo: z.array(id).min(1),
  hold: id.optional(),
  /** LMB held this long (s) before the charged attack starts; a release before it is the tap */
  primaryHoldTime: z.number().positive().optional(),
  /** the weapon owns its secondary (RMB): tap skill, and the charged skill on hold */
  secondary: id,
  secondaryHold: id.optional(),
  /** the weapon's number key (1, 2, 3...) and its place in the list; read by src/game/weapons */
  order: z.number().int().min(1).optional(),
  /** unlocked from the start (otherwise a building level must list `weapon:<id>` in unlocks) */
  starter: z.boolean().default(false),
  /** display + cross-check: the building level that lists this weapon in its unlocks */
  craft: z.strictObject({ building: id, level: z.number().int().min(1) }).optional(),
  /** LMB and RMB on the ability bar */
  hud: z.strictObject({ primary: HudAbility, secondary: HudAbility }).optional(),
  /** the mesh the knight holds while this weapon is equipped */
  held: Held.optional(),
  /** the perk the Armory's L3 gives this weapon */
  mastery: Mastery.optional(),
});
export type WeaponDef = z.infer<typeof Weapon>;

/**
 * A blueprint is an adaptation (or a special skill) you don't own yet. Found in runs (boss drop, elites, nodes),
 * built at home for `cost`, then it joins the DNA pick pool of every run. Kept on death. `starter` ones are built from the start.
 */
export const Blueprint = z
  .strictObject({
    id,
    name: z.string().min(1),
    /** 1 common, 2 rare, 3 exotic (display; the gate is `requires`) */
    tier: z.number().int().min(1).max(3),
    /** exactly one of: the core adaptation id it adds to the DNA pool, or the special skill that fills Q for the run */
    adaptation: id.optional(),
    special: id.optional(),
    cost: Cost.default({}),
    /** "adaptation_lab:2": the building level needed to build it */
    requires: requirement.optional(),
    starter: z.boolean().default(false),
    text: z.string().optional(),
  })
  .refine((b) => Number(b.adaptation !== undefined) + Number(b.special !== undefined) === 1, { message: 'set exactly one of "adaptation" or "special"' })
  .refine((b) => b.starter || Object.keys(b.cost).length > 0, { message: 'a blueprint you build needs a cost (or set "starter": true)', path: ['cost'] });
export type BlueprintDef = z.infer<typeof Blueprint>;

/** The stats a Gym perk can change; `Town.bonuses()` sums the picked one, the game applies it at run start. */
export const BONUS_STATS = ['maxHp', 'moveSpeed', 'dashCharges', 'attackSpeed', 'dnaGain', 'damageTaken'] as const;
export type BonusStat = (typeof BONUS_STATS)[number];

/** A Gym perk (data/meta/perks): one is picked for the next run, once the Gym level in `requires` is built. */
export const Perk = z.strictObject({
  id,
  name: z.string().min(1),
  /** the one-line effect shown in the Gym panel and on the run HUD */
  text: z.string().min(1),
  /** place in the Gym panel (low first) and its number key */
  order: z.number().int().min(1),
  /** the Gym level that offers it, e.g. "marrow_gym:2" */
  requires: requirement,
  stat: z.enum(BONUS_STATS),
  /** maxHp +30 and dashCharges +1 are flat; the rest are fractions: moveSpeed +0.15 = +15%, damageTaken -0.2 = -20% */
  amount: z.number(),
});
export type PerkDef = z.infer<typeof Perk>;

/** What the next run takes: the Armory's weapon and the Gym's perk (none until one is picked). */
export const Loadout = z.strictObject({ weapon: id, perk: id.optional() });

export const MetaConfig = z.strictObject({
  id: z.literal('config'),
  /** fraction of a run's ore kept on death, rounded up per resource (a win keeps all) */
  keepOnDeath: z.number().min(0).max(1),
  /** stash at a fresh save: enough for the first building after the first run */
  startResources: Cost.default({}),
  /** unlocks at a fresh save, e.g. ["weapon:sword"] */
  startUnlocks: z.array(unlock).default([]),
  /** loadout at a fresh save; ids must be unlocked */
  startLoadout: Loadout,
  /** Preview switch until buildings can be upgraded (step 3): every incursion is open and every boss can be rolled, whatever the building levels. */
  openWorld: z.boolean().default(false),
  /** the bosses that have their own fight. The body map, the chain legs and the incursion card only roll or name these; the rest of a pool waits until its fight exists. */
  implementedBosses: z.array(id).min(1),
});
export type MetaConfigDef = z.infer<typeof MetaConfig>;

/** One run site on a zoomed body part: what a run from it carries. Rolled by src/meta/sites.ts, kept in the save until the next return to town. */
export const Site = z.strictObject({
  id,
  /** the incursion (body part) it sits on */
  region: id,
  name: z.string().min(1),
  /** which of the part's site spots it takes on the zoomed map */
  slot: z.number().int().min(0),
  /** every resource a run from here has ore of, shown on the card from the start */
  resources: z.array(id).min(1),
  boss: id,
  /** chambers (and branches, packs) relative to the incursion's level: -1 smaller, +1 bigger */
  size: z.number().int().min(-2).max(2),
});
export type SiteDef = z.infer<typeof Site>;

/** The save used to hold one Fever level (0..3); its three levels became the switches hp, elite and rage, so Fever N turns the first N on. */
function legacyFever(v: unknown): unknown {
  return typeof v === 'number' ? { hp: v >= 1, elite: v >= 2, rage: v >= 3 } : v;
}

/** What a save file holds. Bump SAVE_VERSION and add a migration in save.ts when this changes. */
export const SAVE_VERSION = 6;
export const SaveData = z.strictObject({
  version: z.number().int(),
  resources: z.record(id, count),
  /** resource ids the player has ever held. The inventory lists only these; a spent-down resource stays listed at 0. */
  discovered: z.array(id),
  buildings: z.record(id, count),
  loadout: Loadout,
  /** blueprint id -> 'found' (in the lab's list, not built) or 'built' (in the DNA pool). Starter blueprints are not stored. */
  blueprints: z.record(id, z.enum(['found', 'built'])),
  /** one-shot story/tutorial flags: { introSeen: true } */
  flags: z.record(z.string(), z.boolean()),
  /** incursion id -> times won; also how "completed" is read */
  wins: z.record(id, count),
  runs: count,
  /** incursion id -> finished runs there; the first visit gets the incursion's `firstBoss` */
  visits: z.record(id, count),
  /** incursion id -> the boss rolled for the next visit. Kept so reopening the card (or reloading) shows the same boss. */
  nextBoss: z.record(id, id),
  /** incursion id -> the sites rolled for it on the body map. Kept so a reload does not reroll them; cleared on every return to town. Older saves have none. */
  sites: z.record(id, z.array(Site)).default({}),
  /** the Heart's Fever switches for the next run: switch id -> on. Empty = all off (default). An older save kept one number: Fever N turns the first N switches on. */
  fever: z.preprocess(legacyFever, z.record(id, z.boolean())).default({}),
  /** seed of the current sites (0 = none rolled yet); a new one on every return to town */
  siteSeed: count.default(0),
  /** best single run so far: most kills, longest time alive (seconds), deepest chain (legs) */
  best: z.strictObject({ kills: count, seconds: count, depth: count.default(0) }),
});
export type SaveDataT = z.infer<typeof SaveData>;
