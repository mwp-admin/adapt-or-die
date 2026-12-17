// One run = player alive until death. Owns the state the HUD and the wave director read
// (`state`, `time`, `kills`) and the one restart() everything goes through.
// Pure (no three, no DOM): main.ts passes `reset` for the world side (germs, gems, position).
import { ActionController, Adaptations, type Character, Reactions } from '../core';
import { HealthComponent } from './combat/HealthComponent';
import { StatusComponent } from './effects/status';

export type RunState = 'playing' | 'dead';

/** Puts the player back to a fresh start: no action, statuses or adaptations, full HP, alive. */
export function resetPlayer(ch: Character): void {
  ch.get(ActionController).forceEnd('interrupted');
  ch.find(StatusComponent)?.clear();
  ch.get(Adaptations).clear();
  ch.get(Reactions).revive();
  ch.get(HealthComponent).revive();
}

export class Run {
  state: RunState = 'playing';
  /** seconds survived this run */
  time = 0;
  kills = 0;
  private onDead: (() => void)[] = [];
  private onRestart: (() => void)[] = [];

  /** `reset` puts the world back (clear germs and gems, move the player to the room start). It runs after `resetPlayer`. */
  constructor(
    private player: Character,
    private reset: () => void,
  ) {
    // The run is over the moment the player dies (waves stop); the screen waits for the die skill to finish.
    player.events.on('death', () => (this.state = 'dead'));
    player.events.on('despawn', () => this.onDead.forEach((f) => f()));
  }

  get dead(): boolean {
    return this.state === 'dead';
  }

  /** Call once per fixed step. */
  step(dt: number): void {
    if (this.state === 'playing') this.time += dt;
  }

  /** A germ died to the player. */
  countKill(): void {
    if (this.state === 'playing') this.kills++;
  }

  /** The die skill has finished: show the death screen. */
  onDeath(f: () => void): void {
    this.onDead.push(f);
  }

  /** The run was reset: waves start over. */
  onRestarted(f: () => void): void {
    this.onRestart.push(f);
  }

  restart(): void {
    resetPlayer(this.player);
    this.reset();
    this.state = 'playing';
    this.time = 0;
    this.kills = 0;
    this.onRestart.forEach((f) => f());
  }
}
