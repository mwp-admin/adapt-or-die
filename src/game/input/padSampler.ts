// Pads are polled, not evented: the page only ever sees the state of the buttons *now*. A tap that goes down and up
// between two frame polls (a frame stalled by a shader compile, a GLB load, a slow machine) is never seen. This samples
// the pads on a short timer as well as on every read, and remembers per button the last sample it was down in, so each
// reader sees a tap that happened since its own last read, once. A tap inside one single stalled task (the timer stalls
// with the frame) is still invisible to the browser API; this catches everything a timer can.

export interface PadSnapshot {
  buttons: boolean[];
  axes: number[];
}

interface PadLike {
  connected: boolean;
  buttons: ReadonlyArray<{ pressed: boolean }>;
  axes: ReadonlyArray<number>;
}

const SAMPLE_MS = 8;

export class PadSampler {
  private seq = 0;
  /** per pad slot, per button: the sample number it was last seen down in */
  private lastDown: number[][] = [];
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(private readonly source: () => ArrayLike<PadLike | null | undefined>) {}

  /** Look at the pads now and note every button that is down. */
  sample(): void {
    const pads = this.source();
    this.seq++;
    for (let i = 0; i < pads.length; i++) {
      const p = pads[i];
      if (!p?.connected) continue;
      const row = (this.lastDown[i] ??= []);
      for (let b = 0; b < p.buttons.length; b++) if (p.buttons[b]?.pressed) row[b] = this.seq;
    }
  }

  /** Keep sampling between frames (idle while the tab is hidden). */
  start(): void {
    if (this.timer !== null || typeof setInterval === 'undefined') return;
    this.timer = setInterval(() => {
      if (typeof document === 'undefined' || !document.hidden) this.sample();
    }, SAMPLE_MS);
  }

  stop(): void {
    if (this.timer !== null) clearInterval(this.timer);
    this.timer = null;
  }

  /**
   * A reader of its own: each call returns every connected pad, a button counting as pressed if it is down now or was
   * down in any sample since this reader's previous call. Several readers do not take taps from each other.
   */
  reader(): () => PadSnapshot[] {
    this.start();
    let cursor = this.seq;
    return () => {
      this.sample();
      const out: PadSnapshot[] = [];
      const pads = this.source();
      for (let i = 0; i < pads.length; i++) {
        const p = pads[i];
        if (!p?.connected) continue;
        const row = this.lastDown[i] ?? [];
        out.push({ buttons: p.buttons.map((b, k) => b.pressed || (row[k] ?? 0) > cursor), axes: [...p.axes] });
      }
      cursor = this.seq;
      return out;
    };
  }
}

/** The page's sampler, over `navigator.getGamepads` (read at call time, so a test can swap it). */
export const padSampler = new PadSampler(() => (typeof navigator !== 'undefined' && navigator.getGamepads ? navigator.getGamepads() : []));
