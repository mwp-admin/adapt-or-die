// The tissue palettes of a level on the render side: the floor colour at a point, a wall's lean, a chamber's fog and capillary
// colour. The numbers are data/tuning/dressing.json `palettes`; which palette stands where is roomLook.ts.
import * as THREE from 'three';
import type { DressingTuning } from '../../core/content/schema';
import type { WallLook } from '../../game/render/Environment';
import { chamberPalette, paletteWeights } from './roomLook';
import type { Chamber, LevelDef } from './generate';

/** The palettes' colours parsed once. */
export class RoomPalettes {
  private floor: THREE.Color[];
  private wall: THREE.Color[];
  private glow: THREE.Color[];
  private weights: number[] = [];

  constructor(
    private readonly level: LevelDef,
    private readonly tune: DressingTuning,
  ) {
    this.floor = tune.palettes.map((p) => new THREE.Color(p.floor));
    this.wall = tune.palettes.map((p) => new THREE.Color(p.wall.color));
    this.glow = tune.palettes.map((p) => new THREE.Color(p.wall.glow));
  }

  /** The floor's multiplier at a point: the palettes blended by `paletteWeights`. */
  floorAt = (x: number, z: number, out: THREE.Color): void => {
    const w = paletteWeights(this.level, this.tune, x, z, this.weights);
    out.setRGB(0, 0, 0);
    w.forEach((k, i) => k > 0 && this.add(out, this.floor[i]!, k));
  };

  private add(out: THREE.Color, c: THREE.Color, k: number): void {
    out.r += c.r * k;
    out.g += c.g * k;
    out.b += c.b * k;
  }

  /** How a wall or pillar centred at (x, z) leans. */
  wallLook(x: number, z: number, strength = 1): WallLook {
    const w = paletteWeights(this.level, this.tune, x, z, this.weights);
    const look: WallLook = { color: new THREE.Color(0, 0, 0), mix: 0, glow: new THREE.Color(0, 0, 0) };
    w.forEach((k, i) => {
      if (k <= 0) return;
      const p = this.tune.palettes[i]!;
      // the colour blends weighted by how much each palette leans; the mix is the weighted mean
      look.mix += p.wall.mix * k;
      this.add(look.color, this.wall[i]!, k * p.wall.mix);
      this.add(look.glow, this.glow[i]!, k);
    });
    if (look.mix > 0) look.color.multiplyScalar(1 / look.mix);
    look.mix *= strength;
    return look;
  }

  /** Where the capillary sheets of the chambers are tinted: one colour each, in level order. */
  veinTints(): string[] {
    return this.level.chambers.map((c) => this.tune.palettes[chamberPalette(this.level, this.tune, c)]!.veins);
  }

  /** The fog lean of a chamber. */
  fogOf(c: Chamber): { color: string; mix: number } {
    return this.tune.palettes[chamberPalette(this.level, this.tune, c)]!.fog;
  }
}
