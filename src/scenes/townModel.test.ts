import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta';
import { PlayerMover } from './PlayerMover';
import { nearestInteractable, zoneDepth, zonesOverlap } from './interactables';
import layout from './town.layout.json';
import { buildingZone, buildTownModel, clampLevel } from './townModel';

const meta = loadMeta(readDataDir('data/meta')).meta!;

describe('town layout', () => {
  it('the dummy plate floats above the damage numbers (they rise from y 2 to about 3.1)', () => {
    expect(layout.dummy.plateHeight).toBeGreaterThan(3.5);
  });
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

  it('the stand-on spots are inside their own zones, and the start is on no zone', () => {
    const spots = buildTownModel().spots.map((s) => ({ ...s, onInteract: () => {} }));
    for (const s of spots) expect(nearestInteractable(spots, s.x, s.z)?.id, s.id).toBe(s.id);
    expect(nearestInteractable(spots, layout.playerStart.x, layout.playerStart.z)).toBeNull();
  });

  it('a building answers from any side: all four sides and the corners, touching its wall', () => {
    const spots = buildTownModel().spots.map((s) => ({ ...s, onInteract: () => {} }));
    const touch = 0.7; // the knight's centre when it leans on a wall
    for (const b of layout.buildings) {
      const ex = b.w / 2 + touch;
      const ez = b.d / 2 + touch;
      for (const [dx, dz] of [[ex, 0], [-ex, 0], [0, ez], [0, -ez], [ex, ez], [-ex, ez], [ex, -ez], [-ex, -ez]] as const) {
        expect(nearestInteractable(spots, b.x + dx, b.z + dz)?.id, `${b.id} ${dx},${dz}`).toBe(b.id);
      }
      // well clear of the building: nothing
      expect(nearestInteractable(spots, b.x, b.z + b.d / 2 + 4)).not.toBe(b.id);
    }
  });

  it('the Tree answers all the way round its trunk, and the gate on both of its sides and under the arch', () => {
    const spots = buildTownModel().spots.map((s) => ({ ...s, onInteract: () => {} }));
    const tr = layout.tree;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const d = tr.radius + 0.7;
      expect(nearestInteractable(spots, tr.x + Math.cos(a) * d, tr.z + Math.sin(a) * d)?.id, `tree ${i}`).toBe('tree');
    }
    const g = layout.gate;
    for (const [dx, dz] of [[0, 1.5], [0, -1.5], [g.w / 2 + 1, 0], [-g.w / 2 - 1, 0], [0, 0]] as const) expect(nearestInteractable(spots, g.x + dx, g.z + dz)?.id, `gate ${dx},${dz}`).toBe('gate');
  });

  it('the zone is the footprint grown by the margin: the whole building, and not much further out', () => {
    for (const b of layout.buildings) {
      const z = buildingZone(b);
      expect(z.kind).toBe('rect');
      if (z.kind !== 'rect') continue;
      const m = (b as { zoneMargin?: number }).zoneMargin ?? layout.zones.margin;
      expect([z.hx, z.hz]).toEqual([b.w / 2 + m, b.d / 2 + m]);
      expect(zoneDepth(z, b.x + b.w / 2 + m + 0.2, b.z)).toBeLessThan(0);
    }
  });

  it('zones never overlap each other, and keep clear of the training dummy ring', () => {
    const s = buildTownModel().spots;
    for (let i = 0; i < s.length; i++) for (let j = i + 1; j < s.length; j++) expect(zonesOverlap(s[i]!.zone, s[j]!.zone), `${s[i]!.id}/${s[j]!.id}`).toBe(false);
    for (const sp of s) expect(zoneDepth(sp.zone, layout.dummy.x, layout.dummy.z), sp.id).toBeLessThanOrEqual(-layout.dummy.ringRadius);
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
