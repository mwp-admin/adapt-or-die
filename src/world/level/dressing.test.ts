import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../game/testkit';
import { chamberAt, generateLevel } from '.';
import { scatterDressing } from './dressing';
import { inRect } from './walls';

const TUNE = CONTENT.tuning.dressing;
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);
const make = (seed: number) => generateLevel(CONTENT.rooms, CONTENT.tuning.level, seed);

describe('scatterDressing', () => {
  it('is the same scatter for the same level, another for another', () => {
    expect(scatterDressing(make(5), TUNE)).toEqual(scatterDressing(make(5), TUNE));
    expect(scatterDressing(make(5), TUNE)).not.toEqual(scatterDressing(make(6), TUNE));
  });

  it('dresses every chamber, and ?lowfx keeps fewer', () => {
    for (const seed of SEEDS.slice(0, 10)) {
      const lv = make(seed);
      const spots = scatterDressing(lv, TUNE);
      for (const c of lv.chambers) expect(spots.some((s) => chamberAt(lv, s.x, s.z)?.id === c.id), `${c.id} of seed ${seed}`).toBe(true);
      expect(scatterDressing(lv, TUNE, true).length).toBeLessThan(spots.length);
    }
  });

  it('stands only on chamber floor, never in a corridor or on a door', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      for (const s of scatterDressing(lv, TUNE)) {
        expect(chamberAt(lv, s.x, s.z), `seed ${seed}`).toBeDefined();
        expect(lv.corridors.some((k) => inRect(k.rect, s.x, s.z))).toBe(false);
        for (const d of lv.doors) expect(Math.abs(s.x - d.box.x) < d.box.hx + s.size / 2 && Math.abs(s.z - d.box.z) < d.box.hz + s.size / 2).toBe(false);
      }
    }
  });

  it('keeps the corridor mouths, hazards, cysts, pillars, spawn slots and the player and boss spots clear', () => {
    const c = TUNE.clearance;
    const near = (x: number, z: number, hx: number, hz: number, px: number, pz: number, r: number, m: number) => Math.abs(px - x) < hx + r + m && Math.abs(pz - z) < hz + r + m;
    for (const seed of SEEDS) {
      const lv = make(seed);
      for (const s of scatterDressing(lv, TUNE)) {
        const r = s.size / 2;
        for (const h of lv.hazards) expect(near(h.x, h.z, h.w / 2, h.d / 2, s.x, s.z, r, c.hazard), `hazard, seed ${seed}`).toBe(false);
        for (const o of lv.obstacles) expect(near(o.x, o.z, o.w / 2, o.d / 2, s.x, s.z, r, c.solid), `pillar, seed ${seed}`).toBe(false);
        for (const ch of lv.chests) expect(near(ch.x, ch.z, ch.size / 2, ch.size / 2, s.x, s.z, r, c.solid), `cyst, seed ${seed}`).toBe(false);
        for (const sl of lv.slots) expect(Math.hypot(sl.x - s.x, sl.z - s.z) >= r + c.spawn - 1e-6, `slot, seed ${seed}`).toBe(true);
        for (const p of [lv.playerSpawn, lv.bossSpawn]) expect(Math.hypot(p.x - s.x, p.z - s.z) >= r + c.spawn - 1e-6).toBe(true);
        for (const k of lv.corridors) expect(near((k.rect.x0 + k.rect.x1) / 2, (k.rect.z0 + k.rect.z1) / 2, (k.rect.x1 - k.rect.x0) / 2, (k.rect.z1 - k.rect.z0) / 2, s.x, s.z, r, c.mouth), `mouth, seed ${seed}`).toBe(false);
      }
    }
  });

  it('props do not overlap each other, and tall ones stay off the camera-side wall', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const lv = make(seed);
      const spots = scatterDressing(lv, TUNE);
      spots.forEach((a, i) => {
        for (const b of spots.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual((a.size + b.size) / 2);
        if (a.side === 'south') expect(TUNE.props[a.prop]!.south, `${TUNE.props[a.prop]!.id} on the south wall`).toBe(true);
      });
    }
  });
});
