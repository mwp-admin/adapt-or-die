// The building panel's upgrade rules without the DOM: what the next level costs, what is short, which button shows.
// Costs and resource names/icons come from data (data/meta/buildings, data/meta/resources), so a new resource shows up on its own.
import type { FeverTuning } from '../core/content/schema';
import { HEART, type Town } from '../meta';
import { MASTERY_ARMORY_LEVEL, masteryOf } from '../meta/schema';

export interface CostRow {
  id: string;
  name: string;
  icon: string;
  color: string;
  have: number;
  need: number;
  /** have < need: shown red */
  short: boolean;
}

export type UpgradeView =
  | { kind: 'maxed' }
  | {
      kind: 'upgrade';
      /** 'Rebuild' from the ruin (level 0), 'Upgrade' after that */
      verb: 'Rebuild' | 'Upgrade';
      toLevel: number;
      rows: CostRow[];
      /** "World Tree L1" while another building's level is still missing: the button is off until then */
      needs?: string;
      canBuy: boolean;
    };

/** What the panel offers for a building, or null when the id is unknown. Level 0 is the ruin: it only offers Rebuild. */
export function upgradeView(town: Town, id: string): UpgradeView | null {
  if (!town.meta.buildings.has(id)) return null;
  const next = town.nextBuildingLevel(id);
  if (!next) return { kind: 'maxed' };
  const rows = Object.entries(next.cost)
    .filter(([, need]) => need > 0)
    .map(([r, need]): CostRow => {
      const def = town.meta.resources.get(r);
      const have = town.resource(r);
      return { id: r, name: def?.name ?? r, icon: def?.icon ?? '', color: def?.color ?? '#fff', have, need, short: have < need };
    })
    .sort((a, b) => (town.meta.resources.get(a.id)?.order ?? 1e9) - (town.meta.resources.get(b.id)?.order ?? 1e9) || a.id.localeCompare(b.id));
  const level = town.buildingLevel(id);
  const needs = town.buildingRequirement(id)?.text;
  return { kind: 'upgrade', verb: level === 0 ? 'Rebuild' : 'Upgrade', toLevel: level + 1, rows, ...(needs ? { needs } : {}), canBuy: !needs && rows.every((r) => !r.short) };
}

/** "have/need" as the panel shows it. */
export const costText = (r: CostRow): string => `${r.have}/${r.need}`;

export interface WeaponRow {
  id: string;
  name: string;
  /** its number key in the panel (1-based, the weapon order) */
  key: number;
  state: 'equipped' | 'owned' | 'locked';
  /** "Armory L2" for a locked one */
  need?: string;
  /** its mastery: the perk's name and line, and whether the building's level has switched it on ("Armory L3" in `need` until then) */
  mastery?: { name: string; text: string; on: boolean; need?: string };
}

/** The weapons a building crafts (a level lists `weapon:<id>`), in weapon order: equipped, owned (can be equipped) or locked (with where it unlocks). Empty for a building with none. */
export function weaponRows(town: Town, buildingId: string): WeaponRow[] {
  const b = town.meta.buildings.get(buildingId);
  if (!b) return [];
  const crafted = new Set(b.levels.flatMap((l) => l.unlocks).filter((u) => u.startsWith('weapon:')).map((u) => u.slice('weapon:'.length)));
  if (!crafted.size) return [];
  const all = [...town.meta.weapons.values()].sort((a, c) => (a.order ?? 99) - (c.order ?? 99) || a.name.localeCompare(c.name));
  return all.flatMap((w, i): WeaponRow[] => {
    if (!crafted.has(w.id) && !w.starter) return [];
    const level = b.levels.findIndex((l) => l.unlocks.includes(`weapon:${w.id}`));
    const state = town.weapon().id === w.id ? 'equipped' : town.isUnlocked('weapon', w.id) ? 'owned' : 'locked';
    const m = w.mastery;
    const on = !!m && masteryOf(w, town.buildingLevel(buildingId)) !== undefined;
    return [{ id: w.id, name: w.name, key: i + 1, state, ...(state === 'locked' && level > 0 ? { need: `${b.name} L${level}` } : {}), ...(m ? { mastery: { name: m.name, text: m.text, on, ...(on ? {} : { need: `${b.name} L${MASTERY_ARMORY_LEVEL}` }) } } : {}) }];
  });
}

export interface PerkRow {
  id: string;
  name: string;
  /** the one-line effect */
  text: string;
  /** its number key in the panel (1-based, the panel order) */
  key: number;
  state: 'picked' | 'owned' | 'locked';
  /** "Gym L2" for a locked one */
  need?: string;
}

/** The perks a building offers (their `requires` names it: the Gym), in panel order: the picked one, the ones its levels have opened, and the rest locked with where they open. Empty for other buildings. */
export function perkRows(town: Town, buildingId: string): PerkRow[] {
  const b = town.meta.buildings.get(buildingId);
  if (!b) return [];
  const picked = town.perk()?.id;
  return town.perks()
    .filter((p) => p.requires.startsWith(`${buildingId}:`))
    .map((p, i): PerkRow => {
      const open = town.perkOpen(p.id);
      return { id: p.id, name: p.name, text: p.text, key: i + 1, state: p.id === picked ? 'picked' : open ? 'owned' : 'locked', ...(open ? {} : { need: `${b.name} L${p.requires.split(':')[1]}` }) };
    });
}

export interface FeverRow {
  id: string;
  name: string;
  /** the one-line effect */
  text: string;
  state: 'on' | 'off' | 'locked';
  /** "Heart L2" for a locked one */
  need?: string;
}

/** The Heart panel's Fever rows: one switch each in data order, on or off, those the Heart has not unlocked locked. Empty for other buildings and a ruined Heart. */
export function feverRows(town: Town, buildingId: string, tune: FeverTuning): FeverRow[] {
  const heart = town.buildingLevel(HEART);
  if (buildingId !== HEART || heart === 0) return [];
  const name = town.meta.buildings.get(HEART)?.name ?? HEART;
  const on = new Set(town.feverOn(tune));
  return tune.switches.map((s): FeverRow => {
    const locked = s.heartLevel > heart;
    return { id: s.id, name: s.name, text: s.text, state: locked ? 'locked' : on.has(s.id) ? 'on' : 'off', ...(locked ? { need: `${name} L${s.heartLevel}` } : {}) };
  });
}
