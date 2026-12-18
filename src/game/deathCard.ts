// What the death card says. Pure (no three, no DOM): all text, colours and thresholds come from data/tuning/deathcard.json.
import type { AdaptationDef } from '../core';
import type { DeathCardTuning } from '../core/content/schema';

export interface RunSummary {
  /** seconds the run lasted */
  time: number;
  won: boolean;
  /** fought chambers cleared, and how many the level has to fight (the start and boss chambers are not counted) */
  chambers: number;
  totalChambers: number;
  kills: number;
  dna: number;
  /** how deep the chain went (legs; 1 = a run that never entered the bloodstream) */
  depth?: number;
  /** the weapon the run was mostly fought with (null when nothing was swung) */
  weapon?: string | null;
  /** the run's ore, split by what the town keeps (a win keeps all, a death half of each, rounded up) */
  ore?: readonly OreRecapLine[];
}

/** One resource of the run's haul: what the stash gets and what a death left behind. */
export interface OreRecapLine {
  id: string;
  name: string;
  color: string;
  kept: number;
  lost: number;
}

export interface DeathCardRow {
  text: string;
  color: string;
  risky: boolean;
}

export interface DeathCardModel {
  /** the boss is down: the card plays its victory entrance */
  won: boolean;
  title: string;
  titleColor: string;
  subtitle: string;
  /** the recap rows: `id` is a stable hook for tests and styling */
  stats: { id: string; label: string; value: string }[];
  heading: string;
  rows: DeathCardRow[];
  /** shown instead of rows when the run owned nothing */
  empty: string;
  /** the ore recap: a heading, a row per resource carried, or `noOre` when there was none */
  oreHeading: string;
  ore: { id: string; text: string; color: string; lost: boolean }[];
  noOre: string;
}

export const formatTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Fills {name} in `tpl` from `vars`; an unknown name is left as written so a typo in the data is visible. */
export function fill(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}

export function buildDeathCard(
  cfg: DeathCardTuning,
  run: RunSummary,
  owned: readonly { id: string; rank: number }[],
  defs: { get(id: string): AdaptationDef | undefined },
): DeathCardModel {
  const title = run.won ? cfg.win : cfg.titles.filter((t) => t.minAdaptations <= owned.length).reduce((a, b) => (b.minAdaptations >= a.minAdaptations ? b : a));
  const vars = { time: formatTime(run.time), chambers: run.chambers, total: run.totalChambers, kills: run.kills, dna: run.dna, depth: run.depth ?? 1, adaptations: owned.length, weapon: run.weapon ?? '–' };
  const rows = owned.map(({ id, rank }): DeathCardRow => {
    const def = defs.get(id);
    // a shop upgrade has no cap: it shows its level, not pips
    const max = def?.rarity ? rank : def?.maxRank ?? rank;
    const risky = def?.risk === 'risky';
    const pips = cfg.pipOn.repeat(Math.min(rank, max)) + cfg.pipOff.repeat(Math.max(0, max - rank));
    const text = fill(def?.rarity && cfg.rowLevel ? cfg.rowLevel : cfg.row, { name: def?.name ?? id, rank, max, pips });
    return { text: risky && cfg.riskyTag ? `${text}  ${cfg.riskyTag}` : text, color: risky ? cfg.riskyColor : cfg.safeColor, risky };
  });
  return {
    won: run.won,
    title: title.text,
    titleColor: title.color,
    subtitle: title.subtitle,
    stats: cfg.stats.map((s) => ({ id: s.id, label: s.label, value: fill(s.value, vars) })),
    heading: cfg.adaptationsHeading,
    rows,
    empty: cfg.noAdaptations,
    oreHeading: cfg.oreHeading,
    ore: (run.ore ?? []).map((o) => ({ id: o.id, color: o.color, lost: o.lost > 0, text: fill(o.lost > 0 ? cfg.oreRowLost : cfg.oreRow, { name: o.name, kept: o.kept, lost: o.lost, total: o.kept + o.lost }) })),
    noOre: cfg.noOre,
  };
}
