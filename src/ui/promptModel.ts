// The first-run control prompts without the DOM (data/tuning/prompts.json): which one is up, when it is done, what is remembered.
// Each prompt shows once, the first time it matters, then never again until `reset` (Settings). One at a time, in the data's order.
import type { PromptAction, PromptCondition, PromptDefn, PromptsTuning } from '../core/content/schema';
import type { KeyValueStorage } from '../meta/save';
import type { Device } from './inputDevice';

export const TIPS_KEY = 'adapt-or-die/tips';

/** What the game says about the moment, each frame. */
export interface PromptContext {
  scene: 'run' | 'town';
  /** a card, the pause menu, a banner or the title is covering the game: prompts hide and their clocks stop */
  blocked: boolean;
  flags: Readonly<Record<PromptCondition, boolean>>;
}

export interface PromptView {
  id: string;
  def: PromptDefn;
  /** the player just did it: the prompt ticks and fades */
  done: boolean;
}

/** Remembered ids only; anything else in storage is ignored, so a hand-edited value can't break the game. */
export function loadSeen(storage: KeyValueStorage | null): Set<string> {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(TIPS_KEY) ?? 'null');
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/** How long the tick shows after the player does the thing (s). */
export const DONE_LINGER = 0.7;

export class Prompts {
  private seen: Set<string>;
  private held = new Map<string, number>();
  private active: { id: string; age: number; doneFor: number } | null = null;
  private scene: 'run' | 'town' = 'town';

  constructor(
    private readonly tuning: () => PromptsTuning,
    private readonly storage: KeyValueStorage | null = null,
    /** the glyph set in use: a prompt with no glyphs for it waits until the device changes */
    private readonly device: () => Device = () => 'kb',
  ) {
    this.seen = loadSeen(storage);
  }

  /** The prompt on screen, or null. */
  get current(): PromptView | null {
    const a = this.active;
    const def = a && this.tuning().list[a.id];
    return a && def ? { id: a.id, def, done: a.doneFor > 0 } : null;
  }

  hasSeen(id: string): boolean {
    return this.seen.has(id);
  }

  /** The player did `action` (moved, dashed, pressed E...). It completes the prompt on screen, and a prompt not shown yet never shows. */
  did(action: PromptAction): void {
    for (const [id, def] of Object.entries(this.tuning().list)) {
      if (def.done !== action || this.seen.has(id) || (def.scene !== 'any' && def.scene !== this.scene)) continue;
      this.remember(id);
      if (this.active?.id === id) this.active.doneFor = DONE_LINGER;
    }
  }

  update(dt: number, ctx: PromptContext): void {
    this.scene = ctx.scene;
    const a = this.active;
    if (a) {
      if (a.doneFor > 0) {
        if ((a.doneFor -= dt) <= 0) this.active = null;
      } else if (!ctx.blocked && (a.age += dt) >= (this.tuning().list[a.id]?.life ?? 0)) {
        this.remember(a.id); // ignored for its whole life: it was shown, so it is not shown again
        this.active = null;
      }
      return;
    }
    const dev = this.device();
    for (const [id, def] of Object.entries(this.tuning().list)) {
      if (this.seen.has(id) || (def.scene !== 'any' && def.scene !== ctx.scene)) continue;
      const ready = !ctx.blocked && def.requires.every((r) => this.seen.has(r)) && def.when.every((c) => ctx.flags[c]) && (dev === 'pad' ? def.pad : def.kb).length > 0;
      const t = ready ? (this.held.get(id) ?? 0) + dt : 0;
      this.held.set(id, t);
      if (ready && t >= def.after) {
        this.active = { id, age: 0, doneFor: 0 };
        this.held.set(id, 0);
        return; // one at a time: the rest wait their turn
      }
    }
  }

  /** Settings → "Show tips again": forget everything, so the prompts come back as the moments do. */
  reset(): void {
    this.seen.clear();
    this.held.clear();
    this.active = null;
    try {
      this.storage?.removeItem(TIPS_KEY);
    } catch {
      /* private mode */
    }
  }

  private remember(id: string): void {
    if (this.seen.has(id)) return;
    this.seen.add(id);
    try {
      this.storage?.setItem(TIPS_KEY, JSON.stringify([...this.seen]));
    } catch {
      /* private mode: it just shows again next visit */
    }
  }
}
