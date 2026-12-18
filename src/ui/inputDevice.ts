// Which kind of input the player used last: the prompts and the title card show keyboard glyphs or gamepad glyphs to match.
// Keys and the mouse report through window events; a pad has no events, so `poll` (once a frame) looks at its state.
export type Device = 'kb' | 'pad';

const STICK = 0.5;

/** A pad counts as "in use" when a button is down or a stick is pushed well past its dead zone. */
export function padActive(p: { buttons: readonly boolean[]; axes: readonly number[] }): boolean {
  return p.buttons.some(Boolean) || p.axes.some((a) => Math.abs(a) > STICK);
}

export class InputDevice {
  private current: Device = 'kb';
  private readonly listeners: ((d: Device) => void)[] = [];

  /** `listen` false: no window listeners (tests, or a caller that feeds `set` itself) */
  constructor(listen = true) {
    if (!listen || typeof addEventListener === 'undefined') return;
    addEventListener('keydown', () => this.set('kb'), true);
    addEventListener('pointerdown', (e) => e.pointerType === 'mouse' && this.set('kb'), true);
    addEventListener('mousemove', () => this.set('kb'), true);
  }

  get value(): Device {
    return this.current;
  }

  onChange(fn: (d: Device) => void): void {
    this.listeners.push(fn);
  }

  set(d: Device): void {
    if (d === this.current) return;
    this.current = d;
    for (const fn of this.listeners) fn(d);
  }

  /** Call every frame with the connected pads' state. */
  poll(pads: readonly { buttons: readonly boolean[]; axes: readonly number[] }[]): void {
    if (pads.some(padActive)) this.set('pad');
  }
}
