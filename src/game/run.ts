// One run = from the start chamber until the player dies or reaches the boss chamber. Owns the state the HUD and the chamber
// fights read (`state`, `time`, `kills`, `chambers`) and the one restart() everything goes through.
// Pure (no three, no DOM): main.ts passes `reset` for the world side (germs, gems, position).
import { ActionController, Adaptations, type Character, Reactions } from '../core';
import { HealthComponent } from './combat/HealthComponent';
import { StatusComponent } from './effects/status';

export type RunState = 'playing' | 'dead' | 'won';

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
  /** fought chambers cleared this run */
  chambers = 0;
  private onWon: (() => void)[] = [];
  private onDead: (() => void)[] = [];
  private onRestart: (() => void)[] = [];
  private onNextLeg: (() => void)[] = [];

  /** `reset` puts the world back (clear germs and gems, move the player to the room start). It runs after `resetPlayer`. */
  constructor(
    private player: Character,
    private reset: () => void,
    /** the world half of the next leg of a chained run: a new level, the player (HP, build, ore) carried over */
    private nextWorld: () => void = reset,
  ) {
    // The run is over the moment the player dies (fights stop); the screen waits for the die skill to finish.
    player.events.on('death', () => {
      if (this.state === 'playing') this.state = 'dead'; // a win already counted stays a win
    });
    player.events.on('despawn', () => this.state === 'dead' && this.onDead.forEach((f) => f()));
  }

  get dead(): boolean {
    return this.state === 'dead';
  }

  /** Dead or won: the fights, the clock and the music stop. */
  get over(): boolean {
    return this.state !== 'playing';
  }

  /** The player reached the boss chamber. Ignored once the run is over (a win after the death throes would be a lie). */
  win(): void {
    if (this.state !== 'playing') return;
    this.state = 'won';
    this.onWon.forEach((f) => f());
  }

  onWin(f: () => void): void {
    this.onWon.push(f);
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

  /** The run was reset: a new level starts. */
  onRestarted(f: () => void): void {
    this.onRestart.push(f);
  }

  /**
   * The boss is down and the player goes on: a new level, the same run. The clock, kills and chambers keep counting, the player
   * keeps their HP and build (no `resetPlayer`), and `onLeg` listeners hear of it. Only after a win.
   */
  nextLeg(): void {
    if (this.state !== 'won') return;
    this.nextWorld();
    this.state = 'playing';
    this.onNextLeg.forEach((f) => f());
  }

  onLeg(f: () => void): void {
    this.onNextLeg.push(f);
  }

  restart(): void {
    resetPlayer(this.player);
    this.reset();
    this.state = 'playing';
    this.time = 0;
    this.kills = 0;
    this.chambers = 0;
    this.onRestart.forEach((f) => f());
  }
}
