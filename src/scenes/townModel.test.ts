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

  it('every pad is reachable: not inside any collider, and the start is clear', () => {
    const m = buildTownModel();
    const inside = (x: number, z: number) => m.boxes.some((b) => Math.abs(x - b.x) < b.hx && Math.abs(z - b.z) < b.hz) || m.circles.some((c) => Math.hypot(x - c.x, z - c.z) < c.r);
    expect(inside(layout.playerStart.x, layout.playerStart.z)).toBe(false);
    for (const b of layout.buildings) expect(inside(b.pad.x, b.pad.z), b.id).toBe(false);
    expect(inside(layout.gate.pad.x, layout.gate.pad.z)).toBe(false);
    expect(inside(layout.tree.pad.x, layout.tree.pad.z)).toBe(false);
  });

  it('standing on a pad finds its building; just off the pad finds nothing; the start is on no pad', () => {
    const spots = buildTownModel().spots.map((s) => ({ ...s, onInteract: () => {} }));
    for (const b of layout.buildings) {
      expect(nearestInteractable(spots, b.pad.x, b.pad.z)?.id).toBe(b.id);
      expect(nearestInteractable(spots, b.pad.x + b.pad.r * 0.9, b.pad.z)?.id).toBe(b.id);
      expect(nearestInteractable(spots, b.pad.x, b.pad.z + b.pad.r + 0.3)).toBeNull();
    }
    expect(nearestInteractable(spots, layout.gate.pad.x, layout.gate.pad.z)?.id).toBe('gate');
    expect(nearestInteractable(spots, layout.tree.pad.x, layout.tree.pad.z)?.id).toBe('tree');
    expect(nearestInteractable(spots, layout.playerStart.x, layout.playerStart.z)).toBeNull();
  });

  it('pads do not overlap, so only one is ever under the player', () => {
    const s = buildTownModel().spots;
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(Math.hypot(s[i]!.x - s[j]!.x, s[i]!.z - s[j]!.z), `${s[i]!.id}/${s[j]!.id}`).toBeGreaterThan(s[i]!.radius + s[j]!.radius);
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
