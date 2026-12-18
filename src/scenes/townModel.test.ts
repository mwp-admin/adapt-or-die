import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta';
import { PlayerMover } from './PlayerMover';
import { nearestInteractable } from './interactables';
import layout from './town.layout.json';
import { buildTownModel, clampLevel } from './townModel';

const meta = loadMeta(readDataDir('data/meta')).meta!;

describe('town layout', () => {
  it('has exactly the buildings in data/meta/buildings (Tree + 4), so the panel always finds its data', () => {
    const ids = [layout.tree.id, ...layout.buildings.map((b) => b.id)].sort();
    expect(ids).toEqual([...meta.buildings.keys()].sort());
  });

  it('every building door is reachable: not inside any collider, and the start is clear', () => {
    const m = buildTownModel();
    const inside = (x: number, z: number) => m.boxes.some((b) => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz) || m.circles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r);
    expect(inside(layout.playerStart.x, layout.playerStart.z)).toBe(false);
    for (const b of layout.buildings) expect(inside(b.door.x, b.door.z), b.id).toBe(false);
    expect(inside(layout.gate.x, layout.gate.z)).toBe(false);
  });

  it('walking from the start into a building door range finds that building', () => {
    const m = buildTownModel();
    const b = layout.buildings[0]!;
    expect(nearestInteractable(m.spots.map((s) => ({ ...s, onInteract: () => {} })), b.door.x, b.door.z)?.id).toBe(b.id);
    expect(nearestInteractable(m.spots.map((s) => ({ ...s, onInteract: () => {} })), layout.playerStart.x, layout.playerStart.z)).toBeNull();
  });

  it('a building blocks the walker', () => {
    const m = buildTownModel();
    const b = layout.buildings[0]!;
    const mover = new PlayerMover({ speed: 7, accel: 1000, radius: 0.5 });
    mover.reset(b.x + b.w / 2 + 2, b.z);
    for (let i = 0; i < 120; i++) mover.step(1 / 60, { x: -1, z: 0 }, { boxes: m.boxes, circles: m.circles, halfX: layout.bounds.halfX, halfZ: layout.bounds.halfZ });
    expect(mover.x).toBeGreaterThanOrEqual(b.x + b.w / 2 + 0.5 - 1e-6);
  });

  it('clampLevel keeps 0..3', () => {
    expect([clampLevel(-1), clampLevel(2.7), clampLevel(9), clampLevel(NaN)]).toEqual([0, 2, 3, 0]);
  });
});
