import { type Box, type Circle, clampToBounds, pushOutOfBox, pushOutOfCircle } from './collide';

export interface MoverWorld {
  boxes: Box[];
  circles: Circle[];
  halfX: number;
  halfZ: number;
}

export interface MoverConfig {
  speed: number;
  accel: number;
  radius: number;
}

/** Top-down move + collide for the town walk. Fixed step; prevX/prevZ feed render interpolation. */
export class PlayerMover {
  x = 0;
  z = 0;
  vx = 0;
  vz = 0;
  prevX = 0;
  prevZ = 0;

  constructor(private cfg: MoverConfig) {}

  reset(x: number, z: number): void {
    this.x = this.prevX = x;
    this.z = this.prevZ = z;
    this.vx = this.vz = 0;
  }

  /** `dir` is the wanted direction in world XZ (length 0..1). */
  step(dt: number, dir: { x: number; z: number }, world: MoverWorld): void {
    this.prevX = this.x;
    this.prevZ = this.z;
    this.vx = approach(this.vx, dir.x * this.cfg.speed, this.cfg.accel * dt);
    this.vz = approach(this.vz, dir.z * this.cfg.speed, this.cfg.accel * dt);

    const r = this.cfg.radius;
    let p = { x: this.x + this.vx * dt, z: this.z + this.vz * dt };
    for (const b of world.boxes) p = pushOutOfBox({ ...p, r }, b);
    for (const c of world.circles) p = pushOutOfCircle({ ...p, r }, c);
    p = clampToBounds({ ...p, r }, world.halfX, world.halfZ);
    this.x = p.x;
    this.z = p.z;
  }

  /** Interpolated position for rendering. */
  at(alpha: number): { x: number; z: number } {
    return { x: this.prevX + (this.x - this.prevX) * alpha, z: this.prevZ + (this.z - this.prevZ) * alpha };
  }
}

function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(v + step, target) : Math.max(v - step, target);
}
