// The plug of a chamber's corridor mouth, in time: it slams shut hot, and when the chamber is cleared it waits for the clear
// sting, turns cool and peels apart. Pure: LevelView reads a frame and poses the meshes (data/tuning/interact.json `door`).
import type { InteractTuning } from '../../core/content/schema';

export type DoorTune = InteractTuning['door'];
export type DoorPhase = 'closing' | 'shut' | 'opening' | 'open';

export interface DoorFrame {
  /** drawn at all */
  visible: boolean;
  /** 0 = whole plug, 1 = peeled away (the halves slid apart and thinned) */
  peel: number;
  /** 0 = hot, 1 = cool */
  cool: number;
  /** emissive strength */
  glow: number;
  /** a slam's overshoot: how much taller/wider than rest the plug is for a moment (0 at rest) */
  slam: number;
  /** true on the first frame of the peel (the doorway has opened: dust and the floor strip start) */
  peelStarts: boolean;
}

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const easeOut = (u: number): number => 1 - (1 - u) ** 3;
const easeIn = (u: number): number => u * u;
const easeInOut = (u: number): number => u * u * (3 - 2 * u);

/** The plug `t` seconds into `phase`. `peelStarts` is true only when `t` is within `dt` of the peel's start, so a caller steps by its frame time. */
export function doorFrame(phase: DoorPhase, t: number, tune: DoorTune, dt = 0): DoorFrame {
  const rest = { visible: true, peel: 0, cool: 0, glow: tune.glow, slam: 0, peelStarts: false };
  if (phase === 'open') return { ...rest, visible: false, peel: 1, cool: 1, glow: 0 };
  if (phase === 'shut') return rest;
  if (phase === 'closing') {
    const u = clamp01(t / tune.closeTime);
    // it drops in fast, overshoots (the slam), and the light flares then settles
    return { ...rest, peel: 1 - easeIn(u), slam: Math.sin(u * Math.PI) * (1 - u) * 0.9, glow: tune.glow * (1 + (1 - u) * 1.6) };
  }
  // opening: a throb while the clear sting plays, the turn to cool, then the peel
  const turnAt = tune.openDelay;
  const peelAt = turnAt + tune.turnTime;
  if (t < turnAt) return { ...rest, glow: tune.glow * (1 + 0.25 * Math.sin((t / Math.max(0.01, turnAt)) * Math.PI)) };
  if (t < peelAt) {
    const u = easeInOut((t - turnAt) / tune.turnTime);
    return { ...rest, cool: u, glow: tune.glow + (tune.glowOpen - tune.glow) * u };
  }
  const v = clamp01((t - peelAt) / tune.peelTime);
  return {
    visible: v < 1,
    peel: easeOut(v),
    cool: 1,
    glow: tune.glowOpen * (1 - 0.7 * v),
    slam: 0,
    peelStarts: t - peelAt < Math.max(dt, 1e-6),
  };
}

/** How long a phase lasts before the next one (Infinity = it stays). */
export function phaseLength(phase: DoorPhase, tune: DoorTune): number {
  if (phase === 'closing') return tune.closeTime;
  if (phase === 'opening') return tune.openDelay + tune.turnTime + tune.peelTime;
  return Infinity;
}

/** The one door's clock. `lock` and `unlock` start a phase (a no-op when already heading there); `step` moves time on and reports a finished slam. */
export class DoorClock {
  phase: DoorPhase = 'open';
  t = 0;

  constructor(private readonly tune: () => DoorTune) {}

  /** Set the state without a transition (level start). */
  snap(locked: boolean): void {
    this.phase = locked ? 'shut' : 'open';
    this.t = 0;
  }

  /** The chamber's fight started: the plug slams in. Returns true if that is news. */
  lock(): boolean {
    if (this.phase === 'closing' || this.phase === 'shut') return false;
    this.phase = 'closing';
    this.t = 0;
    return true;
  }

  /** The chamber was cleared: the plug opens. Returns true if that is news. */
  unlock(): boolean {
    if (this.phase === 'opening' || this.phase === 'open') return false;
    this.phase = 'opening';
    this.t = 0;
    return true;
  }

  /** Advances time. `landed` is true on the frame the slam ends, `peelStarts` on the frame the peel begins. */
  step(dt: number): { frame: DoorFrame; landed: boolean } {
    const tune = this.tune();
    this.t += dt;
    let landed = false;
    if (this.phase === 'closing' && this.t >= tune.closeTime) {
      this.phase = 'shut';
      this.t = 0;
      landed = true;
    } else if (this.phase === 'opening' && this.t >= phaseLength('opening', tune)) {
      this.phase = 'open';
      this.t = 0;
    }
    return { frame: doorFrame(this.phase, this.t, tune, dt), landed };
  }
}
