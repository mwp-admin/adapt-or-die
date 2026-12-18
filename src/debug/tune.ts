// Live tuning: sliders over the numbers that decide feel. A tunable is only a pointer
// (file + path) into data/; the value, and the slider range around it, are read from the
// loaded data, never copied here. Every change goes through LiveData.apply, so it is
// validated and hot-reloaded like any other panel edit (and a bad value changes nothing).
import type { ContentError } from '../core';
import { DEFAULT_STATS } from '../game/stats';
import { type LiveData, dataName } from './liveData';

/** Where a number lives: a data/-relative file and a dotted path into its JSON (see `getAt`). */
export interface Target {
  file: string;
  path: string;
}

export interface Tunable {
  id: string;
  group: string;
  label: string;
  /** All of these are set together; the first one is the one shown. */
  targets: Target[];
  /** Slider range as multiples of the original value. Default 0.25..3. */
  range?: [number, number];
  step?: number;
  /** Shown when the file doesn't set it (the code's default). */
  fallback?: number;
  unit?: string;
}

const at = (file: string, path: string): Target => ({ file, path });
const skill = (name: string, path: string): Target => at(`skills/${name}.json`, path);
const stat = (ch: string, key: string): Target => at(`characters/${ch}.json`, `stats.${key}`);
/** A telegraph's wind-up: the state's duration and the vfx that play along with it, kept in step. */
const windup = (name: string, vfxCount: number): Target[] => [
  skill(name, 'states.tell.duration'),
  ...Array.from({ length: vfxCount }, (_, i) => skill(name, `states.tell.effects.${i}.duration`)),
];

export const TUNABLES: Tunable[] = [
  { id: 'player.moveSpeed', group: 'Player', label: 'move speed', unit: 'm/s', targets: [stat('player', 'moveSpeed')] },
  { id: 'player.accel', group: 'Player', label: 'acceleration', unit: 'm/s²', targets: [stat('player', 'accel')] },
  { id: 'player.decel', group: 'Player', label: 'stop braking', unit: 'm/s²', targets: [stat('player', 'decel')] },
  { id: 'player.turnBoost', group: 'Player', label: 'reverse snap (accel × at 180°)', range: [0.5, 3], targets: [stat('player', 'turnBoost')] },
  { id: 'player.turnRate', group: 'Player', label: 'body turn rate', unit: 'rad/s', targets: [stat('player', 'turnRate')] },
  { id: 'player.maxHp', group: 'Player', label: 'max HP', targets: [stat('player', 'maxHp')] },
  { id: 'dash.speed', group: 'Dash', label: 'dash speed', unit: 'm/s', targets: [skill('dash', 'states.dash.tags.velocity.forward')] },
  { id: 'dash.time', group: 'Dash', label: 'dash time (distance = speed × time)', unit: 's', targets: [skill('dash', 'states.dash.duration')] },
  { id: 'dash.cooldown', group: 'Dash', label: 'dash cooldown', unit: 's', targets: [skill('dash', 'cooldown')] },

  { id: 'swing1.damage', group: 'Swings', label: 'hit 1 damage', targets: [skill('swing_1', 'states.strike.effects.swing.damage')] },
  { id: 'swing2.damage', group: 'Swings', label: 'hit 2 damage', targets: [skill('swing_2', 'states.1.effects.0.damage')] },
  { id: 'swing3.damage', group: 'Swings', label: 'finisher damage', targets: [skill('swing_3', 'states.1.effects.0.damage')] },
  { id: 'swing1.windup', group: 'Swings', label: 'hit 1+2 windup', unit: 's', targets: [skill('swing_1', 'states.windup.duration')] },
  { id: 'swing1.strike', group: 'Swings', label: 'hit 1+2 strike', unit: 's', targets: [skill('swing_1', 'states.strike.duration')] },
  { id: 'swing1.recover', group: 'Swings', label: 'hit 1+2 recover (locked)', unit: 's', targets: [skill('swing_1', 'states.recover.duration')] },
  { id: 'swing1.follow', group: 'Swings', label: 'hit 1+2 follow (cancelable)', unit: 's', targets: [skill('swing_1', 'states.follow.duration')] },
  { id: 'swing3.windup', group: 'Swings', label: 'finisher windup', unit: 's', targets: [skill('swing_3', 'states.0.duration')] },
  { id: 'swing3.strike', group: 'Swings', label: 'finisher strike', unit: 's', targets: [skill('swing_3', 'states.1.duration')] },
  { id: 'swing3.recover', group: 'Swings', label: 'finisher recover (locked)', unit: 's', targets: [skill('swing_3', 'states.2.duration')] },
  { id: 'swing3.follow', group: 'Swings', label: 'finisher follow (cancelable)', unit: 's', targets: [skill('swing_3', 'states.3.duration')] },

  { id: 'chaser.moveSpeed', group: 'Germs', label: 'chaser move speed', unit: 'm/s', targets: [stat('chaser', 'moveSpeed')] },
  { id: 'spitter.moveSpeed', group: 'Germs', label: 'spitter move speed', unit: 'm/s', targets: [stat('spitter', 'moveSpeed')] },
  { id: 'brute.moveSpeed', group: 'Germs', label: 'brute move speed', unit: 'm/s', targets: [stat('brute', 'moveSpeed')] },
  { id: 'chaser.windup', group: 'Germ wind-ups', label: 'chaser bite wind-up', unit: 's', targets: windup('bite_lunge', 3) },
  { id: 'spitter.windup', group: 'Germ wind-ups', label: 'spitter spit wind-up', unit: 's', targets: windup('spit', 2) },
  { id: 'brute.windup', group: 'Germ wind-ups', label: 'brute smash wind-up', unit: 's', targets: windup('brute_smash', 3) },
  { id: 'chaser.damage', group: 'Germ attacks', label: 'chaser bite damage', targets: [skill('bite_lunge', 'states.bite.effects.swing.damage')] },
  { id: 'brute.damage', group: 'Germ attacks', label: 'brute smash damage', targets: [skill('brute_smash', 'states.smash.effects.swing.damage')] },
  { id: 'spit.damage', group: 'Germ attacks', label: 'spit damage', targets: [skill('spit', 'states.shoot.effects.projectile.damage')] },
  { id: 'spit.speed', group: 'Germ attacks', label: 'spit projectile speed', unit: 'm/s', targets: [skill('spit', 'states.shoot.effects.projectile.speed')] },

  {
    id: 'knockScale',
    group: 'Knockback',
    label: 'knockback scale (everyone; m per point)',
    range: [0, 4],
    fallback: DEFAULT_STATS.knockScale,
    targets: ['player', 'chaser', 'spitter', 'brute'].map((c) => stat(c, 'knockScale')),
  },

  { id: 'pack.tell', group: 'Spawning', label: 'spawn tell', unit: 's', targets: [at('tuning/packs.json', 'spawnTell')] },
  { id: 'pack.mindist', group: 'Spawning', label: 'germs appear this far from you', unit: 'm', range: [0, 14], targets: [at('tuning/packs.json', 'minDist')] },

  { id: 'look.exposure', group: 'Look', label: 'exposure', range: [0.5, 1.8], targets: [at('tuning/scene.json', 'renderer.exposure')] },
  { id: 'look.key', group: 'Look', label: 'key light (warm, from above)', range: [0, 2.5], targets: [at('tuning/scene.json', 'lights.key.intensity')] },
  { id: 'look.hemi', group: 'Look', label: 'sky light (cool pink)', range: [0, 2.5], targets: [at('tuning/scene.json', 'lights.hemi.intensity')] },
  { id: 'look.rim', group: 'Look', label: 'rim light (from behind)', range: [0, 3], targets: [at('tuning/scene.json', 'lights.rim.intensity')] },
  { id: 'look.bloom', group: 'Look', label: 'bloom strength', range: [0, 3], targets: [at('tuning/scene.json', 'post.bloom.strength')] },
  { id: 'look.bloomThreshold', group: 'Look', label: 'bloom threshold (only brighter glows)', range: [0.3, 1.6], targets: [at('tuning/scene.json', 'post.bloom.threshold')] },
  { id: 'look.vignette', group: 'Look', label: 'vignette', range: [0, 2], targets: [at('tuning/scene.json', 'post.vignette.strength')] },
  { id: 'look.fogNear', group: 'Look', label: 'fog starts', unit: 'm', range: [0.3, 2], targets: [at('tuning/scene.json', 'fog.near')] },
  { id: 'look.fogFar', group: 'Look', label: 'fog ends', unit: 'm', range: [0.5, 2], targets: [at('tuning/scene.json', 'fog.far')] },
  { id: 'look.life', group: 'Look', label: 'drifting cells speed', unit: 'm/s', range: [0, 5], targets: [at('tuning/scene.json', 'life.speed')] },
];

/** Dotted path into JSON. A segment is an object key, an array index, or (in an array) an element's `name`/`type`. */
export function getAt(root: unknown, path: string): unknown {
  let cur = root;
  for (const seg of path.split('.')) cur = step(cur, seg);
  return cur;
}

function step(cur: unknown, seg: string): unknown {
  if (Array.isArray(cur)) {
    if (/^\d+$/.test(seg)) return cur[Number(seg)];
    return cur.find((e) => e && typeof e === 'object' && ((e as Record<string, unknown>).name === seg || (e as Record<string, unknown>).type === seg));
  }
  if (cur && typeof cur === 'object') return (cur as Record<string, unknown>)[seg];
  return undefined;
}

/** Sets a number at `path`. Everything above the last key must exist; the last key is created if missing. */
export function setAt(root: unknown, path: string, value: number): boolean {
  const segs = path.split('.');
  const last = segs.pop()!;
  let parent = root;
  for (const seg of segs) parent = step(parent, seg);
  if (!parent || typeof parent !== 'object' || Array.isArray(parent)) return false;
  (parent as Record<string, unknown>)[last] = value;
  return true;
}

export interface TuneItem {
  id: string;
  group: string;
  label: string;
  unit: string;
  value: number;
  original: number;
  min: number;
  max: number;
  step: number;
  changed: boolean;
}

/** Changed values only, by file then path: what Copy JSON puts on the clipboard. */
export type TuneDiff = Record<string, Record<string, number>>;

export class Tuner {
  constructor(
    private data: LiveData,
    private specs: Tunable[] = TUNABLES,
  ) {}

  /** Every tunable whose number exists in the loaded data. */
  items(): TuneItem[] {
    const out: TuneItem[] = [];
    for (const t of this.specs) {
      const value = this.read(t, (k) => this.data.files()[k]);
      const original = this.read(t, (k) => this.data.original(k));
      if (value === undefined || original === undefined) continue;
      const [lo, hi] = t.range ?? [0.25, 3];
      const min = original * lo;
      const max = original === 0 ? 1 : original * hi;
      out.push({
        id: t.id,
        group: t.group,
        label: t.label,
        unit: t.unit ?? '',
        value,
        original,
        min,
        max,
        step: t.step ?? niceStep(max - min),
        changed: !same(value, original),
      });
    }
    return out;
  }

  /** Sets one tunable everywhere it points. Nothing changes if the data rejects it. */
  set(id: string, value: number): ContentError[] {
    const t = this.spec(id);
    if (!t || !Number.isFinite(value)) return [];
    // every tunable is a speed, time, damage or rate: the schema would let a negative through and break the sim
    if (value < 0) return [{ file: `data/${t.targets[0]!.file}`, path: t.targets[0]!.path, message: 'must be 0 or more' }];
    const byFile = new Map<string, unknown>();
    for (const tg of t.targets) {
      const key = this.keyOf(tg.file);
      if (!key) return [{ file: `data/${tg.file}`, path: tg.path, message: 'file not found' }];
      const json = byFile.get(key) ?? structuredClone(this.data.files()[key]);
      if (!setAt(json, tg.path, value)) return [{ file: `data/${tg.file}`, path: tg.path, message: 'path not found' }];
      byFile.set(key, json);
    }
    for (const [key, json] of byFile) {
      const errors = this.data.apply(key, JSON.stringify(json));
      if (errors.length) return errors;
    }
    return [];
  }

  reset(id: string): ContentError[] {
    const t = this.spec(id);
    if (!t) return [];
    for (const key of new Set(t.targets.map((tg) => this.keyOf(tg.file)))) {
      if (!key) continue;
      // put back just these numbers, so other edits to the same file stay
      const json = structuredClone(this.data.files()[key]);
      const orig = this.data.original(key);
      for (const tg of t.targets) if (this.keyOf(tg.file) === key) restore(json, orig, tg.path);
      const errors = this.data.apply(key, JSON.stringify(json));
      if (errors.length) return errors;
    }
    return [];
  }

  resetAll(): void {
    for (const it of this.items()) if (it.changed) this.reset(it.id);
  }

  diff(): TuneDiff {
    const out: TuneDiff = {};
    for (const t of this.specs) {
      for (const tg of t.targets) {
        const key = this.keyOf(tg.file);
        if (!key) continue;
        const now = getAt(this.data.files()[key], tg.path);
        const was = getAt(this.data.original(key), tg.path);
        if (typeof now !== 'number' || same(now, typeof was === 'number' ? was : t.fallback)) continue;
        (out[dataName(key)] ??= {})[tg.path] = now;
      }
    }
    return out;
  }

  copyText(): string {
    return JSON.stringify(this.diff(), null, 2);
  }

  private spec(id: string): Tunable | undefined {
    return this.specs.find((t) => t.id === id);
  }

  private keyOf(file: string): string | undefined {
    return Object.keys(this.data.files()).find((k) => dataName(k) === `data/${file}`);
  }

  private read(t: Tunable, from: (key: string) => unknown): number | undefined {
    const tg = t.targets[0]!;
    const key = this.keyOf(tg.file);
    if (!key) return undefined;
    const v = getAt(from(key), tg.path);
    return typeof v === 'number' ? v : t.fallback;
  }
}

/** Copies the number at `path` from `orig` into `json` (removing it if the original never had it). */
function restore(json: unknown, orig: unknown, path: string): void {
  const was = getAt(orig, path);
  const segs = path.split('.');
  const last = segs.pop()!;
  let parent = json;
  for (const seg of segs) parent = step(parent, seg);
  if (!parent || typeof parent !== 'object' || Array.isArray(parent)) return;
  if (typeof was === 'number') (parent as Record<string, unknown>)[last] = was;
  else delete (parent as Record<string, unknown>)[last];
}

function same(a: number, b: number | undefined): boolean {
  return b !== undefined && Math.abs(a - b) < 1e-9;
}

/** A power-of-ten step giving roughly 100..1000 slider positions. */
function niceStep(span: number): number {
  if (!(span > 0)) return 0.01;
  return 10 ** Math.floor(Math.log10(span / 100));
}
