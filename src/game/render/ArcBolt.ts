import * as THREE from 'three';

/** Points along a bolt: a zigzag of this many bends reads as lightning, a straight one as a laser. */
const BENDS = 5;
/** How far a bend strays from the straight line, as a share of the bolt's length (capped, so a long bolt is not a snake). */
const STRAY = 0.06;
const MAX_STRAY = 0.45;

/**
 * A flat ribbon along +Z, `length` m long and `width` m wide, bending sideways at a few points (`rand` 0..1 picks each bend).
 * Lies in the XZ plane: the caller sets its height and turns it to the bolt's yaw.
 */
export function boltGeometry(length: number, width: number, rand: () => number = Math.random): THREE.BufferGeometry {
  const pts: [number, number][] = [];
  for (let i = 0; i <= BENDS; i++) {
    const edge = i === 0 || i === BENDS;
    const stray = edge ? 0 : (rand() * 2 - 1) * Math.min(MAX_STRAY, length * STRAY);
    pts.push([stray, (length * i) / BENDS]);
  }
  const pos: number[] = [];
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, z0] = pts[i]!;
    const [x1, z1] = pts[i + 1]!;
    const h = width / 2;
    pos.push(x0 - h, 0, z0, x0 + h, 0, z0, x1 + h, 0, z1, x0 - h, 0, z0, x1 + h, 0, z1, x1 - h, 0, z1);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}
