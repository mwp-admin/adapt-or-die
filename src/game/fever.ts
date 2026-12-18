// The Heart's Fever: a harder run for bigger rewards, set at home and fixed for the whole run (every leg of a chain).
// Pure (no three, no DOM): the numbers are data/tuning/fever.json; main.ts applies them where germs spawn, ore is picked up and the boss thinks.
import type { FeverLevelTuning, FeverTuning } from '../core/content/schema';

export type EliteSpec = NonNullable<FeverLevelTuning['elite']>;
export type FeverPattern = FeverLevelTuning['boss'][string][string][number];

/** What a Fever level multiplies. Fever 0 is all ones: nothing changes. */
export interface FeverScale {
  level: number;
  germHp: number;
  /** ore yield */
  ore: number;
  elite: EliteSpec | null;
  /** extra boss attacks: boss id -> phase id -> patterns */
  boss: FeverLevelTuning['boss'];
}

export const FEVER_OFF: FeverScale = { level: 0, germHp: 1, ore: 1, elite: null, boss: {} };

/** The highest Fever the data defines. */
export const maxFever = (tune: FeverTuning): number => tune.levels.length;

/** `level` is clamped to 0..maxFever. */
export function feverScale(tune: FeverTuning, level: number): FeverScale {
  const n = Math.max(0, Math.min(maxFever(tune), Math.floor(level) || 0));
  const l = n > 0 ? tune.levels[n - 1] : undefined;
  if (!l) return FEVER_OFF;
  return { level: n, germHp: l.germHp, ore: l.ore, elite: l.elite ?? null, boss: l.boss };
}

/** Whether the germ about to spawn is an elite: `roll` is 0..1. */
export const rollElite = (scale: FeverScale, roll: number): EliteSpec | null => (scale.elite && roll < scale.elite.chance ? scale.elite : null);

/** The extra patterns a boss gets in a phase at this Fever (none at Fever 0). */
export const bossExtras = (scale: FeverScale, bossId: string, phaseId: string): readonly FeverPattern[] => scale.boss[bossId]?.[phaseId] ?? [];

/** What `raw` ore pickups add up to at this yield, rounded: 3 pickups at x1.5 = 5 (4.5 rounds up). The total is rounded, not each pickup, so a x1.5 never turns 1 into 2. */
export const oreYield = (raw: number, mul: number): number => Math.round(raw * mul);

/** The HUD/banner text: "Fever 2". */
export const feverText = (tpl: string, level: number): string => tpl.replace('{level}', String(level));
