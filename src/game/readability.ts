import type { ReadabilityTuning } from '../core/content/schema';

export interface EdgeMark {
  /** px, inside the screen, `inset` from its edge */
  x: number;
  y: number;
  /** radians, screen space (y down): the way the arrow points */
  angle: number;
}

/**
 * Where an arrow for the screen point (`px`, `py`) belongs, or null when that point is on screen.
 * The arrow sits on the line from the screen centre toward the point, `inset` px in from the edge.
 */
export function edgeMark(px: number, py: number, width: number, height: number, inset: number): EdgeMark | null {
  const cx = width / 2;
  const cy = height / 2;
  const dx = px - cx;
  const dy = py - cy;
  if (px >= 0 && px <= width && py >= 0 && py <= height) return null;
  const hx = Math.max(1, cx - inset);
  const hy = Math.max(1, cy - inset);
  const s = 1 / Math.max(Math.abs(dx) / hx, Math.abs(dy) / hy);
  return { x: cx + dx * s, y: cy + dy * s, angle: Math.atan2(dy, dx) };
}

/** Is the cell in the "off" half of its blink at time `t` (s)? */
export function blinkHidden(t: number, hz: number): boolean {
  return Math.floor(t * hz * 2) % 2 === 1;
}

/** Arrow colour mix while a germ winds up: 0 = its own colour, 1 = the alert colour. */
export function alertPulse(t: number, hz: number): number {
  return 0.5 + 0.5 * Math.sin(t * hz * Math.PI * 2);
}

/**
 * Low HP: how strong the red vignette is, and when the heartbeat sounds.
 * Nothing at or above the threshold (or when dead); it grows to `maxAlpha` at 0 HP and the beat speeds up.
 */
export class LowHpWarning {
  /** 0..1, how far below the threshold */
  severity = 0;
  /** 0..1 vignette opacity including the pulse on each beat */
  alpha = 0;
  private sinceBeat = 0;

  constructor(private readonly cfg: () => ReadabilityTuning['lowHp']) {}

  /** Returns true on the step a heartbeat should sound. */
  step(dt: number, hp: number, maxHp: number, alive: boolean): boolean {
    const c = this.cfg();
    const frac = maxHp > 0 ? hp / maxHp : 0;
    if (!alive || frac >= c.threshold || c.threshold <= 0) {
      this.severity = 0;
      this.alpha = 0;
      this.sinceBeat = 0;
      return false;
    }
    const first = this.severity === 0;
    this.severity = Math.min(1, Math.max(0.45, 1 - frac / c.threshold));
    const every = c.beatSlow + (c.beatFast - c.beatSlow) * this.severity;
    this.sinceBeat += dt;
    let beat = first;
    if (this.sinceBeat >= every) {
      this.sinceBeat -= every;
      beat = true;
    }
    // a swell right after each beat, easing back down
    const pulse = Math.exp(-this.sinceBeat * 5);
    this.alpha = c.maxAlpha * this.severity * (1 - c.pulse + c.pulse * pulse);
    return beat;
  }
}
