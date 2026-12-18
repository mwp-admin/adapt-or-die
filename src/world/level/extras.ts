// Floor hazards and breakable cysts. Pure logic, no meshes; the LevelRuntime owns one of each.
import type { ChestDef, HazardDef } from '../../core/content/schema';
import type { Box } from './walls';

/** Anything a hazard can hurt (the player). `radius` is its footprint on the floor. */
export interface Target {
  id: string;
  x: number;
  z: number;
  radius: number;
}

export interface HazardHit {
  hazard: HazardDef;
  target: string;
  damage: number;
}

/** Damage zones. A target takes `damage` the moment it steps in, then again every `interval` seconds while it stays. */
export class HazardField {
  /** seconds until a (hazard, target) pair may hurt again; absent = not standing in it */
  private cooldown = new Map<string, number>();

  constructor(readonly hazards: readonly HazardDef[]) {}

  step(dt: number, targets: readonly Target[]): HazardHit[] {
    const hits: HazardHit[] = [];
    const touching = new Set<string>();
    for (const h of this.hazards) {
      for (const t of targets) {
        if (Math.abs(t.x - h.x) > h.w / 2 + t.radius || Math.abs(t.z - h.z) > h.d / 2 + t.radius) continue;
        const key = `${h.id}|${t.id}`;
        touching.add(key);
        const left = (this.cooldown.get(key) ?? 0) - dt;
        if (left <= 0) {
          hits.push({ hazard: h, target: t.id, damage: h.damage });
          this.cooldown.set(key, h.interval);
        } else this.cooldown.set(key, left);
      }
    }
    for (const key of [...this.cooldown.keys()]) if (!touching.has(key)) this.cooldown.delete(key);
    return hits;
  }
}

export interface ChestBroken {
  chest: ChestDef;
  index: number;
  /** DNA orbs it bursts into */
  dna: number;
}

/** Breakable cysts: solid while intact, `hit` chips them, the last hit breaks them and reports the loot. */
export class ChestSet {
  private hp: number[];

  constructor(readonly chests: readonly ChestDef[]) {
    this.hp = chests.map((c) => c.hp);
  }

  intact(index: number): boolean {
    return (this.hp[index] ?? 0) > 0;
  }

  /** Footprints of the cysts still standing (index kept so views can match them). */
  solids(): { index: number; box: Box; h: number }[] {
    return this.chests.flatMap((c, index) =>
      this.intact(index) ? [{ index, box: { x: c.x, z: c.z, hx: c.size / 2, hz: c.size / 2 }, h: c.size * 0.8 }] : [],
    );
  }

  /** Damage every intact cyst the callback says was reached. Returns the indexes it touched and the ones this broke. */
  hit(reached: (c: ChestDef) => boolean, damage = 1): { hit: number[]; broken: ChestBroken[] } {
    const out: { hit: number[]; broken: ChestBroken[] } = { hit: [], broken: [] };
    this.chests.forEach((c, index) => {
      if (!this.intact(index) || !reached(c)) return;
      this.hp[index] = Math.max(0, this.hp[index]! - damage);
      out.hit.push(index);
      if (this.hp[index] === 0) out.broken.push({ chest: c, index, dna: c.loot.dna });
    });
    return out;
  }
}
