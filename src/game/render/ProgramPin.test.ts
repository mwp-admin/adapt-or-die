import { describe, expect, it } from 'vitest';
import type * as THREE from 'three';
import { ProgramPin } from './ProgramPin';

const rig = () => {
  const programs = [{ usedTimes: 1 }, { usedTimes: 1 }];
  const renderer = { info: { programs } } as unknown as THREE.WebGLRenderer;
  return { programs, pin: new ProgramPin(renderer, 3) };
};

describe('ProgramPin', () => {
  it('holds every program once, so freeing its last material leaves it compiled', () => {
    const { programs, pin } = rig();
    pin.step();
    pin.step();
    expect(programs.map((p) => p.usedTimes)).toEqual([2, 2]);
    programs[0]!.usedTimes--; // the only material using it is disposed
    expect(programs[0]!.usedTimes).toBeGreaterThan(0);
  });

  it('picks up programs compiled later and stops at the cap', () => {
    const { programs, pin } = rig();
    pin.step();
    programs.push({ usedTimes: 1 }, { usedTimes: 1 });
    pin.step();
    expect(pin.held).toBe(3);
    expect(programs.map((p) => p.usedTimes)).toEqual([2, 2, 2, 1]);
  });
});
