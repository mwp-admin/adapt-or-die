// Save/load of the Town to localStorage (or anything with getItem/setItem/removeItem).
// A save is never trusted: it's parsed, migrated, then sanitised against the current data, so a data edit
// (a removed building, a smaller max level, an unlocked weapon that no longer exists) can't corrupt the game.
import type { MetaContent } from './loader';
import { SAVE_VERSION, SaveData, type SaveDataT } from './schema';
import { Town } from './town';

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const SAVE_KEY = 'adapt-or-die/save';

/** Upgrades old saves one version at a time. Add `n: (raw) => ...` that returns version n+1 when SAVE_VERSION grows. */
const MIGRATIONS: Record<number, (raw: Record<string, unknown>) => Record<string, unknown>> = {
  // v1 -> v2 (GDD 0.2): the weapon owns its secondary and specials come from DNA picks, so the loadout keeps only weapon + armor (armor left in v6).
  1: (raw) => {
    const { secondary: _s, special: _p, ...loadout } = (raw.loadout ?? {}) as Record<string, unknown>;
    return { ...raw, version: 2, loadout };
  },
  // v2 -> v3 (GDD 0.5): the boss is rolled per visit, so the save counts visits and remembers the rolled boss.
  2: (raw) => ({ ...raw, version: 3, visits: {}, nextBoss: {} }),
  // v3 -> v4: the town remembers the best run (kills, seconds).
  3: (raw) => ({ ...raw, version: 4, best: { kills: 0, seconds: 0 } }),
  // v4 -> v5 (resource system): the inventory lists the resources found so far; anything already in the stash counts as found.
  4: (raw) => {
    const held = Object.entries((raw.resources ?? {}) as Record<string, unknown>).filter(([, n]) => typeof n === 'number' && n > 0).map(([r]) => r);
    return { ...raw, version: 5, discovered: held };
  },
  // v5 -> v6: armor is gone and the Gym's per-upgrade purchases became one perk picked per run. The old levels and the worn armor are dropped quietly.
  5: (raw) => {
    const { upgrades: _u, ...rest } = raw;
    const { armor: _a, ...loadout } = (raw.loadout ?? {}) as Record<string, unknown>;
    return { ...rest, version: 6, loadout };
  },
  // v6 -> v7: blueprints are gone (the Lab unlocks upgrade rarities instead). What was found or built is dropped quietly.
  6: (raw) => {
    const { blueprints: _b, ...rest } = raw;
    return { ...rest, version: 7 };
  },
  // v7 -> v8: the spear is the starter weapon (the sword is crafted at Armory L1). Every existing save starts with the spear selected; the sword stays owned where the Armory has reached L1.
  7: (raw) => ({ ...raw, version: 8, loadout: { ...((raw.loadout ?? {}) as Record<string, unknown>), weapon: 'spear' } }),
};

export type LoadStatus = 'fresh' | 'loaded' | 'reset';

/** Parse + migrate + sanitise. Returns null if the data is unusable. */
export function readSave(meta: MetaContent, text: string): SaveDataT | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  let obj = raw as Record<string, unknown>;
  while (typeof obj.version === 'number' && obj.version < SAVE_VERSION) {
    const step = MIGRATIONS[obj.version];
    if (!step) return null;
    obj = step(obj);
  }
  const parsed = SaveData.safeParse(obj);
  if (!parsed.success || parsed.data.version !== SAVE_VERSION) return null;
  return sanitise(meta, parsed.data);
}

function sanitise(meta: MetaContent, s: SaveDataT): SaveDataT {
  const fresh = Town.freshState(meta);
  const resources: Record<string, number> = {};
  for (const [r, n] of Object.entries(s.resources)) if (meta.resources.has(r)) resources[r] = n;
  const discovered = [...new Set([...s.discovered, ...Object.keys(resources).filter((r) => resources[r]! > 0)])].filter((r) => meta.resources.has(r));
  const buildings = { ...fresh.buildings };
  for (const b of meta.buildings.values()) buildings[b.id] = Math.min(s.buildings[b.id] ?? 0, b.levels.length - 1);
  const wins: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.wins)) if (meta.incursions.has(id)) wins[id] = n;
  const visits: Record<string, number> = {};
  for (const [id, n] of Object.entries(s.visits)) if (meta.incursions.has(id)) visits[id] = n;
  const nextBoss: Record<string, string> = {};
  for (const [id, b] of Object.entries(s.nextBoss)) if (meta.incursions.get(id)?.bosses.includes(b) && meta.bossMeta.has(b) && meta.config.implementedBosses.includes(b)) nextBoss[id] = b;
  // sites that name a removed body part, resource or boss are dropped: that part rolls new ones when its map is opened
  const sites: SaveDataT['sites'] = {};
  for (const [id, list] of Object.entries(s.sites)) {
    const inc = meta.incursions.get(id);
    if (inc && list.every((x) => x.region === id && inc.bosses.includes(x.boss) && meta.config.implementedBosses.includes(x.boss) && x.resources.every((r) => meta.resources.has(r)))) sites[id] = list;
  }
  const fever = Object.fromEntries(Object.entries(s.fever).filter(([, on]) => on));
  const out: SaveDataT = { ...s, fever, resources, discovered, buildings, wins, visits, nextBoss, sites, loadout: { ...s.loadout } };
  // Loadout must be unlocked under the sanitised levels; otherwise fall back to the fresh-save loadout.
  const town = new Town(meta, out);
  const l = out.loadout;
  if (!town.isUnlocked('weapon', l.weapon)) l.weapon = fresh.loadout.weapon;
  if (l.perk && !town.perkOpen(l.perk)) delete l.perk;
  return out;
}

export class SaveStore {
  constructor(private storage: KeyValueStorage, private key = SAVE_KEY) {}

  /** Loads the save (or a fresh town) and autosaves from then on. A corrupt save is kept under `<key>.bad` for debugging. */
  load(meta: MetaContent): { town: Town; status: LoadStatus } {
    const text = this.read();
    let town: Town;
    let status: LoadStatus;
    if (text === null) {
      town = new Town(meta);
      status = 'fresh';
    } else {
      const data = readSave(meta, text);
      if (data) {
        town = new Town(meta, data);
        status = 'loaded';
      } else {
        this.write(`${this.key}.bad`, text);
        town = new Town(meta);
        status = 'reset';
      }
    }
    town.onChange(() => this.save(town));
    if (status !== 'loaded') this.save(town);
    return { town, status };
  }

  save(town: Town) {
    this.write(this.key, JSON.stringify(town.state));
  }
  clear() {
    try {
      this.storage.removeItem(this.key);
    } catch {
      /* storage unavailable: nothing to clear */
    }
  }

  // Storage can throw (private mode, quota): the game must keep running without saves.
  private read(): string | null {
    try {
      return this.storage.getItem(this.key);
    } catch {
      return null;
    }
  }
  private write(key: string, value: string) {
    try {
      this.storage.setItem(key, value);
    } catch {
      /* storage full or blocked: play on unsaved */
    }
  }
}
