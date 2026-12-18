// The Heart's Fever: independent on/off switches for a harder run and bigger rewards, set at home and fixed for the whole run (every leg of a chain).
// Pure (no three, no DOM): the numbers are data/tuning/fever.json; main.ts applies them where germs spawn, ore is picked up and the boss thinks.
import type { FeverSwitchTuning, FeverTuning } from '../core/content/schema';

export type EliteSpec = NonNullable<FeverSwitchTuning['elite']>;
export type FeverPattern = FeverSwitchTuning['boss'][string][string][number];

/** What the switched-on Fever switches multiply and add. No switch on is all ones: nothing changes. */
export interface FeverScale {
  /** the active switch ids, in data order */
  on: string[];
  /** their names, in the same order */
  names: string[];
  germHp: number;
  /** ore yield */
  ore: number;
  elite: EliteSpec | null;
  /** extra boss attacks: boss id -> phase id -> patterns */
  boss: FeverSwitchTuning['boss'];
}

export const FEVER_OFF: FeverScale = { on: [], names: [], germHp: 1, ore: 1, elite: null, boss: {} };

/** The switches of `ids` (unknown ids dropped), combined: germ HP multiplies, ore bonuses add to x1, the elite spec and the boss attacks of every active switch apply. */
export function feverScale(tune: FeverTuning, ids: readonly string[]): FeverScale {
  const active = tune.switches.filter((s) => ids.includes(s.id));
  if (!active.length) return FEVER_OFF;
  const boss: FeverScale['boss'] = {};
  for (const s of active) {
    for (const [bossId, phases] of Object.entries(s.boss)) {
      const own = (boss[bossId] ??= {});
      for (const [phaseId, patterns] of Object.entries(phases)) own[phaseId] = [...(own[phaseId] ?? []), ...patterns];
    }
  }
  return {
    on: active.map((s) => s.id),
    names: active.map((s) => s.name),
    germHp: active.reduce((m, s) => m * s.germHp, 1),
    ore: active.reduce((m, s) => m + s.ore, 1),
    elite: active.find((s) => s.elite)?.elite ?? null,
    boss,
  };
}

/** `?fever=` for a run that skips the town: "hp,elite,rage" switches those on, a number N switches the first N on (the old Fever levels). */
export function feverParam(tune: FeverTuning, raw: string | null): string[] {
  if (!raw) return [];
  if (/^\d+$/.test(raw)) return tune.switches.slice(0, Number(raw)).map((s) => s.id);
  return raw.split(',').map((x) => x.trim()).filter((x) => tune.switches.some((s) => s.id === x));
}

/** Whether the germ about to spawn is an elite: `roll` is 0..1. */
export const rollElite = (scale: FeverScale, roll: number): EliteSpec | null => (scale.elite && roll < scale.elite.chance ? scale.elite : null);

/** The extra patterns a boss gets in a phase with these switches on (none with all off). */
export const bossExtras = (scale: FeverScale, bossId: string, phaseId: string): readonly FeverPattern[] => scale.boss[bossId]?.[phaseId] ?? [];

/** What `raw` ore pickups add up to at this yield, rounded: 3 pickups at x1.5 = 5 (4.5 rounds up). The total is rounded, not each pickup, so a x1.5 never turns 1 into 2. */
export const oreYield = (raw: number, mul: number): number => Math.round(raw * mul);

/** The active switch names as one line ("Tough germs + Elites") in a template's {switches}: the HUD tag. */
export const feverText = (tpl: string, names: readonly string[], sep: string): string => tpl.replace('{switches}', names.join(sep));
