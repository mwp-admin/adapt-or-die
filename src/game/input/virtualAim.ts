/** The virtual cursor the mouse moves while the pointer is locked: an offset from the knight in screen px (y down). */
export interface VirtualAimCfg {
  radius: number;
  deadzone: number;
  turnMin: number;
}

/**
 * Aim from mouse motion, not from where a hidden cursor happens to sit. The offset is clamped to a small radius, and a real move
 * (>= turnMin px in a frame) first drops whatever of the offset points against it, so pushing up swings the aim up at once even if
 * the cursor was below the knight. Idle keeps the offset, so the aim stays where it was.
 */
export class VirtualAim {
  x = 0;
  y = 0;

  constructor(private cfg: () => VirtualAimCfg) {}

  /** Add one frame's mouse motion (px, y down). */
  push(dx: number, dy: number): void {
    const m = Math.hypot(dx, dy);
    if (m === 0) return;
    const c = this.cfg();
    if (m >= c.turnMin) {
      const ux = dx / m;
      const uy = dy / m;
      const along = this.x * ux + this.y * uy;
      if (along < 0) {
        this.x -= along * ux;
        this.y -= along * uy;
      }
    }
    this.x += dx;
    this.y += dy;
    const l = Math.hypot(this.x, this.y);
    if (l > c.radius) {
      this.x = (this.x / l) * c.radius;
      this.y = (this.y / l) * c.radius;
    }
  }

  /** Unit screen direction of the offset; null inside the deadzone (keep the last aim). */
  direction(): { x: number; y: number } | null {
    const l = Math.hypot(this.x, this.y);
    return l > this.cfg().deadzone && l > 0 ? { x: this.x / l, y: this.y / l } : null;
  }

  reset(): void {
    this.x = 0;
    this.y = 0;
  }
}
