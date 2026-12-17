// TEMPORARY stand-in for rex's src/core (Character, Component, TagSet, Emitter,
// OverrideStack), same names and signatures as rex/core. When src/core lands on
// main this file becomes re-exports and nothing else in src/game changes.

export interface CharacterEvents {
  [type: string]: unknown;
  landed: { fallHeight: number };
  hitWall: Record<string, never>;
}

export type Ctor<T> = abstract new (...args: any[]) => T;

type Listener<T> = (payload: T) => void;

export class Emitter<M extends Record<string, unknown>> {
  private listeners = new Map<string, Set<Listener<never>>>();

  on<K extends keyof M & string>(type: K, cb: Listener<M[K]>): () => void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    const l = cb as Listener<never>;
    set.add(l);
    return () => set.delete(l);
  }

  emit<K extends keyof M & string>(type: K, payload: M[K]): void {
    const set = this.listeners.get(type);
    if (set) for (const cb of [...set]) (cb as Listener<M[K]>)(payload);
  }
}

/** Reference-counted tags. add() returns its matching remove. */
export class TagSet {
  private counts = new Map<string, number>();

  add(tag: string): () => void {
    this.counts.set(tag, (this.counts.get(tag) ?? 0) + 1);
    let removed = false;
    return () => {
      if (removed) return;
      removed = true;
      this.remove(tag);
    };
  }

  remove(tag: string): void {
    const n = this.counts.get(tag) ?? 0;
    if (n <= 1) this.counts.delete(tag);
    else this.counts.set(tag, n - 1);
  }

  has(tag: string): boolean {
    return this.counts.has(tag);
  }

  list(): string[] {
    return [...this.counts.keys()].sort();
  }
}

export abstract class Component {
  private _ch: Character | null = null;

  get ch(): Character {
    if (!this._ch) throw new Error(`${this.constructor.name} is not on a character`);
    return this._ch;
  }

  /** @internal called by Character.add/remove */
  _attach(ch: Character | null): void {
    this._ch = ch;
  }

  onAdded(_ch: Character): void {}
  update(_dt: number): void {}
  onRemoved(): void {}
}

/** Per-field override stack: releasing a handle restores whatever is underneath. */
export class OverrideStack {
  private fields = new Map<object, Map<string, { base: unknown; entries: { id: number; value: unknown }[] }>>();
  private nextId = 1;

  push<T extends object>(target: T, values: Partial<T>): () => void {
    const id = this.nextId++;
    let byField = this.fields.get(target);
    if (!byField) this.fields.set(target, (byField = new Map()));
    const rec = target as Record<string, unknown>;
    const keys = Object.keys(values);
    for (const key of keys) {
      let f = byField.get(key);
      if (!f) byField.set(key, (f = { base: rec[key], entries: [] }));
      const value = (values as Record<string, unknown>)[key];
      f.entries.push({ id, value });
      rec[key] = value;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      for (const key of keys) {
        const f = byField.get(key);
        if (!f) continue;
        f.entries = f.entries.filter((e) => e.id !== id);
        const top = f.entries[f.entries.length - 1];
        rec[key] = top ? top.value : f.base;
        if (!top) byField.delete(key);
      }
      if (byField.size === 0) this.fields.delete(target);
    };
  }
}

export class Character {
  readonly tags = new TagSet();
  readonly events = new Emitter<CharacterEvents>();
  readonly overrides = new OverrideStack();
  private components: Component[] = [];

  constructor(readonly defId: string = 'character') {}

  add<T extends Component>(c: T): T {
    this.components.push(c);
    c._attach(this);
    c.onAdded(this);
    return c;
  }

  get<T extends Component>(cls: Ctor<T>): T {
    const c = this.find(cls);
    if (!c) throw new Error(`${this.defId} has no ${cls.name}`);
    return c;
  }

  find<T extends Component>(cls: Ctor<T>): T | undefined {
    return this.components.find((c): c is T => c instanceof cls);
  }

  update(dt: number): void {
    for (const c of [...this.components]) c.update(dt);
  }
}
