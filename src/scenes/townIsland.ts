import type { Cylinder } from '../game/physics/World';
import layout from './town.layout.json';

/** A point of the island's outline: x right, z down the screen, metres. */
export interface Pt {
  x: number;
  z: number;
}

export type IslandSpec = typeof layout.island;

/** The rim reaches well above any dash or jump. */
const RIM_H = 12;

/**
 * The island's outline, `points` points evenly along the rounded rectangle of `bounds` (corner radius `corner`), the edge pulled
 * in by a slow wobble of up to `wobble` m so it is not a box. Clockwise on screen. Everything that has to agree about where the
 * ground ends (the floor, the edge line, the rock underneath, the rim collision) reads this one list.
 */
export function islandOutline(l: typeof layout = layout): Pt[] {
  const { halfX, halfZ } = l.bounds;
  const { corner: c, wobble, points } = l.island;
  const sx = halfX - c;
  const sz = halfZ - c;
  // the eight pieces, in order: a straight edge (from, to, outward normal) or a quarter circle (centre, first angle)
  const pieces: ({ line: [Pt, Pt]; n: Pt } | { arc: Pt; a0: number })[] = [
    { line: [{ x: -sx, z: -halfZ }, { x: sx, z: -halfZ }], n: { x: 0, z: -1 } },
    { arc: { x: sx, z: -sz }, a0: -Math.PI / 2 },
    { line: [{ x: halfX, z: -sz }, { x: halfX, z: sz }], n: { x: 1, z: 0 } },
    { arc: { x: sx, z: sz }, a0: 0 },
    { line: [{ x: sx, z: halfZ }, { x: -sx, z: halfZ }], n: { x: 0, z: 1 } },
    { arc: { x: -sx, z: sz }, a0: Math.PI / 2 },
    { line: [{ x: -halfX, z: sz }, { x: -halfX, z: -sz }], n: { x: -1, z: 0 } },
    { arc: { x: -sx, z: -sz }, a0: Math.PI },
  ];
  const lens = pieces.map((p) => ('line' in p ? Math.hypot(p.line[1].x - p.line[0].x, p.line[1].z - p.line[0].z) : (Math.PI / 2) * c));
  const total = lens.reduce((a, b) => a + b, 0);
  const out: Pt[] = [];
  for (let i = 0; i < points; i++) {
    let s = (i / points) * total;
    let k = 0;
    while (k < pieces.length - 1 && s > lens[k]!) s -= lens[k++]!;
    const piece = pieces[k]!;
    const u = s / lens[k]!;
    let p: Pt;
    let n: Pt;
    if ('line' in piece) {
      const [a, b] = piece.line;
      p = { x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
      n = piece.n;
    } else {
      const a = piece.a0 + (Math.PI / 2) * u;
      n = { x: Math.cos(a), z: Math.sin(a) };
      p = { x: piece.arc.x + n.x * c, z: piece.arc.z + n.z * c };
    }
    const t = (i / points) * Math.PI * 2;
    const w = wobble * (0.5 + 0.5 * (0.6 * Math.sin(t * 3 + 1.3) + 0.4 * Math.sin(t * 7 + 0.4)));
    out.push({ x: p.x - n.x * w, z: p.z - n.z * w });
  }
  return out;
}

/** Is (x, z) over the island's ground? Even-odd test against the outline. */
export function insideOutline(poly: readonly Pt[], x: number, z: number): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

/** How far (x, z) is from the outline's nearest edge, metres. */
export function distToOutline(poly: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[j]!;
    const b = poly[i]!;
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(x - (a.x + dx * t), z - (a.z + dz * t)));
  }
  return best;
}

/**
 * The invisible wall along the edge: upright cylinders of `radius` that touch the outline from outside, about one every `spacing` m
 * (every outline point it takes to get there). Round, so a knight slides along the rim; all outside the ground, so nothing blocks
 * you on the visible floor.
 */
export function islandRim(l: typeof layout = layout, poly: readonly Pt[] = islandOutline(l)): Cylinder[] {
  const { radius, spacing } = l.island.rim;
  const n = poly.length;
  let total = 0;
  for (let i = 0; i < n; i++) total += Math.hypot(poly[(i + 1) % n]!.x - poly[i]!.x, poly[(i + 1) % n]!.z - poly[i]!.z);
  const stride = Math.max(1, Math.floor(spacing / (total / n)));
  const out: Cylinder[] = [];
  for (let i = 0; i < n; i += stride) {
    const a = poly[(i + n - 1) % n]!;
    const b = poly[(i + 1) % n]!;
    const p = poly[i]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    // clockwise on screen (z down): the outward normal of a travel direction (tx, tz) is (tz, -tx)
    out.push({ x: p.x + ((b.z - a.z) / len) * radius, z: p.z - ((b.x - a.x) / len) * radius, r: radius, minY: 0, maxY: RIM_H });
  }
  return out;
}
