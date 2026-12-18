// The pause / settings menu's rules without the DOM: which key means what, gamepad edges with repeat, slider steps.

export type Nav = 'up' | 'down' | 'left' | 'right' | 'confirm' | 'back';

/** Esc / P / Backspace go back; W A S D and the arrows move; Enter / Space confirm. */
export function keyNav(code: string): Nav | null {
  switch (code) {
    case 'ArrowUp':
    case 'KeyW':
      return 'up';
    case 'ArrowDown':
    case 'KeyS':
      return 'down';
    case 'ArrowLeft':
    case 'KeyA':
      return 'left';
    case 'ArrowRight':
    case 'KeyD':
      return 'right';
    case 'Enter':
    case 'Space':
    case 'NumpadEnter':
      return 'confirm';
    case 'Escape':
    case 'KeyP':
    case 'Backspace':
      return 'back';
    default:
      return null;
  }
}

/** Moves a cursor through `n` rows, wrapping, never landing on a row `skip` says to pass over. */
export function stepIndex(i: number, n: number, dir: 1 | -1, skip: (i: number) => boolean = () => false): number {
  let at = i;
  for (let k = 0; k < n; k++) {
    at = (at + dir + n) % n;
    if (!skip(at)) return at;
  }
  return i;
}

/** One slider step (default 10%), kept on a clean grid and inside 0..1. */
export function stepValue(v: number, dir: 1 | -1, step = 0.1): number {
  const next = Math.round((v + dir * step) / step) * step;
  return Math.min(1, Math.max(0, Math.round(next * 100) / 100));
}

export const percent = (v: number): string => `${Math.round(v * 100)}%`;

/** What a pad reports (the standard mapping): buttons 12-15 are the d-pad, 0 = A, 1 = B, 9 = Start, 3 = Y. */
export interface PadState {
  buttons: readonly boolean[];
  axes: readonly number[];
}

const STICK = 0.55;
/** the five directions + A/B/Start/Y that matter to a menu */
function held(p: PadState): Record<Nav | 'start' | 'y', boolean> {
  const b = (i: number): boolean => p.buttons[i] ?? false;
  return {
    up: b(12) || (p.axes[1] ?? 0) < -STICK,
    down: b(13) || (p.axes[1] ?? 0) > STICK,
    left: b(14) || (p.axes[0] ?? 0) < -STICK,
    right: b(15) || (p.axes[0] ?? 0) > STICK,
    confirm: b(0),
    back: b(1),
    start: b(9),
    y: b(3),
  };
}

export type PadEvent = Nav | 'start' | 'y';

/** Turns pad state into presses: one event per press, directions repeat while held (first after `first`, then every `every` ms). */
export class PadNav {
  private was: Partial<Record<PadEvent, boolean>> = {};
  private next: Partial<Record<PadEvent, number>> = {};

  constructor(private readonly first = 380, private readonly every = 110) {}

  /** Take what is held now as already pressed: the press that opened the menu must not also act in it. */
  prime(pads: readonly PadState[]): void {
    const h = this.merge(pads);
    for (const k of Object.keys(h) as PadEvent[]) this.was[k] = h[k];
  }

  poll(now: number, pads: readonly PadState[]): PadEvent[] {
    const h = this.merge(pads);
    const out: PadEvent[] = [];
    for (const k of Object.keys(h) as PadEvent[]) {
      const dir = k === 'up' || k === 'down' || k === 'left' || k === 'right';
      if (h[k] && !this.was[k]) {
        out.push(k);
        this.next[k] = now + this.first;
      } else if (h[k] && dir && now >= (this.next[k] ?? Infinity)) {
        out.push(k);
        this.next[k] = now + this.every;
      }
      this.was[k] = h[k];
    }
    return out;
  }

  private merge(pads: readonly PadState[]): Record<PadEvent, boolean> {
    const all = { up: false, down: false, left: false, right: false, confirm: false, back: false, start: false, y: false };
    for (const p of pads) {
      const h = held(p);
      for (const k of Object.keys(all) as PadEvent[]) all[k] ||= h[k];
    }
    return all;
  }
}

/** Reads every connected pad into plain state (what `PadNav` takes). */
export function readPads(): PadState[] {
  if (typeof navigator === 'undefined' || !navigator.getGamepads) return [];
  const out: PadState[] = [];
  for (const p of navigator.getGamepads()) if (p?.connected) out.push({ buttons: p.buttons.map((b) => b.pressed), axes: [...p.axes] });
  return out;
}
