import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { IsoCamera } from '../camera/IsoCamera';
import { CONTENT } from '../testkit';
import { VirtualAim } from './virtualAim';

const CFG = CONTENT.tuning.aim.virtual;
const make = () => new VirtualAim(() => CFG);

describe('virtual aim cursor (data/tuning/aim.json)', () => {
  it('stays within the radius however far the mouse goes', () => {
    const v = make();
    for (let i = 0; i < 50; i++) v.push(30, -17);
    expect(Math.hypot(v.x, v.y)).toBeLessThanOrEqual(CFG.radius + 1e-9);
    v.push(9999, 0);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(CFG.radius, 6);
  });

  it('cursor below the knight + an upward move: the aim points up at once', () => {
    const v = make();
    v.push(0, CFG.radius * 3); // parked at the bottom of the radius
    expect(v.direction()!.y).toBeGreaterThan(0.99); // y is down on screen: aiming down
    v.push(0, -(CFG.deadzone + 4));
    const d = v.direction()!;
    expect(d.y).toBeLessThan(-0.99); // up, from one small move
  });

  it('works for every direction, not just up', () => {
    const dirs: [number, number][] = [[1, 0], [-1, 0], [0, -1], [0, 1], [Math.SQRT1_2, -Math.SQRT1_2], [-Math.SQRT1_2, Math.SQRT1_2]];
    for (const [dx, dy] of dirs) {
      const v = make();
      v.push(-dx * 500, -dy * 500); // parked on the opposite side
      v.push(dx * 12, dy * 12);
      const d = v.direction()!;
      expect(d.x * dx + d.y * dy).toBeGreaterThan(0.999);
    }
  });

  it('hand jitter below turnMin does not turn it round', () => {
    const v = make();
    v.push(0, CFG.radius * 3);
    v.push(0, -(CFG.turnMin - 0.5));
    expect(v.direction()!.y).toBeGreaterThan(0.9);
  });

  it('inside the deadzone there is no direction (the last aim stays); idle keeps the aim', () => {
    const v = make();
    expect(v.direction()).toBeNull();
    v.push(CFG.deadzone * 0.5, 0);
    expect(v.direction()).toBeNull();
    v.push(40, 0);
    const a = v.direction();
    v.push(0, 0);
    expect(v.direction()).toEqual(a);
  });
});

/** The camera the game uses: screen up on the glass is up the screen on the ground too. */
describe('screen offset to a ground direction', () => {
  const cam = new IsoCamera(16 / 9, CONTENT.tuning.camera);
  const at = new Vector3(3, 0, -2);
  cam.snapTo(at);

  it('screen up goes away from the camera, screen right goes right', () => {
    const away = { x: -cam.towardCamera.x, z: -cam.towardCamera.z };
    const up = cam.groundDirection(at, 0, -100, 1280, 720)!;
    expect(up.x * away.x + up.z * away.z).toBeGreaterThan(0.99);
    const down = cam.groundDirection(at, 0, 100, 1280, 720)!;
    expect(down.x * away.x + down.z * away.z).toBeLessThan(-0.99);
    const right = cam.groundDirection(at, 100, 0, 1280, 720)!;
    // right = away turned a quarter turn clockwise seen from above (x right, z toward the viewer)
    expect(right.x * away.x + right.z * away.z).toBeCloseTo(0, 2);
    expect(right.x * -away.z + right.z * away.x).toBeGreaterThan(0.99);
  });
});
