import type { Character } from '../../core';
import type { StatusesTuning } from '../../core/content/schema';
import { StatusComponent } from '../effects/status';

/** Where a body is, for the particles. */
export interface StatusBody {
  ch: Character;
  /** world position of the body's feet */
  x: number;
  y: number;
  z: number;
  /** half the body's height */
  mid: number;
}

/**
 * Makes a germ's statuses readable: while one is on, its recipe (data/tuning/statuses.json `look`, a recipe of particles.json)
 * is emitted at the body every `look.every` s, in the status's colour. Frost shards, sparks, bubbles, flames.
 * The frame a status lands on a body, its `apply` beat runs once: a burst of its recipe and a sound.
 */
export class StatusLook {
  /** seconds until each character's next puff of each status */
  private next = new WeakMap<Character, Map<string, number>>();
  /** the statuses each character had last frame, to see which landed now */
  private had = new WeakMap<Character, Set<string>>();

  constructor(
    private tuning: () => StatusesTuning,
    private emit: (recipe: string, at: { x: number; y: number; z: number }, o: { color: string; scale: number }) => void,
    /** a status landed: its `apply.sfx` */
    private onApply?: (sfx: string) => void,
  ) {}

  /** One body, once a frame. */
  step(dt: number, b: StatusBody): void {
    const comp = b.ch.find(StatusComponent);
    if (!comp) return;
    const names = comp.names();
    const had = this.had.get(b.ch);
    this.had.set(b.ch, new Set(names));
    let timers = this.next.get(b.ch);
    if (!names.length) {
      timers?.clear();
      return;
    }
    if (!timers) this.next.set(b.ch, (timers = new Map()));
    const data = this.tuning().statuses;
    for (const name of names) {
      const look = data[name]?.look;
      if (!look) continue;
      const apply = data[name]?.apply;
      if (apply && !had?.has(name)) {
        this.emit(apply.recipe, { x: b.x, y: b.y + b.mid, z: b.z }, { color: look.color, scale: Math.max(0.7, b.mid / 0.55) });
        this.onApply?.(apply.sfx);
      }
      const left = (timers.get(name) ?? 0) - dt;
      if (left > 0) {
        timers.set(name, left);
        continue;
      }
      timers.set(name, left + look.every);
      this.emit(look.recipe, { x: b.x, y: b.y + b.mid, z: b.z }, { color: look.color, scale: Math.max(0.7, b.mid / 0.55) });
    }
  }
}
