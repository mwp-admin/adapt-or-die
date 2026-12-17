// The data/ files as the debug panel sees them: the bundled originals plus
// in-panel edits. Every change goes through ContentStore.reload, which validates
// first and keeps the old content on error, so a bad edit never breaks the game.
import { type Content, type ContentError, type ContentStore } from '../core';

export interface DataFile {
  /** the key in the files map (as the glob produced it) */
  key: string;
  /** display name: data/skills/dash.json */
  name: string;
  edited: boolean;
}

export class LiveData {
  private base: Record<string, unknown>;
  private edits = new Map<string, unknown>();

  constructor(
    files: Record<string, unknown>,
    private store: ContentStore,
  ) {
    this.base = { ...files };
  }

  list(): DataFile[] {
    return Object.keys(this.base)
      .map((key) => ({ key, name: dataName(key), edited: this.edits.has(key) }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  files(): Record<string, unknown> {
    return { ...this.base, ...Object.fromEntries(this.edits) };
  }

  /** The bundled (or last disk-saved) value of a file: what an in-panel edit is measured against. */
  original(key: string): unknown {
    return this.base[key];
  }

  text(key: string): string {
    return JSON.stringify(this.edits.has(key) ? this.edits.get(key) : this.base[key], null, 2);
  }

  /** Parse + validate + reload. On any error nothing changes. */
  apply(key: string, text: string): ContentError[] {
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return [{ file: dataName(key), path: '', message: `invalid JSON: ${(e as Error).message}` }];
    }
    const errors = this.store.reload({ ...this.files(), [key]: json });
    if (errors.length === 0) this.edits.set(key, json);
    return errors;
  }

  /** Back to the bundled (or last saved-on-disk) version. */
  revert(key: string): ContentError[] {
    if (!this.edits.has(key)) return [];
    const files = this.files();
    files[key] = this.base[key];
    const errors = this.store.reload(files);
    if (errors.length === 0) this.edits.delete(key);
    return errors;
  }

  /**
   * Dev only: a file changed on disk. Disk wins over a panel edit of the same file.
   * `name` is the data/-relative display name (data/skills/dash.json).
   */
  fromDisk(name: string, json: unknown): ContentError[] {
    const key = Object.keys(this.base).find((k) => dataName(k) === name) ?? name;
    const files = this.files();
    files[key] = json;
    const errors = this.store.reload(files);
    if (errors.length === 0) {
      this.base[key] = json;
      this.edits.delete(key);
    }
    return errors;
  }
}

/** `../../../data/skills/dash.json` or `skills/dash.json` → `data/skills/dash.json` */
export function dataName(key: string): string {
  return `data/${key.replace(/^.*?data\//, '')}`;
}

/** Every tag the content mentions, plus the status tags the runtime sets. For the toggle list. */
export function knownTags(content: Content): string[] {
  const tags = new Set(['grounded', 'airborne', 'invulnerable', 'god', 'passThrough']);
  for (const ch of content.characters.values()) ch.tags.forEach((t) => tags.add(t));
  for (const s of content.skills.values()) {
    s.tags.forEach((t) => tags.add(t));
    s.requires?.forEach((t) => tags.add(t.replace(/^!/, '')));
    // only data-less state tags (`invulnerable: true`); forcing `velocity` without data means nothing
    for (const st of s.states) for (const [t, data] of Object.entries(st.tags ?? {})) if (data === true) tags.add(t);
  }
  return [...tags].sort();
}
