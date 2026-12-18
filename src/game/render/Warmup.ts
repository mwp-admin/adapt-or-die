// Draws every character once, off screen, while the town is up: the shader programs compile and the meshes and textures upload
// there, not on the first room's first frame. The bodies are kept (out of the scene, materials undisposed): three frees a
// program when the last material using it is disposed, so without a pin the next room's first germ of a kind compiles again.
import * as THREE from 'three';
import type { CharacterDef } from '../../core/content/schema';

export interface WarmupHost {
  /** a character's body, built the way a spawn builds it */
  build(def: CharacterDef): THREE.Object3D;
  /** draws the world (the run scene) once */
  render(): void;
  scene: THREE.Object3D;
  /** how many bodies of `def` to build and draw (default 1). The first is pinned unless `keep` takes it. */
  copies?(def: CharacterDef): number;
  /** things the first wave draws that are not a body (a spawn ring, trails, sprites): drawn once in one more step, then dropped */
  variants?(): THREE.Object3D;
  /** takes a drawn body into a pool, so nothing pins it; false leaves it to the warm-up to pin */
  keep?(def: CharacterDef, body: THREE.Object3D): boolean;
}

export class CharacterWarmup {
  private queue: CharacterDef[];
  private variantsLeft: boolean;
  private pinned: THREE.Object3D[] = [];

  /** `defs`: the player first, the boss last (a first room meets the germs before it meets the boss). */
  constructor(private host: WarmupHost, defs: Iterable<CharacterDef>) {
    const boss = (d: CharacterDef) => (d.tags.includes('boss') ? 1 : 0);
    this.queue = [...defs]
      .filter((d) => d.model)
      .sort((a, b) => boss(a) - boss(b))
      .flatMap((d) => Array.from({ length: Math.max(1, host.copies?.(d) ?? 1) }, () => d));
    this.variantsLeft = !!host.variants;
  }

  get done(): boolean {
    return this.pending === 0;
  }

  get pending(): number {
    return this.queue.length + (this.variantsLeft ? 1 : 0);
  }

  /** The next character: in the scene for one frame, then out again (a pooled body goes to its pool, the rest are pinned). */
  step(): void {
    const def = this.queue.shift();
    if (!def) return this.stepVariants();
    const body = this.host.build(def);
    const y = body.position.y;
    const marks: [THREE.Object3D, boolean, boolean][] = [];
    body.position.y = -3; // under the floor: nothing it draws reaches the screen, and the town draws over the frame anyway
    body.traverse((o) => {
      marks.push([o, o.frustumCulled, o.castShadow]);
      o.frustumCulled = false; // off the camera's view, but compiled and uploaded all the same
      if ((o as THREE.Mesh).isMesh) o.castShadow = true; // the shadow pass has its own programs
    });
    this.host.scene.add(body);
    this.host.render();
    this.host.scene.remove(body);
    if (this.host.keep?.(def, body)) {
      // a body that goes on to be played: as it was built
      body.position.y = y;
      for (const [o, culled, casts] of marks) (o.frustumCulled = culled), (o.castShadow = casts);
      return;
    }
    this.pinned.push(body);
  }

  private stepVariants(): void {
    if (!this.variantsLeft) return;
    this.variantsLeft = false;
    const group = this.host.variants!();
    group.position.y = -3;
    group.traverse((o) => (o.frustumCulled = false));
    this.host.scene.add(group);
    this.host.render();
    this.host.scene.remove(group);
    this.pinned.push(group);
  }
}
