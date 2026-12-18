// Player settings (pause / title menu): volumes, screen shake, hitstop, damage numbers. Kept apart from the Town save:
// they belong to the player, not the save slot. Every value is a scale on top of the tuned data, so a hot-reloaded
// config.json still applies and 100% always means "as tuned".
import type { KeyValueStorage } from './save';

export interface Settings {
  /** 0..1 on top of config.volume */
  master: number;
  /** 0..1 on top of config.sfxVolume (the ambient bed follows the sfx slider too) */
  sfx: number;
  /** 0..1 on top of config.musicVolume */
  music: number;
  /** 0..1 screen shake scale */
  shake: number;
  /** false skips the freeze on a hit */
  hitstop: boolean;
  /** false hides the floating damage numbers */
  numbers: boolean;
}

export const SETTINGS_KEY = 'adapt-or-die/settings';

export const DEFAULT_SETTINGS: Readonly<Settings> = { master: 1, sfx: 1, music: 1, shake: 1, hitstop: true, numbers: true };

const SCALES = ['master', 'sfx', 'music', 'shake'] as const;
const FLAGS = ['hitstop', 'numbers'] as const;

/** Anything stored is parsed and clamped, so a hand-edited or old value can never break the game. */
export function sanitizeSettings(raw: unknown): Settings {
  const out: Settings = { ...DEFAULT_SETTINGS };
  if (typeof raw !== 'object' || raw === null) return out;
  const r = raw as Record<string, unknown>;
  for (const k of SCALES) {
    const v = r[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(1, Math.max(0, v));
  }
  for (const k of FLAGS) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean;
  return out;
}

export function loadSettings(storage: KeyValueStorage | null): Settings {
  try {
    const text = storage?.getItem(SETTINGS_KEY);
    return sanitizeSettings(text ? JSON.parse(text) : null);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** The live settings: read `value` anywhere each frame; `set` clamps, saves and tells the listeners. */
export class SettingsStore {
  readonly value: Settings;
  private readonly listeners: ((s: Settings) => void)[] = [];

  constructor(private readonly storage: KeyValueStorage | null = null) {
    this.value = loadSettings(storage);
  }

  onChange(fn: (s: Settings) => void): void {
    this.listeners.push(fn);
  }

  set<K extends keyof Settings>(key: K, v: Settings[K]): void {
    const next = sanitizeSettings({ ...this.value, [key]: v });
    if (next[key] === this.value[key]) return;
    Object.assign(this.value, next);
    try {
      this.storage?.setItem(SETTINGS_KEY, JSON.stringify(this.value));
    } catch {
      /* private mode: the setting just doesn't persist */
    }
    for (const fn of this.listeners) fn(this.value);
  }
}
