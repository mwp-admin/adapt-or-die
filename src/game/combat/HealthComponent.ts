import { Component, type Character } from '../../core';

export interface DamageInfo {
  /** who dealt it (null for environment / self damage) */
  source: Character | null;
  /** unit XZ direction the hit travelled, for reactions and knockback */
  dir: { x: number; z: number };
  tags: readonly string[];
  /** false: the hit did not beat the target's poise, so no stagger (Reactions skips `damaged`) */
  stagger?: boolean;
}

declare module '../../core/character' {
  interface CharacterEvents {
    damaged: { amount: number; hp: number } & DamageInfo;
    death: { source: Character | null };
  }
}

/** HP + team. Reactions (hurt/stagger/die) are rex's layer; this only reports through events. */
export class HealthComponent extends Component {
  hp: number;
  /** Hits with knockback at or below this neither stagger nor push (big germs). 0 = every hit staggers. */
  poise = 0;

  constructor(
    readonly team: string,
    public maxHp: number,
  ) {
    super();
    this.hp = maxHp;
  }

  get alive(): boolean {
    return this.hp > 0;
  }

  /** Tougher (or weaker) from now on: scales max HP and refills (wave scaling at spawn). */
  scaleMax(mul: number): void {
    this.maxHp = Math.round(this.maxHp * mul);
    this.hp = this.maxHp;
  }

  /** Full health again (run restart). Does not touch the death reaction: see `Reactions.revive`. */
  revive(): void {
    this.hp = this.maxHp;
  }

  /** Returns the damage actually dealt (0 when already dead). */
  damage(amount: number, info: DamageInfo): number {
    if (!this.alive || amount <= 0) return 0;
    // `god` (debug god mode) blocks everything. `invulnerable` (i-frames, slam armor) blocks hits, but `self` damage is a
    // cost you pay (curse drawbacks), not a hit, so it gets through.
    if (this.ch.tags.has('god')) return 0;
    if (this.ch.tags.has('invulnerable') && !info.tags.includes('self')) return 0;
    const dealt = Math.min(amount, this.hp);
    this.hp -= dealt;
    this.ch.events.emit('damaged', { amount: dealt, hp: this.hp, ...info });
    if (!this.alive) this.ch.events.emit('death', { source: info.source });
    return dealt;
  }
}
