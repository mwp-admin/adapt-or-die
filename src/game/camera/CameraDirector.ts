/** data/tuning/camera.json `feel`: presentation only, nothing here touches gameplay numbers. */
export interface CameraFeel {
  /** World units the view leans toward where the knight is moving (on top of `aimLead`). */
  moveLead: number;
  /** The lead never exceeds this many world units. */
  maxLead: number;
  /** 1/s: how fast the lead eases, so a flick of the mouse or a turn never snaps the view. */
  leadSharpness: number;
  /** Zoom multipliers on the camera distance (1 = as tuned): wider in a chamber, widest in the boss chamber. */
  zoom: { chamber: number; boss: number; sharpness: number };
  /** Fraction of the way the view drifts from the knight toward the chamber centre while inside one, and the cap in world units. */
  roomBias: { amount: number; max: number; sharpness: number };
  /** Crossing into or out of a chamber softens the follow (multiplier on `followSharpness`) for `time` seconds. */
  transition: { time: number; follow: number };
  /** Boss intro: pan to the boss, zoom in by `zoom`, hold, pan back. */
  intro: { zoom: number; panIn: number; panOut: number; hold: number };
  /** Kill micro-zoom: fraction of the distance pulled in, and 1/s decay. `clear` = last germ of a chamber, `boss` = the boss. */
  punch: { clear: number; boss: number; decay: number };
}

export interface CameraFrame {
  /** Where the view's focus is heading (world XZ). */
  x: number;
  z: number;
  /** Multiplier on `followSharpness`. */
  follow: number;
  /** Multiplier on the camera distance. */
  zoom: number;
}

export interface CameraSense {
  /** The knight (render position). */
  x: number;
  z: number;
  /** Stick, length 0..1 (world XZ). */
  move: { x: number; y: number };
  /** Unit aim direction (world XZ). */
  aim: { x: number; y: number };
  /** The chamber the knight stands in (null in a corridor). */
  zone: { id: string; kind: string; cx: number; cz: number } | null;
}

const smooth = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return c * c * (3 - 2 * c);
};
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/**
 * Decides where the follow camera looks and how far it stands back. It owns no THREE objects: `update` returns a
 * frame (focus goal, follow softness, zoom) and the caller hands it to the IsoCamera. Everything is eased, so no
 * input can jerk the view, and every effect can be switched off by its number (0 lead, 1 zoom, ...).
 */
export class CameraDirector {
  private leadX = 0;
  private leadZ = 0;
  private biasX = 0;
  private biasZ = 0;
  private zoomBase = 1;
  private punchAmount = 0;
  private soft = 0;
  private zoneId: string | null = null;
  private bossOver = false;
  private intro: { x: number; z: number; t: number; end: number } | null = null;
  /** 0..1 how far the view has panned to the intro's target */
  private pan = 0;
  private readonly frame: CameraFrame = { x: 0, z: 0, follow: 1, zoom: 1 };

  constructor(
    private feel: () => CameraFeel | undefined,
    /** the camera's own `aimLead` (world units toward the cursor) */
    private aimLead: () => number,
  ) {}

  /** True while the boss intro owns the view (the pan in, the hold and the pan back). */
  get introActive(): boolean {
    return this.intro !== null;
  }

  /** A new run or level: forget every ease and intro. */
  reset(): void {
    this.leadX = this.leadZ = this.biasX = this.biasZ = 0;
    this.zoomBase = 1;
    this.punchAmount = this.soft = this.pan = 0;
    this.zoneId = null;
    this.bossOver = false;
    this.intro = null;
  }

  /** The boss chamber stops being the wide view when the boss is dead. */
  bossDefeated(): void {
    this.bossOver = true;
  }

  /** Pan to (x, z) for `seconds` (at least the pans themselves), then back to the knight. */
  startIntro(x: number, z: number, seconds: number): void {
    const f = this.feel();
    if (!f) return;
    const end = Math.max(seconds, f.intro.panIn + f.intro.hold);
    this.intro = { x, z, t: 0, end };
  }

  /** Start the pan back now (a key press during the intro). */
  skipIntro(): void {
    if (this.intro && this.intro.t < this.intro.end) this.intro.end = this.intro.t;
  }

  /**
   * Kick the view in by `amount` (a fraction of the distance) and let it settle. `strength` scales it,
   * so the shake setting can turn the micro-zoom off together with the shake.
   */
  punch(kind: 'clear' | 'boss', strength: number): void {
    const f = this.feel();
    if (!f || strength <= 0) return;
    this.punchAmount = Math.max(this.punchAmount, f.punch[kind] * strength);
  }

  update(dt: number, s: CameraSense): CameraFrame {
    const out = this.frame;
    const f = this.feel();
    if (!f) {
      out.x = s.x + s.aim.x * this.aimLead(); // the plain follow camera: a straight lean toward the aim
      out.z = s.z + s.aim.y * this.aimLead();
      out.follow = out.zoom = 1;
      return out;
    }

    // Look-ahead: where the knight is aiming plus where it is going, eased and capped.
    const aimLead = this.aimLead();
    let gx = s.aim.x * aimLead + s.move.x * f.moveLead;
    let gz = s.aim.y * aimLead + s.move.y * f.moveLead;
    const len = Math.hypot(gx, gz);
    if (len > f.maxLead) {
      gx = (gx / len) * f.maxLead;
      gz = (gz / len) * f.maxLead;
    }
    const k = ease(f.leadSharpness, dt);
    this.leadX += (gx - this.leadX) * k;
    this.leadZ += (gz - this.leadZ) * k;

    // The chamber: the view drifts a little toward its centre, widens, and the follow goes soft as the knight crosses the threshold.
    const id = s.zone?.id ?? null;
    if (id !== this.zoneId) {
      this.zoneId = id;
      this.soft = f.transition.time;
    }
    this.soft = Math.max(0, this.soft - dt);
    let bx = 0;
    let bz = 0;
    if (s.zone) {
      bx = (s.zone.cx - s.x) * f.roomBias.amount;
      bz = (s.zone.cz - s.z) * f.roomBias.amount;
      const bl = Math.hypot(bx, bz);
      if (bl > f.roomBias.max) {
        bx = (bx / bl) * f.roomBias.max;
        bz = (bz / bl) * f.roomBias.max;
      }
    }
    const kb = ease(f.roomBias.sharpness, dt);
    this.biasX += (bx - this.biasX) * kb;
    this.biasZ += (bz - this.biasZ) * kb;

    const kind = s.zone?.kind;
    const zoomGoal = kind === 'boss' && !this.bossOver ? f.zoom.boss : kind ? f.zoom.chamber : 1;
    this.zoomBase += (zoomGoal - this.zoomBase) * ease(f.zoom.sharpness, dt);
    this.punchAmount *= Math.exp(-f.punch.decay * dt);
    if (this.punchAmount < 1e-4) this.punchAmount = 0;

    let x = s.x + this.leadX + this.biasX;
    let z = s.z + this.leadZ + this.biasZ;
    let zoom = this.zoomBase * (1 - this.punchAmount);

    // Boss intro: pan to the boss and lean in, hold, then pan back; a skip only starts the way back sooner.
    const intro = this.intro;
    if (intro) {
      intro.t += dt;
      const back = intro.t >= intro.end;
      this.pan = back ? Math.max(0, this.pan - dt / f.intro.panOut) : Math.min(1, this.pan + dt / f.intro.panIn);
      if (back && this.pan <= 0) this.intro = null;
    }
    if (this.pan > 0 && intro) {
      const w = smooth(this.pan);
      x += (intro.x - x) * w;
      z += (intro.z - z) * w;
      zoom *= 1 + (f.intro.zoom - 1) * w;
    }

    out.x = x;
    out.z = z;
    out.zoom = zoom;
    out.follow = 1 - (1 - f.transition.follow) * smooth(this.soft / Math.max(1e-3, f.transition.time));
    return out;
  }
}
