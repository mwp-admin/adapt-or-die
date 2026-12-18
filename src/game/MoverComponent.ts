import { Vector2 } from 'three';
import { Component } from '../core';
import { InputComponent } from './input/Input';
import { RigidbodyComponent } from './RigidbodyComponent';

/** `target` turns toward the aim axis; AI brains aim at their target. */
export type FaceMode = 'aim' | 'move' | 'target' | 'lock';

/**
 * Default locomotion: walks from the move axis and turns the body.
 * States change `steer`/`face` through ch.overrides; never written directly.
 */
export class MoverComponent extends Component {
  /** 0 = the action owns horizontal velocity, 1 = full walk control. */
  steer = 1;
  face: FaceMode = 'aim';
  /** Yaw in radians; 0 faces +Z. */
  facingAngle = 0;
  private lastFace: FaceMode = 'aim';

  private readonly slows = new Set<{ k: number }>();

  /**
   * Slows the walk to `k` x (0..1) until the returned function is called; slows multiply.
   * Not an override: those are wiped whenever no action runs. Dashes and other velocity states are not slowed.
   */
  slow(k: number): () => void {
    const s = { k };
    this.slows.add(s);
    return () => this.slows.delete(s);
  }

  /** The product of every active slow (1 when none). */
  get speedMul(): number {
    let m = 1;
    for (const s of this.slows) m *= s.k;
    return m;
  }

  /** Unit facing direction in world XZ. */
  get facing(): Vector2 {
    return new Vector2(Math.sin(this.facingAngle), Math.cos(this.facingAngle));
  }

  override update(dt: number): void {
    const input = this.ch.get(InputComponent);
    const rb = this.ch.get(RigidbodyComponent);
    const move = input.axis('move');
    this.walk(dt, rb, move);
    this.snapToMove(move);
    this.turn(dt, rb, move, input.axis('aim'));
  }

  private walk(dt: number, rb: RigidbodyComponent, move: Vector2): void {
    if (this.steer <= 0) return;
    const s = rb.stats;
    const v = rb.velocity;
    const speed = s.moveSpeed * this.speedMul;
    const goalX = move.x * speed;
    const goalZ = move.y * speed;
    const moving = move.lengthSq() > 1e-6;
    const along = v.x * goalX + v.z * goalZ;
    const air = rb.grounded ? 1 : s.airControl;
    // Reversing or cutting across the current heading gets the turn boost, so direction changes snap.
    const speedNow = Math.hypot(v.x, v.z);
    const cos = moving && speedNow > 0.5 ? along / (speedNow * Math.hypot(goalX, goalZ)) : 1;
    const boost = 1 + (s.turnBoost - 1) * ((1 - cos) / 2);
    const rate = (moving && along >= 0 ? s.accel : s.decel) * boost * air;

    let dx = goalX - v.x;
    let dz = goalZ - v.z;
    const dist = Math.hypot(dx, dz);
    const step = rate * dt;
    if (dist > step) {
      dx *= step / dist;
      dz *= step / dist;
    }
    v.x += dx * this.steer;
    v.z += dz * this.steer;
  }

  /** A state that starts facing the move direction (dash) points there at once instead of swinging round over the dash. */
  private snapToMove(move: Vector2): void {
    if (this.face === 'move' && this.lastFace !== 'move' && move.lengthSq() > 1e-4) {
      this.facingAngle = Math.atan2(move.x, move.y);
    }
    this.lastFace = this.face;
  }

  private turn(dt: number, rb: RigidbodyComponent, move: Vector2, aim: Vector2): void {
    let dir: Vector2 | null = null;
    if (this.face === 'aim' || this.face === 'target') dir = aim;
    else if (this.face === 'move' && move.lengthSq() > 1e-4) dir = move;
    if (!dir || dir.lengthSq() < 1e-8) return;
    const goal = Math.atan2(dir.x, dir.y);
    const diff = wrapAngle(goal - this.facingAngle);
    const maxStep = rb.stats.turnRate * dt;
    this.facingAngle = wrapAngle(this.facingAngle + Math.max(-maxStep, Math.min(maxStep, diff)));
  }
}

export function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
