// Idle bodies waiting to be reused. A germ's body (model clone, materials, soft body, clips, contact shadow) is the costly part of a
// spawn, and its materials are what keep the shader programs alive: three frees a program when the last material using it is
// disposed, so a body that is built and thrown away for every germ makes the next wave compile again. Bodies go back here instead.
export interface Pooled {
  /** what the body was built for: the character id, plus anything that changes the build (an elite's size and colour) */
  readonly key: string;
  /** frees what it owns (GPU buffers, materials) for good */
  dispose(): void;
}

export class Pool<T extends Pooled> {
  private idle = new Map<string, T[]>();
  /** bodies given back, built and reused (tests, debug) */
  stats = { built: 0, reused: 0, disposed: 0 };

  /** `keep`: how many idle bodies one key holds; the rest are disposed */
  constructor(private keep: () => number) {}

  /** An idle body of this key, or null (the caller builds one). */
  take(key: string): T | null {
    const item = this.idle.get(key)?.pop() ?? null;
    if (item) this.stats.reused++;
    return item;
  }

  /** Counts a body the caller built because `take` had none. */
  built(): void {
    this.stats.built++;
  }

  /** Puts a reset body back. Past `keep` it is disposed. */
  give(item: T): void {
    const list = this.idle.get(item.key) ?? [];
    this.idle.set(item.key, list);
    if (list.length >= this.keep()) {
      item.dispose();
      this.stats.disposed++;
      return;
    }
    list.push(item);
  }

  /** idle bodies of `key` */
  count(key: string): number {
    return this.idle.get(key)?.length ?? 0;
  }

  get total(): number {
    let n = 0;
    for (const l of this.idle.values()) n += l.length;
    return n;
  }

  /** Every idle body goes; for a pool that is done with (tests). */
  clear(): void {
    for (const l of this.idle.values()) for (const i of l) i.dispose();
    this.idle.clear();
  }
}
