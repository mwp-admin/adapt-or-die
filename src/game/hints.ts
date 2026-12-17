import type { HintDefn, HintsTuning } from '../core/content/schema';

/** What a hint trigger needs to know about a `damaged` event. */
export interface HintEvent {
  /** the victim is the player */
  onPlayer: boolean;
  /** the player's own attack dealt it */
  byPlayer: boolean;
  /** the resist multiplier the hit met (absent = 1) */
  mul?: number;
}

export interface Hint extends HintDefn {
  id: string;
}

/**
 * One-time tips (data/tuning/hints.json): the first time a trigger fires in a run it hands back the hint to show,
 * and never again until `reset` (a restart). Drawing is `Fx.hint`; this only decides when.
 */
export class Hints {
  private shown = new Set<string>();

  constructor(private tuning: () => HintsTuning) {}

  onDamaged(e: HintEvent): Hint | null {
    if (e.onPlayer || !e.byPlayer) return null;
    const trigger = (e.mul ?? 1) < 1 ? 'resisted' : null;
    if (!trigger) return null;
    for (const [id, def] of Object.entries(this.tuning().list)) {
      if (def.on !== trigger || this.shown.has(id)) continue;
      this.shown.add(id);
      return { id, ...def };
    }
    return null;
  }

  /** A germ of this kind just appeared: its `spawn` hint, once per run. */
  onSpawn(germ: string): Hint | null {
    for (const [id, def] of Object.entries(this.tuning().list)) {
      if (def.on !== 'spawn' || def.germ !== germ || this.shown.has(id)) continue;
      this.shown.add(id);
      return { id, ...def };
    }
    return null;
  }

  reset(): void {
    this.shown.clear();
  }
}
