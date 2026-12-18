// The inventory screen's rules without the DOM: which resources show, with what counts, and how the cursor moves on the grid.
import type { CostDef, Town } from '../meta';

export interface InventorySlot {
  id: string;
  name: string;
  icon: string;
  color: string;
  description: string;
  foundIn: string;
  /** banked in the stash */
  count: number;
  /** picked up in the run so far and not banked yet (0 in town) */
  run: number;
}

/**
 * One slot per resource found so far, in data order. Unfound resources are hidden. A resource in the run pouch shows
 * even before it is banked (a pickup counts as found).
 */
export function inventorySlots(town: Town, runLoot: CostDef = {}): InventorySlot[] {
  const seen = new Set(town.state.discovered);
  for (const [r, n] of Object.entries(runLoot)) if (n > 0 && town.meta.resources.has(r)) seen.add(r);
  return [...seen]
    .map((id) => town.meta.resources.get(id))
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => (a.order ?? 1e9) - (b.order ?? 1e9) || a.id.localeCompare(b.id))
    .map((r) => ({ id: r.id, name: r.name, icon: r.icon, color: r.color, description: r.description, foundIn: r.foundIn, count: town.resource(r.id), run: runLoot[r.id] ?? 0 }));
}

/** The tooltip lines for a slot: what it is, where it is found, and the counts. */
export function slotLines(s: InventorySlot): { title: string; what: string; where: string; counts: string } {
  return {
    title: s.name,
    what: s.description,
    where: `Found in: ${s.foundIn}`,
    counts: s.run > 0 ? `Banked ${s.count} · this run +${s.run}` : `Banked ${s.count}`,
  };
}

/** Moves the cursor one step on a grid of `n` slots in rows of `cols`. Stops at the edges; the last row may be short. */
export function gridStep(i: number, n: number, cols: number, dir: 'up' | 'down' | 'left' | 'right'): number {
  if (n <= 0) return 0;
  const c = Math.max(1, cols);
  const at = Math.min(Math.max(i, 0), n - 1);
  if (dir === 'left') return at % c === 0 ? at : at - 1;
  if (dir === 'right') return at % c === c - 1 || at === n - 1 ? at : at + 1;
  if (dir === 'up') return at - c >= 0 ? at - c : at;
  if (at + c < n) return at + c;
  // down from a full row onto a short last row lands on its last slot, so the cursor never gets stuck
  const lastRowStart = Math.floor((n - 1) / c) * c;
  return at < lastRowStart ? n - 1 : at;
}
