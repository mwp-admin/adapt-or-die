import { Vector3 } from 'three';

/** Static axis-aligned box. min/max are world-space corners. */
export interface AABB {
  min: Vector3;
  max: Vector3;
}

/** Static upright cylinder (a trunk, a pillar): bodies slide round it instead of catching on corners. */
export interface Cylinder {
  x: number;
  z: number;
  r: number;
  minY: number;
  maxY: number;
}

export function box(cx: number, cy: number, cz: number, sx: number, sy: number, sz: number): AABB {
  return {
    min: new Vector3(cx - sx / 2, cy - sy / 2, cz - sz / 2),
    max: new Vector3(cx + sx / 2, cy + sy / 2, cz + sz / 2),
  };
}

/** Static level geometry the kinematic sim collides against. */
export class PhysicsWorld {
  boxes: AABB[] = [];
  cylinders: Cylinder[] = [];
  /** Infinite floor at this height; null = no floor. */
  groundY: number | null = 0;
  /** Where a body's feet may end a step (x, z). When set, a step that would end outside goes back to where the body stood. */
  keepIn: ((x: number, z: number) => boolean) | null = null;

  add(b: AABB): AABB {
    this.boxes.push(b);
    return b;
  }

  addCylinder(c: Cylinder): Cylinder {
    this.cylinders.push(c);
    return c;
  }

  /** Height of the highest surface under (x, z) at or below p.y: for blob shadows. */
  surfaceBelow(p: Vector3): number {
    let top = this.groundY ?? -Infinity;
    for (const b of this.boxes) {
      if (p.x >= b.min.x && p.x <= b.max.x && p.z >= b.min.z && p.z <= b.max.z && b.max.y <= p.y + 1e-3) {
        top = Math.max(top, b.max.y);
      }
    }
    return top;
  }
}
