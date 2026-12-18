// Keeps compiled shader programs alive. three frees a program when the last material using it is disposed, so an effect that
// makes a material for each event (a spawn ring, a ghost, a flash) and throws it away compiles its shader again the next time:
// a stall of tens of ms on a real GPU, for the same program. A pinned program stays; the programs a game uses are a short fixed list
// (the key is the material's settings), so nothing piles up.
import type * as THREE from 'three';

export class ProgramPin {
  private pinned = new WeakSet<object>();
  /** programs held (tests, debug) */
  held = 0;

  /** `cap`: stop pinning past this many programs, so a bug that makes a new program per frame cannot grow without bound */
  constructor(private renderer: THREE.WebGLRenderer, private cap = 400) {}

  /** Call after a frame is drawn: every program that exists now is held for good. */
  step(): void {
    const programs = this.renderer.info.programs;
    if (!programs) return;
    for (const p of programs) {
      if (this.pinned.has(p)) continue;
      if (this.held >= this.cap) return;
      this.pinned.add(p);
      p.usedTimes++; // the count three decrements on a dispose: it never gets back to 0
      this.held++;
    }
  }
}
