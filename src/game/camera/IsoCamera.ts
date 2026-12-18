import type { CameraFeel } from './CameraDirector';
import { MathUtils, PerspectiveCamera, Plane, Raycaster, Vector2, Vector3 } from 'three';

/** data/tuning/camera.json */
export interface CameraConfig {
  pitchDeg: number;
  yawDeg: number;
  distance: number;
  fov: number;
  /** 1/s, exponential follow. */
  followSharpness: number;
  /** World units the view leans toward aim. */
  aimLead: number;
  /** Optional: how far the view may drift past the room's edge toward the void (default 0). */
  boundsMargin?: number;
  /** Optional: fade camera-side walls near the player (see render/WallFade). */
  wallFade?: { distance: number; opacity: number; sharpness: number };
  /** Optional: look-ahead, chamber framing, boss intro and kill micro-zoom (see CameraDirector). */
  feel?: CameraFeel;
}

/**
 * Screen-space stick (x = right, y = up on screen) to world XZ for a camera
 * at `yaw` (out.x = world X, out.y = world Z).
 */
export function cameraRelative(x: number, y: number, yaw: number, out: Vector2): Vector2 {
  const s = Math.sin(yaw);
  const c = Math.cos(yaw);
  return out.set(c * x - s * y, -s * x - c * y);
}

/** Camera position offset from its focus point. */
export function cameraOffset(pitchDeg: number, yawDeg: number, distance: number, out = new Vector3()): Vector3 {
  const pitch = MathUtils.degToRad(pitchDeg);
  const yaw = MathUtils.degToRad(yawDeg);
  return out.set(Math.cos(pitch) * Math.sin(yaw), Math.sin(pitch), Math.cos(pitch) * Math.cos(yaw)).multiplyScalar(distance);
}

/** Fixed-angle, pulled-back follow camera. No orbit. */
export class IsoCamera {
  readonly camera: PerspectiveCamera;
  readonly focus = new Vector3();
  /** Added on top of the follow position each frame (screen shake writes here). */
  readonly shakeOffset = new Vector3();
  /** Multiplier on `distance` (1 = as tuned): the camera director widens and tightens the view with it. */
  zoom = 1;
  private raycaster = new Raycaster();
  private plane = new Plane(new Vector3(0, 1, 0), 0);
  private offset = new Vector3();
  private bounds: { x0: number; x1: number; z0: number; z1: number } | null = null;

  constructor(
    aspect: number,
    private cfg: CameraConfig,
  ) {
    this.camera = new PerspectiveCamera(cfg.fov, aspect, 0.5, 200);
  }

  get yaw(): number {
    return MathUtils.degToRad(this.cfg.yawDeg);
  }

  /** Keep the view's focus inside a room of half-extents (x, z) centred on the origin, plus `boundsMargin`. */
  setBounds(halfX: number, halfZ: number): void {
    this.setRect({ x0: -halfX, x1: halfX, z0: -halfZ, z1: halfZ });
  }

  /** Keep the view's focus inside a rectangle of the world (a whole level), plus `boundsMargin`. */
  setRect(r: { x0: number; x1: number; z0: number; z1: number }): void {
    const m = this.cfg.boundsMargin ?? 0;
    this.bounds = { x0: r.x0 - m, x1: r.x1 + m, z0: r.z0 - m, z1: r.z1 + m };
  }

  /** Unit XZ direction from the focus toward the camera. */
  get towardCamera(): { x: number; z: number } {
    const o = cameraOffset(this.cfg.pitchDeg, this.cfg.yawDeg, 1, scratch);
    const l = Math.hypot(o.x, o.z) || 1;
    return { x: o.x / l, z: o.z / l };
  }

  snapTo(target: Vector3): void {
    this.focus.copy(target);
    this.clampFocus();
    this.apply();
  }

  /** Smoothly follow `target`, leaning a little toward `aim` (world XZ, unit). `follow` scales the follow sharpness. */
  update(dt: number, target: Vector3, aim?: Vector2, follow = 1): void {
    const goal = scratch.copy(target);
    if (aim) {
      goal.x += aim.x * this.cfg.aimLead;
      goal.z += aim.y * this.cfg.aimLead;
    }
    const t = 1 - Math.exp(-this.cfg.followSharpness * follow * dt);
    this.focus.lerp(goal, t);
    this.clampFocus();
    this.apply();
  }

  /** Cursor (NDC, -1..1) projected onto the horizontal plane y = height. */
  groundPoint(ndc: Vector2, height: number, out = new Vector3()): Vector3 | null {
    this.plane.constant = -height;
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.ray.intersectPlane(this.plane, out);
  }

  /**
   * Unit XZ direction on the ground, from `from`, toward the screen point `dx, dy` px (y down) away from where `from` shows on a
   * `width` x `height` view; null when it lands on `from` or off the ground. Screen up is ground up: the mouse's own direction.
   */
  groundDirection(from: Vector3, dx: number, dy: number, width: number, height: number): { x: number; z: number } | null {
    const ndc = scratch.copy(from).project(this.camera);
    const target = this.groundPoint(ndcScratch.set(ndc.x + (dx / width) * 2, ndc.y - (dy / height) * 2), from.y, groundScratch);
    if (!target) return null;
    const x = target.x - from.x;
    const z = target.z - from.z;
    const l = Math.hypot(x, z);
    return l > 1e-6 ? { x: x / l, z: z / l } : null;
  }

  private clampFocus(): void {
    if (!this.bounds) return;
    this.focus.x = MathUtils.clamp(this.focus.x, this.bounds.x0, this.bounds.x1);
    this.focus.z = MathUtils.clamp(this.focus.z, this.bounds.z0, this.bounds.z1);
  }

  private apply(): void {
    cameraOffset(this.cfg.pitchDeg, this.cfg.yawDeg, this.cfg.distance * this.zoom, this.offset);
    this.camera.position.copy(this.focus).add(this.offset).add(this.shakeOffset);
    this.camera.lookAt(scratch.copy(this.focus).add(this.shakeOffset));
    this.camera.updateMatrixWorld();
  }
}

const scratch = new Vector3();
const groundScratch = new Vector3();
const ndcScratch = new Vector2();
