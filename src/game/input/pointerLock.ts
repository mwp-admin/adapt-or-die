/** How long a refused lock keeps the old cursor aim before the next click may try again (ms). */
const RETRY_AFTER = 1500;
/** An Esc keydown this soon after the browser released the lock is the same press (ms). */
export const LOST_ESC_WINDOW = 150;

export interface PointerLockHooks {
  /** true while the game wants the mouse for aiming (no menu, panel or card needs the cursor) */
  wanted: () => boolean;
  /** the browser took the lock away (Esc) while the game wanted it: the owner opens the pause */
  onLost: () => void;
}

/**
 * Pointer Lock on the game canvas, so the mouse steers a virtual cursor (see virtualAim.ts) instead of a hidden one.
 * Taken on the first click while `wanted`, given back the moment a UI needs the mouse. If the browser refuses, `locked`
 * stays false and the caller falls back to the old absolute cursor aim.
 */
export class PointerLock {
  /** performance.now() of the last release the browser did on its own, 0 if none */
  lostAt = 0;
  private refusedAt = -Infinity;
  private releasing = false;
  private off: (() => void)[] = [];

  constructor(
    private el: HTMLElement,
    private hooks: PointerLockHooks,
    private now: () => number = () => performance.now(),
  ) {
    const on = (t: EventTarget, type: string, fn: () => void, capture = false) => {
      t.addEventListener(type, fn, capture);
      this.off.push(() => t.removeEventListener(type, fn, capture));
    };
    on(el, 'mousedown', () => this.request(), true);
    on(document, 'pointerlockchange', () => this.changed());
    on(document, 'pointerlockerror', () => this.refuse());
  }

  get locked(): boolean {
    return document.pointerLockElement === this.el;
  }

  /** Once a frame: gives the lock back as soon as a UI needs the mouse. */
  sync(): void {
    if (this.locked && !this.hooks.wanted()) this.release();
  }

  /** The caller's Esc handler asks: was the lock just lost by this very key press? */
  justLost(): boolean {
    return this.lostAt > 0 && this.now() - this.lostAt < LOST_ESC_WINDOW;
  }

  private request(): void {
    if (this.locked || !this.hooks.wanted() || this.now() - this.refusedAt < RETRY_AFTER || typeof this.el.requestPointerLock !== 'function') return;
    try {
      // older browsers return undefined, newer ones a promise that rejects when the lock is refused
      const r = this.el.requestPointerLock() as unknown as Promise<void> | undefined;
      r?.catch?.(() => this.refuse());
    } catch {
      this.refuse();
    }
  }

  private release(): void {
    this.releasing = true;
    document.exitPointerLock();
  }

  private refuse(): void {
    this.refusedAt = this.now();
  }

  private changed(): void {
    if (this.locked) return;
    const mine = this.releasing;
    this.releasing = false;
    if (mine || !this.hooks.wanted()) return;
    this.lostAt = this.now();
    this.hooks.onLost();
  }

  destroy(): void {
    for (const f of this.off) f();
    this.off = [];
    if (this.locked) document.exitPointerLock();
  }
}
