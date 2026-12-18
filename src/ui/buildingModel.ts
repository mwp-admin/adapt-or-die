// The building panel's upgrade rules without the DOM: what the next level costs, what is short, which button shows.
// Costs and resource names/icons come from data (data/meta/buildings, data/meta/resources), so a new resource shows up on its own.
import type { Town } from '../meta';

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
  return { kind: 'upgrade', verb: level === 0 ? 'Rebuild' : 'Upgrade', toLevel: level + 1, rows, canBuy: rows.every((r) => !r.short) };
}

/** "have/need" as the panel shows it. */
export const costText = (r: CostRow): string => `${r.have}/${r.need}`;
