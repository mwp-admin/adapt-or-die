import type { Character } from '../../core';
import { HealthComponent } from './HealthComponent';

/** Look-and-feel sinks. The renderer plugs in; tests record. */
export interface FeelSink {
  shake(amount: number): void;
  vfx(name: string, at: { x: number; y: number; z: number }, info: { radius: number; arc: number; yaw: number; color?: string }): void;
}

/** Who is in the fight, plus the feel sinks effects write to. */
export class CombatWorld {
  readonly characters = new Set<Character>();

  constructor(readonly feel: FeelSink) {}

  add(ch: Character): void {
    this.characters.add(ch);
  }

  remove(ch: Character): void {
    this.characters.delete(ch);
  }

  /** Living characters on a different team than `owner`. */
  enemiesOf(owner: Character): Character[] {
    const team = owner.find(HealthComponent)?.team;
    const out: Character[] = [];
    for (const c of this.characters) {
      const h = c.find(HealthComponent);
      if (c !== owner && h?.alive && h.team !== team) out.push(c);
    }
    return out;
  }
}
