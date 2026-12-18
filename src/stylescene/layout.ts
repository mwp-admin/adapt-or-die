// Where everything stands in the ?stylescene room. Pure data + the footprint maths (unit-tested), no three.js scene here.
// Entities are placed by where they stand on art/concept/scene_room.png (pixels of the 1344x768 still), unprojected onto the
// floor by the bench camera, so the compare lines up whatever the room's metres are.

export const CONCEPT_W = 1344;
export const CONCEPT_H = 768;

/** Half extents (metres) and corner radius of the room's floor. */
export const ROOM = { hx: 7.9, hz: 6.1, radius: 2.3, wall: 0.55 } as const;
/** Wall height: tall on the far side, a low rim on the camera side (the camera looks over it, like WallFade does in the game). */
export const WALL = { far: 3.0, near: 1.0 } as const;

export interface Spot {
  /** feet position in concept pixels */
  px: [number, number];
}

export const SPOTS = {
  knight: { px: [650, 488] },
  chasers: [{ px: [596, 337] }, { px: [517, 433] }],
  spikers: [{ px: [338, 482] }, { px: [930, 440] }, { px: [833, 565] }],
  crystal: { px: [782, 330] },
  pillar: { px: [704, 252] },
  blobBig: { px: [990, 612] },
  blobSmall: { px: [1117, 480] },
} as const satisfies Record<string, Spot | readonly Spot[]>;

/** Which way the knight faces on screen: toward screen-right and a little toward the camera (the swing goes to the crystal side). */
export const KNIGHT_FACING_SCREEN = { x: 1, y: 0.4 } as const;

/** Candidate GLBs, first that loads wins: the Meshy style pilots (public/models/style), then today's models so the bench always renders. */
export const MODEL_FILES = {
  knight: ['models/style/knight_meshy.glb', 'models/knight_3d.glb'],
  chaser: ['models/style/germ_green_meshy.glb', 'models/chaser.glb'],
  spiker: ['models/style/germ_blue_meshy.glb', 'models/chaser.glb'],
  crystal: ['models/style/crystal.glb'],
  pillar: ['models/style/pillar.glb'],
  arch: ['models/style/arch.glb'],
  door: ['models/style/door.glb'],
  blob: ['models/style/blob.glb'],
} as const;

/** Wall height at an outward normal (nx, nz) for a camera standing toward (+x, +z): smooth from far (tall) to near (rim). */
export function wallHeight(nx: number, nz: number): number {
  const nd = (nx + nz) * Math.SQRT1_2; // 1 = this wall faces the camera
  const t = Math.min(1, Math.max(0, (nd + 0.2) / 0.7));
  const s = t * t * (3 - 2 * t);
  return WALL.far + (WALL.near - WALL.far) * s;
}

export interface RingPoint {
  x: number;
  z: number;
  /** outward unit normal */
  nx: number;
  nz: number;
  /** distance along the ring */
  s: number;
}

/** The room outline: a rounded rectangle, walked once, with outward normals; the last point is not the first. */
export function ringPoints(hx = ROOM.hx, hz = ROOM.hz, r = ROOM.radius, arcSteps = 8): RingPoint[] {
  const pts: RingPoint[] = [];
  const corners: [number, number, number][] = [
    [hx - r, hz - r, 0], // +x +z, angle 0..90 (x toward z)
    [-(hx - r), hz - r, Math.PI / 2],
    [-(hx - r), -(hz - r), Math.PI],
    [hx - r, -(hz - r), Math.PI * 1.5],
  ];
  for (const [cx, cz, a0] of corners) {
    for (let i = 0; i <= arcSteps; i++) {
      const a = a0 + ((Math.PI / 2) * i) / arcSteps;
      const nx = Math.cos(a);
      const nz = Math.sin(a);
      pts.push({ x: cx + nx * r, z: cz + nz * r, nx, nz, s: 0 });
    }
  }
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i - 1];
    if (b) s += Math.hypot(a.x - b.x, a.z - b.z);
    a.s = s;
  }
  return pts;
}

/** Position and normal at distance `s` along the (closed) ring. */
export function ringAt(ring: readonly RingPoint[], s: number): RingPoint {
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const close = Math.hypot(last.x - first.x, last.z - first.z);
  const total = last.s + close;
  const q = ((s % total) + total) % total;
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const end = i === ring.length - 1 ? total : b.s;
    if (q >= a.s && q <= end) {
      const t = end > a.s ? (q - a.s) / (end - a.s) : 0;
      const nx = a.nx + (b.nx - a.nx) * t;
      const nz = a.nz + (b.nz - a.nz) * t;
      const l = Math.hypot(nx, nz) || 1;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, nx: nx / l, nz: nz / l, s: q };
    }
  }
  return first;
}

/** Deterministic 0..1 stream (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A vein: a wiggling path up the wall in (s, y) space, with branches. Points are [s, y, halfWidth]. */
export function veinPaths(seed: number, ringLength: number, farOnly: (s: number) => boolean): [number, number, number][][] {
  const rand = rng(seed);
  const out: [number, number, number][][] = [];
  const grow = (s0: number, y0: number, dir: number, len: number, w: number, depth: number): void => {
    const path: [number, number, number][] = [];
    let s = s0;
    let y = y0;
    let heading = dir; // radians from "up"; + = along +s
    const steps = Math.max(4, Math.round(len / 0.35));
    for (let i = 0; i <= steps; i++) {
      path.push([s, y, w * (1 - (0.75 * i) / steps)]);
      heading += (rand() - 0.5) * 0.7;
      s += Math.sin(heading) * 0.35;
      y += Math.cos(heading) * 0.35;
      if (depth < 2 && i > 2 && i < steps - 1 && rand() < 0.22) grow(s, y, heading + (rand() < 0.5 ? -1 : 1) * (0.5 + rand() * 0.5), len * (0.4 + rand() * 0.25), w * 0.7, depth + 1);
    }
    out.push(path);
  };
  const n = 26;
  for (let i = 0; i < n; i++) {
    const s = (ringLength * (i + rand() * 0.6)) / n;
    if (!farOnly(s)) continue;
    grow(s, 0.05, (rand() - 0.5) * 0.5, 2.2 + rand() * 1.2, 0.14, 0);
  }
  return out;
}
