// Ore nodes in a level: solid until `hp` swings have landed. Pure logic, no meshes; the LevelRuntime owns one.
import type { OreNodeDef } from './oreNodes';
import type { Box } from './walls';

export interface OreBroken {
  node: OreNodeDef;
  index: number;
}

export class OreField {
  private hp: number[];

  constructor(readonly nodes: readonly OreNodeDef[]) {
    this.hp = nodes.map((n) => n.hp);
  }

  intact(index: number): boolean {
    return (this.hp[index] ?? 0) > 0;
  }

  /** Footprints of the nodes still standing (index kept so views can match them). */
  solids(): { index: number; box: Box; h: number }[] {
    return this.nodes.flatMap((n, index) => (this.intact(index) ? [{ index, box: { x: n.x, z: n.z, hx: n.size / 2, hz: n.size / 2 }, h: n.size * 0.9 }] : []));
  }

  /** Damage every intact node the callback says was reached. Returns the indexes it touched and the ones this broke. */
  hit(reached: (n: OreNodeDef) => boolean, damage = 1): { hit: number[]; broken: OreBroken[] } {
    const out: { hit: number[]; broken: OreBroken[] } = { hit: [], broken: [] };
    this.nodes.forEach((n, index) => {
      if (!this.intact(index) || !reached(n)) return;
      this.hp[index] = Math.max(0, this.hp[index]! - damage);
      out.hit.push(index);
      if (this.hp[index] === 0) out.broken.push({ node: n, index });
    });
    return out;
  }
}
