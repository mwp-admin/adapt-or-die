// Debug tag toggles. Forcing adds one reference to the TagSet (so a skill's own
// `invulnerable` is unaffected), and releasing removes exactly that reference.
import type { Character } from '../core';

export class TagForcer {
  private forced = new Map<string, () => void>();
  private ch: Character | null = null;

  /** Switching characters releases everything forced on the old one. */
  attach(ch: Character | null): void {
    if (ch === this.ch) return;
    this.releaseAll();
    this.ch = ch;
  }

  isForced(tag: string): boolean {
    return this.forced.has(tag);
  }

  list(): string[] {
    return [...this.forced.keys()].sort();
  }

  toggle(tag: string): boolean {
    if (this.forced.has(tag)) {
      this.forced.get(tag)!();
      this.forced.delete(tag);
      return false;
    }
    if (!this.ch) return false;
    this.forced.set(tag, this.ch.tags.add(tag));
    return true;
  }

  releaseAll(): void {
    for (const remove of this.forced.values()) remove();
    this.forced.clear();
  }
}
