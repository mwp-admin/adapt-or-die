// Wave director: reads data/tuning/waves.json and asks the world to spawn germs.
// Pure (no three, no DOM): main.ts passes `spawn`, `pickPoint`, `alive` and draws `pending` as tells.
import type { Tuning } from '../core/content/schema';

export type WavesDef = Tuning['waves'];

export interface Pending {
  id: string;
  x: number;
  z: number;
  /** seconds until the germ appears */
  left: number;
  /** HP multiplier it will spawn with */
  hpMul: number;
}

export interface DirectorHooks {
  /** Puts a germ in the world. */
  spawn(id: string, x: number, z: number, hpMul: number): void;
  /** A floor point at least `minDist` from the player, or null if none was found. */
  pickPoint(minDist: number): { x: number; z: number } | null;
  /** Germs alive now (spawned ones, not tells). */
  alive(): number;
  /** False while the run is over or paused. */
  active(): boolean;
  waveStart?(wave: number, total: number): void;
  cleared?(wave: number): void;
}

/** What wave `n` (0-based) holds: counts per germ and the HP multiplier. */
export function waveContents(def: WavesDef, n: number): { counts: [string, number][]; hpMul: number } {
  const last = def.list.length - 1;
  if (n <= last) return { counts: Object.entries(def.list[n]!), hpMul: 1 };
  const over = n - last;
  const counts = Object.entries(def.list[last]!);
  if (!def.afterLast.repeatLast) return { counts: [], hpMul: 1 };
  // every `addOneEvery` waves past the list, one more germ, handed to each kind in turn
  const extra = Math.floor(over / def.afterLast.addOneEvery);
  for (let i = 0; i < extra && counts.length > 0; i++) counts[i % counts.length]![1]++;
  return { counts, hpMul: def.afterLast.hpMulPerWave ** over };
}

export class WaveDirector {
  /** waves started so far (the HUD's "wave N") */
  wave = 0;
  /** tells on the floor, waiting to become germs */
  readonly pending: Pending[] = [];
  /** seconds to the next wave */
  private timer: number;
  private clearedAnnounced = true;
  private clearedWait = Infinity;

  constructor(
    private waves: () => WavesDef,
    private hooks: DirectorHooks,
  ) {
    this.timer = waves().firstDelay;
  }

  /** Back to before wave 1 (run restart). */
  reset(): void {
    this.wave = 0;
    this.pending.length = 0;
    this.timer = this.waves().firstDelay;
    this.clearedAnnounced = true;
    this.clearedWait = Infinity;
  }

  /** Call once per fixed step. */
  update(dt: number): void {
    if (!this.hooks.active()) return;
    const def = this.waves();
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const p = this.pending[i]!;
      p.left -= dt;
      if (p.left > 0) continue;
      this.pending.splice(i, 1);
      this.hooks.spawn(p.id, p.x, p.z, p.hpMul);
    }
    const idle = this.pending.length === 0 && this.hooks.alive() === 0;
    if (this.wave > 0 && idle && !this.clearedAnnounced) {
      this.clearedAnnounced = true;
      this.clearedWait = def.nextWhenClearedAfter;
      this.hooks.cleared?.(this.wave);
    }
    this.timer -= dt;
    this.clearedWait -= dt;
    if (this.timer <= 0 || this.clearedWait <= 0) this.start(def);
  }

  private start(def: WavesDef): void {
    const { counts, hpMul } = waveContents(def, this.wave);
    this.wave++;
    this.timer = def.nextAfter;
    this.clearedWait = Infinity;
    this.clearedAnnounced = false;
    let total = 0;
    for (const [id, n] of counts) {
      for (let i = 0; i < n; i++) {
        const at = this.hooks.pickPoint(def.spawnMinDist);
        if (!at) continue;
        this.pending.push({ id, x: at.x, z: at.z, left: def.spawnTell, hpMul });
        total++;
      }
    }
    this.hooks.waveStart?.(this.wave, total);
  }
}
