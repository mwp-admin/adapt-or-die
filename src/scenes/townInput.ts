import { Vector2 } from 'three';
import { cameraRelative } from '../game/camera/IsoCamera';

const isTyping = (e: Event): boolean => e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName));

/** WASD / arrows (and the left stick) for the town walk, and a one-shot E (gamepad: A, or `padInteract`). Listens for the life of the page; `enabled` gates it. */
export class TownInput {
  enabled = false;
  /** the gamepad button that is E (0 = A) */
  padInteract = 0;
  private keys = new Set<string>();
  private pressedE = false;
  /** starts true: an A held from the title card must be let go of before it counts */
  private padWas = true;
  private out = new Vector2();

  constructor() {
    addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      this.keys.add(e.code);
      if (e.code === 'KeyE' && !e.repeat && this.enabled) this.pressedE = true;
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
  }

  /** The wanted direction in world XZ for a camera at `yaw` (x = world X, y = world Z), length 0..1. */
  axis(yaw: number): Vector2 {
    if (!this.enabled) return this.out.set(0, 0);
    const k = this.keys;
    let mx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let my = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    const pad = typeof navigator !== 'undefined' && navigator.getGamepads ? [...navigator.getGamepads()].find((p) => p?.connected) : undefined;
    const a = pad?.buttons[this.padInteract]?.pressed ?? false;
    if (a && !this.padWas) this.pressedE = true;
    this.padWas = a;
    if (pad && Math.hypot(pad.axes[0] ?? 0, pad.axes[1] ?? 0) > 0.25) {
      mx = pad.axes[0] ?? 0;
      my = -(pad.axes[1] ?? 0);
    }
    const len = Math.hypot(mx, my);
    if (len > 1) {
      mx /= len;
      my /= len;
    }
    return cameraRelative(mx, my, yaw, this.out);
  }

  /** True once per E press. */
  takeInteract(): boolean {
    const p = this.pressedE;
    this.pressedE = false;
    return p;
  }

  reset(): void {
    this.keys.clear();
    this.pressedE = false;
  }
}
