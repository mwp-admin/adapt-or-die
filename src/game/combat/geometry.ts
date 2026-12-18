/** The shape of an attack: an `arc` (radius, angle), a `circle` (radius) or a `rect` lane along the facing (length, width). */
export type AttackShape =
  | { kind: 'arc'; radius: number; arc: number }
  | { kind: 'circle'; radius: number }
  | { kind: 'rect'; length: number; width: number };

/** How far the shape reaches from its origin. */
export function shapeRadius(s: AttackShape): number {
  return s.kind === 'rect' ? s.length : s.radius;
}

/** Is a circle (center, radius) inside `shape` placed at `origin` facing `facing` (unit XZ, `y` = z)? */
export function inShape(
  shape: AttackShape,
  origin: { x: number; z: number },
  facing: { x: number; y: number },
  target: { x: number; z: number },
  targetRadius: number,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  switch (shape.kind) {
    case 'arc':
      return inSector(origin, facing, shape.radius, shape.arc, target, targetRadius);
    case 'circle':
      return Math.hypot(dx, dz) <= shape.radius + targetRadius;
    case 'rect': {
      const along = dx * facing.x + dz * facing.y;
      const side = Math.abs(dx * facing.y - dz * facing.x);
      return along >= -targetRadius && along <= shape.length + targetRadius && side <= shape.width / 2 + targetRadius;
    }
  }
}

/** Is a circle (center, radius) inside the sector in front of `origin`? Pure XZ math. */
export function inSector(
  origin: { x: number; z: number },
  facing: { x: number; y: number },
  radius: number,
  arcDeg: number,
  target: { x: number; z: number },
  targetRadius: number,
): boolean {
  const dx = target.x - origin.x;
  const dz = target.z - origin.z;
  const dist = Math.hypot(dx, dz);
  if (dist > radius + targetRadius) return false;
  if (arcDeg >= 360 || dist <= targetRadius) return true;
  const cos = (dx * facing.x + dz * facing.y) / dist;
  const half = (arcDeg / 2) * (Math.PI / 180);
  // Widen the cone by the angle the target's body covers, so edge-clipping hits count.
  const slack = Math.asin(Math.min(1, targetRadius / dist));
  return Math.acos(Math.max(-1, Math.min(1, cos))) <= half + slack;
}
