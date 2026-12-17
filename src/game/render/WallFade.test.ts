import { describe, expect, it } from 'vitest';
import { BoxGeometry, Mesh, MeshStandardMaterial } from 'three';
import { fadeWall, occlusionOpacity, wallOpacity } from './WallFade';

const T = { distance: 6, opacity: 0.2, sharpness: 12 };
const cam = { x: Math.SQRT1_2, z: Math.SQRT1_2 }; // camera on the +x +z side
const wallPlusX = { pos: [16.5, 1, 0] as const, size: [1, 2, 32] as const };
const wallMinusX = { pos: [-16.5, 1, 0] as const, size: [1, 2, 32] as const };

describe('wallOpacity', () => {
  it('fades a camera-side wall when the player is near it', () => {
    expect(wallOpacity(wallPlusX, { x: 15.5, z: -15.5 }, cam, T)).toBe(0.2);
  });
  it('keeps a camera-side wall solid when the player is far from it', () => {
    expect(wallOpacity(wallPlusX, { x: 0, z: 0 }, cam, T)).toBe(1);
  });
  it('never fades a wall behind the player, even when close', () => {
    expect(wallOpacity(wallMinusX, { x: -15.5, z: 0 }, cam, T)).toBe(1);
  });
});

describe('occlusionOpacity', () => {
  const T2 = { opacity: 0.3, radius: 0.5, sharpness: 12, heights: [0.1, 1] };
  const pillar = { pos: [4, 2, 4] as const, size: [2, 4, 2] as const };
  const camera = { x: 14, y: 14, z: 14 };
  it('fades a box on the line from the camera to the player', () => {
    expect(occlusionOpacity(pillar, camera, { x: 0, y: 0, z: 0 }, T2)).toBe(0.3);
  });
  it('keeps a box solid when it is off the sight line', () => {
    expect(occlusionOpacity(pillar, camera, { x: -6, y: 0, z: 6 }, T2)).toBe(1);
  });
  it('keeps a box solid when it is behind the player', () => {
    expect(occlusionOpacity(pillar, camera, { x: 8, y: 0, z: 8 }, T2)).toBe(1);
  });
});

describe('fadeWall', () => {
  it('flags the material for recompile when it flips between opaque and transparent', () => {
    const mesh = new Mesh(new BoxGeometry(1, 1, 1), new MeshStandardMaterial());
    const m = mesh.material as MeshStandardMaterial;
    const v = m.version;
    fadeWall(mesh, 0.3, 1, 12);
    expect(m.transparent).toBe(true);
    expect(m.version).toBeGreaterThan(v);
    fadeWall(mesh, 1, 1, 12);
    expect(m.transparent).toBe(false);
  });
});
