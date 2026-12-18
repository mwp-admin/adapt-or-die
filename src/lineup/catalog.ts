// What ?lineup shows: one entry per model file, sorted into the types the presentation batches work in.
// Every model the game uses, plus every model art/manifest.json lists (new ones, with their status next to the old).
import type { CharacterDef } from '../core/content/schema';
import type { HeldDef } from '../meta/schema';

export const TYPES = ['town', 'prop', 'boss', 'germ', 'weapon', 'knight', 'unused'] as const;
export type LineupType = (typeof TYPES)[number];
export const BATCH_OF: Record<LineupType, string> = { knight: 'knight', weapon: 'knight', germ: 'germs', boss: 'boss', town: 'town', prop: 'props', unused: 'unused' };

export interface Entry {
  id: string;
  type: LineupType;
  batch: string;
  /** path under public/ */
  file: string;
  /** how it is built: a character body with clips, a held weapon, a town/level model fitted to a footprint, or the file as it is */
  kind: 'character' | 'weapon' | 'fit' | 'raw';
  /** manifest status (concept / approved / in-game), when there is one */
  status?: string;
  /** character id, weapon id */
  ref?: string;
  /** `fit`: the footprint (w x d metres) the game fits it to */
  fit?: { w: number; d: number };
  /** `fit`: the dressing prop's glow */
  glow?: number;
  /** `raw`: shown this tall (metres): the budget class's height */
  height?: number;
  /** the reference knight the sheet adds when it holds no knight of its own */
  scaleRef?: boolean;
}

export interface CatalogInput {
  characters: readonly CharacterDef[];
  weapons: readonly { id: string; name: string; held?: HeldDef }[];
  town: {
    tree: { id: string; model: string; radius: number };
    gate: { id: string; model: string; w: number; d: number };
    buildings: readonly { id: string; model: string; w: number; d: number }[];
  };
  props: readonly { id: string; model: string; size: readonly [number, number]; glow: number; landmark?: { size: readonly [number, number] } }[];
  /** every GLB path under public/ (e.g. models/knight_3d.glb) */
  files: readonly string[];
  /** parsed art/manifest.json, if there is one */
  manifest?: unknown;
  /** art/legacy.json's keys (public/models/...): the models from before the manifest */
  legacy?: readonly string[];
  /** art/budgets.json `models`: the height of each class */
  classHeights?: Record<string, number>;
}

/** art/budgets.json's model classes as lineup types */
const TYPE_OF_CLASS: Record<string, LineupType> = { hero: 'knight', boss: 'boss', germ: 'germ', prop: 'prop', building: 'town' };

interface ManifestRow {
  id: string;
  file: string;
  /** the lineup type its `class` stands for (a model row) */
  type?: LineupType;
  class?: string;
  batch?: string;
  status?: string;
}

/** The model rows of a manifest: its `assets` (or the top-level array) with a .glb `file`. A shape that is not recognised gives none. */
export function manifestRows(manifest: unknown): ManifestRow[] {
  const list = Array.isArray(manifest) ? manifest : (manifest as { assets?: unknown } | null)?.assets;
  if (!Array.isArray(list)) return [];
  const rows: ManifestRow[] = [];
  for (const a of list as Record<string, unknown>[]) {
    const file = [a.file, a.path, a.glb, a.output].find((f): f is string => typeof f === 'string' && f.endsWith('.glb'));
    if (!file) continue;
    const cls = typeof a.class === 'string' ? a.class : undefined;
    const direct = (TYPES as readonly string[]).includes(a.type as string) ? (a.type as LineupType) : undefined;
    rows.push({
      file: file.replace(/^public\//, ''),
      id: typeof a.id === 'string' ? a.id : file,
      type: direct ?? (cls ? TYPE_OF_CLASS[cls] : undefined),
      class: cls,
      batch: typeof a.batch === 'string' ? a.batch : undefined,
      status: typeof a.status === 'string' ? a.status : undefined,
    });
  }
  return rows;
}

const avg = (r: readonly [number, number]): number => (r[0] + r[1]) / 2;

/** Every model the game uses, as entries; then the GLBs nothing references (`unused`). */
export function buildCatalog(i: CatalogInput): Entry[] {
  const out: Entry[] = [];
  const used = new Set<string>();
  const add = (e: Omit<Entry, 'batch'>): void => {
    out.push({ ...e, batch: BATCH_OF[e.type] });
    used.add(e.file);
  };
  for (const c of i.characters) {
    const file = c.model?.glb?.file;
    if (!file || c.tags.includes('dummy')) continue;
    const type: LineupType = c.tags.includes('player') ? 'knight' : c.tags.includes('boss') ? 'boss' : 'germ';
    add({ id: c.id, type, file, kind: 'character', ref: c.id });
  }
  for (const w of i.weapons) if (w.held) add({ id: `weapon_${w.id}`, type: 'weapon', file: w.held.file, kind: 'weapon', ref: w.id });
  const t = i.town;
  add({ id: t.tree.id, type: 'town', file: t.tree.model, kind: 'fit', fit: { w: t.tree.radius * 2, d: t.tree.radius * 2 } });
  add({ id: t.gate.id, type: 'town', file: t.gate.model, kind: 'fit', fit: { w: t.gate.w, d: t.gate.d } });
  for (const b of t.buildings) add({ id: b.id, type: 'town', file: b.model, kind: 'fit', fit: { w: b.w, d: b.d } });
  for (const p of i.props) {
    const s = avg(p.size);
    out.push({ id: p.id, type: 'prop', batch: 'props', file: p.model, kind: 'fit', fit: { w: s, d: s }, glow: p.glow });
    if (p.landmark) {
      const l = avg(p.landmark.size);
      out.push({ id: `${p.id}_landmark`, type: 'prop', batch: 'props', file: p.model, kind: 'fit', fit: { w: l, d: l }, glow: p.glow });
    }
    used.add(p.model);
  }
  for (const f of [...i.files].sort()) {
    if (used.has(f)) continue;
    out.push({ id: f.replace(/^models\//, '').replace(/\.glb$/, ''), type: 'unused', batch: 'unused', file: f, kind: 'raw' });
  }

  // the manifest's rows: a model the game uses takes the row's status (and batch); any other is a new model, shown at its class height
  for (const r of manifestRows(i.manifest)) {
    const known = out.filter((e) => e.file === r.file);
    for (const e of known) {
      e.status = r.status;
      if (e.type === 'unused' && r.type) Object.assign(e, { type: r.type, batch: BATCH_OF[r.type] });
      if (r.batch) e.batch = r.batch;
    }
    if (known.length) continue;
    const type = r.type ?? 'unused';
    out.push({ id: r.id, type, batch: r.batch ?? BATCH_OF[type], file: r.file, kind: 'raw', status: r.status, height: r.class ? i.classHeights?.[r.class] : undefined });
  }
  // what the game uses and the manifest never heard of is from before it
  const legacy = new Set((i.legacy ?? []).map((f) => f.replace(/^public\//, '')));
  for (const e of out) if (e.type !== 'unused' && !e.status && legacy.has(e.file)) e.status = 'legacy';
  return out;
}

export interface Filter {
  /** type names (town, prop, boss, germ, weapon, knight, unused) */
  types: string[];
  /** batch names (knight, germs, boss, town, props) or their numbers 1-5 */
  batches: string[];
  ids: string[];
}

const BATCH_NUMBERS: Record<string, string> = { '1': 'knight', '2': 'germs', '3': 'boss', '4': 'town', '5': 'props' };

const list = (v: string | null): string[] => (v ? v.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean) : []);

/** `?type=germ,boss`, `?batch=2`, `?id=chaser,brute` */
export function filterFromQuery(q: URLSearchParams): Filter {
  return { types: list(q.get('type')), batches: list(q.get('batch')).map((b) => BATCH_NUMBERS[b] ?? b), ids: list(q.get('id')) };
}

export const isFiltered = (f: Filter): boolean => f.types.length + f.batches.length + f.ids.length > 0;

export function applyFilter(entries: readonly Entry[], f: Filter): Entry[] {
  return entries.filter((e) => (!f.types.length || f.types.includes(e.type)) && (!f.batches.length || f.batches.includes(e.batch.toLowerCase())) && (!f.ids.length || f.ids.includes(e.id.toLowerCase())));
}

/**
 * The order on the sheet: groups in TYPES order, the knight in the middle. A sheet without the knight gets the reference
 * one (`knight`, from the whole catalog), so size is always judged against it.
 */
export function arrange(entries: readonly Entry[], knight?: Entry): Entry[] {
  const rest = entries.filter((e) => e.type !== 'knight').sort((a, b) => TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
  const own = entries.find((e) => e.type === 'knight');
  const middle = own ?? (knight && { ...knight, id: `${knight.id} (scale)`, scaleRef: true });
  if (!middle) return rest;
  const mid = Math.floor(rest.length / 2);
  return [...rest.slice(0, mid), middle, ...rest.slice(mid)];
}
