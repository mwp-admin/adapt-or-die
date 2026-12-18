/** Says when a footstep falls: every `stride` metres a grounded walker covers while moving between `minSpeed` and `maxSpeed` (a dash or a teleport is no walking). */
export class Footsteps {
  private last: { x: number; z: number } | null = null;
  /** metres walked since the last step; starts half a stride in so the first step comes early */
  private walked = 0;

  /** Call once per tick with the walker's position. True on the tick a step lands. */
  step(dt: number, x: number, z: number, grounded: boolean, cfg: { stride: number; minSpeed: number; maxSpeed: number }): boolean {
    const prev = this.last;
    this.last = { x, z };
    if (!prev || !grounded || dt <= 0) return this.rest(cfg);
    const d = Math.hypot(x - prev.x, z - prev.z);
    if (d / dt < cfg.minSpeed || d / dt > cfg.maxSpeed) return this.rest(cfg);
    this.walked += d;
    if (this.walked < cfg.stride) return false;
    this.walked -= cfg.stride;
    return true;
  }

  /** Standing, airborne or just teleported: the next step comes after half a stride. */
  private rest(cfg: { stride: number }): false {
    this.walked = cfg.stride * 0.5;
    return false;
  }

  /** Forget the last position (a scene change or a respawn must not count as a long stride). */
  reset(): void {
    this.last = null;
    this.walked = 0;
  }
}
