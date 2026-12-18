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
}

export class CharacterWarmup {
  private queue: CharacterDef[];
  private pinned: THREE.Object3D[] = [];

  /** `defs`: the player first, the boss last (a first room meets the germs before it meets the boss). */
  constructor(private host: WarmupHost, defs: Iterable<CharacterDef>) {
    const boss = (d: CharacterDef) => (d.tags.includes('boss') ? 1 : 0);
    this.queue = [...defs].filter((d) => d.model).sort((a, b) => boss(a) - boss(b));
  }

  get done(): boolean {
    return this.queue.length === 0;
  }

  get pending(): number {
    return this.queue.length;
  }

  /** The next character: in the scene for one frame, then out again. */
  step(): void {
    const def = this.queue.shift();
    if (!def) return;
    const body = this.host.build(def);
    body.position.y = -3; // under the floor: nothing it draws reaches the screen, and the town draws over the frame anyway
    body.traverse((o) => {
      o.frustumCulled = false; // off the camera's view, but compiled and uploaded all the same
      if ((o as THREE.Mesh).isMesh) o.castShadow = true; // the shadow pass has its own programs
    });
    this.host.scene.add(body);
    this.host.render();
    this.host.scene.remove(body);
    this.pinned.push(body);
  }
}
