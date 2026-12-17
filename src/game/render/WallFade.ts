import { type Material, type Mesh } from 'three';

export interface FadeTuning {
  /** XZ distance from the player to a camera-side wall at which it starts to fade. */
  distance: number;
  /** Opacity of a fully faded wall. */
  opacity: number;
  /** 1/s, exponential. */
  sharpness: number;
}

export interface FadeBox {
  pos: readonly [number, number, number];
  size: readonly [number, number, number];
}

/**
 * Target opacity of a wall: faded only when it stands on the camera's side of
 * the player (so it can cover them) and the player is close to it.
 * `camDir` is the unit XZ direction from the player toward the camera.
 */
export function wallOpacity(box: FadeBox, player: { x: number; z: number }, camDir: { x: number; z: number }, t: FadeTuning): number {
  const dx = Math.max(Math.abs(player.x - box.pos[0]) - box.size[0] / 2, 0);
  const dz = Math.max(Math.abs(player.z - box.pos[2]) - box.size[2] / 2, 0);
  const cameraSide = (box.pos[0] - player.x) * camDir.x + (box.pos[2] - player.z) * camDir.z > 0;
  return cameraSide && Math.hypot(dx, dz) < t.distance ? t.opacity : 1;
}

/** Eases a wall mesh's material toward its target opacity. */
export function fadeWall(mesh: Mesh, target: number, dt: number, sharpness: number): void {
  const m = mesh.material as Material;
  m.opacity += (target - m.opacity) * (1 - Math.exp(-sharpness * dt));
  const transparent = m.opacity < 0.995;
  if (transparent !== m.transparent) {
    m.transparent = transparent;
    m.needsUpdate = true; // the shader bakes OPAQUE in: without this the faded box keeps drawing solid
  }
  m.depthWrite = !m.transparent;
}

export interface OcclusionTuning {
  /** Opacity of a box that stands between the camera and the player. */
  opacity: number;
  /** Metres: the sight line is this thick, so a box edge next to the player fades too. */
  radius: number;
  /** 1/s, exponential. */
  sharpness: number;
  /** Heights above the player's feet that the sight line aims at. */
  heights: readonly number[];
}

type V3 = { x: number; y: number; z: number };

/** True when the segment `from` to `to`, thickened by `radius`, passes through the box (slab test). */
export function blocksSight(box: FadeBox, from: V3, to: V3, radius: number): boolean {
  const lo = [box.pos[0] - box.size[0] / 2 - radius, box.pos[1] - box.size[1] / 2 - radius, box.pos[2] - box.size[2] / 2 - radius];
  const hi = [box.pos[0] + box.size[0] / 2 + radius, box.pos[1] + box.size[1] / 2 + radius, box.pos[2] + box.size[2] / 2 + radius];
  const o = [from.x, from.y, from.z];
  const d = [to.x - from.x, to.y - from.y, to.z - from.z];
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]!) < 1e-9) {
      if (o[i]! < lo[i]! || o[i]! > hi[i]!) return false;
      continue;
    }
    let a = (lo[i]! - o[i]!) / d[i]!;
    let b = (hi[i]! - o[i]!) / d[i]!;
    if (a > b) [a, b] = [b, a];
    t0 = Math.max(t0, a);
    t1 = Math.min(t1, b);
    if (t0 > t1) return false;
  }
  return true;
}

/** Target opacity of any room box: faded while it sits on a line from the camera to the player (`player` is the feet). */
export function occlusionOpacity(box: FadeBox, camera: V3, player: V3, t: OcclusionTuning): number {
  const to = { x: player.x, y: player.y, z: player.z };
  for (const h of t.heights) {
    to.y = player.y + h;
    if (blocksSight(box, camera, to, t.radius)) return t.opacity;
  }
  return 1;
}
