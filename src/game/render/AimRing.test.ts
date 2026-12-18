import type * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CONTENT } from '../testkit';
import { AIM_RING, AimRing, aimAngle, arrowTip } from './AimRing';

describe('aim ring', () => {
  it('the arrow points exactly along the aim vector', () => {
    const ring = new AimRing();
    for (const deg of [0, 30, 90, 135, 180, -90, -150, 271]) {
      const a = (deg * Math.PI) / 180;
      const aim = { x: Math.cos(a), y: Math.sin(a) };
      ring.update(3, 0, -2, aim, true);
      const diff = Math.atan2(Math.sin(ring.pointing - aimAngle(aim)), Math.cos(ring.pointing - aimAngle(aim)));
      expect(Math.abs(diff)).toBeLessThan(1e-6);
    }
  });

  it('is centred on the knight, a hair above the floor, and sits on the rim', () => {
    const ring = new AimRing();
    ring.update(4, 1, 5, { x: 1, y: 0 }, true);
    expect(ring.position.x).toBe(4);
    expect(ring.position.z).toBe(5);
    expect(ring.position.y).toBeGreaterThan(1);
    const tip = arrowTip({ x: 0, y: 1 });
    expect(Math.hypot(tip.x, tip.z)).toBeGreaterThan(AIM_RING.radius);
    // a bigger chevron still starts outside the rim
    expect(Math.hypot(arrowTip({ x: 0, y: 1 }, 2).x, arrowTip({ x: 0, y: 1 }, 2).z)).toBeGreaterThan(AIM_RING.radius + AIM_RING.width / 2);
    expect(tip.z).toBeGreaterThan(0);
  });

  it('hides when told to (dead, menu) and shows again', () => {
    const ring = new AimRing();
    expect(ring.visible).toBe(false);
    ring.update(0, 0, 0, { x: 1, y: 0 }, true);
    expect(ring.visible).toBe(true);
    ring.update(0, 0, 0, { x: 1, y: 0 }, false);
    expect(ring.visible).toBe(false);
  });

  it('the chevron is scaled by the tuned arrowScale, in length and width', () => {
    const size = (scale: number) => {
      const ring = new AimRing(scale);
      const arrow = ring.children[1] as THREE.Mesh;
      arrow.geometry.computeBoundingBox();
      const b = arrow.geometry.boundingBox!;
      ring.destroy();
      return { length: b.max.x - b.min.x, width: b.max.y - b.min.y };
    };
    const base = size(1);
    const x2 = size(CONTENT.tuning.aim.arrowScale);
    expect(CONTENT.tuning.aim.arrowScale).toBe(2);
    expect(x2.length / base.length).toBeCloseTo(2, 5);
    expect(x2.width / base.width).toBeCloseTo(2, 5);
  });
});
