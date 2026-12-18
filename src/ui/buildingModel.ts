// The building panel's upgrade rules without the DOM: what the next level costs, what is short, which button shows.
// Costs and resource names/icons come from data (data/meta/buildings, data/meta/resources), so a new resource shows up on its own.
import type { FeverTuning } from '../core/content/schema';
import { HEART, type Town } from '../meta';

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
    return [{ id: w.id, name: w.name, key: i + 1, state, ...(state === 'locked' && level > 0 ? { need: `${b.name} L${level}` } : {}) }];
  });
}

export interface FeverOption {
  level: number;
  /** "Off", "1", "2"... */
  label: string;
  state: 'selected' | 'available' | 'locked';
  /** "Heart L2" for a locked one */
  need?: string;
}

/** The Heart panel's Fever row: Off and 1..the data's top Fever, the picked one selected, those above the Heart's level locked. Empty for other buildings and a ruined Heart. */
export function feverOptions(town: Town, buildingId: string, tune: FeverTuning): FeverOption[] {
  if (buildingId !== HEART || town.maxFever() === 0) return [];
  const name = town.meta.buildings.get(HEART)?.name ?? HEART;
  const out: FeverOption[] = [];
  for (let level = 0; level <= tune.levels.length; level++) {
    const locked = level > town.maxFever();
    out.push({ level, label: level === 0 ? tune.panelOff : String(level), state: locked ? 'locked' : town.fever === level ? 'selected' : 'available', ...(locked ? { need: `${name} L${level}` } : {}) });
  }
  return out;
}
