import { describe, expect, it } from 'vitest';
import { CONTENT } from '../../game/testkit';
import { ROOM_TYPES } from '../../core/content/schema';
import { chamberRect, generateLevel } from '.';
import { scatterDressing } from './dressing';
import { antechamberId, paletteIndex, paletteWeights, roomType } from './roomLook';

const TUNE = CONTENT.tuning.dressing;
const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);
const make = (seed: number) => generateLevel(CONTENT.rooms, CONTENT.tuning.level, seed);

describe('roomType', () => {
  it('names the start, the boss, the cyst rooms and one antechamber on the main path', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      const types = lv.chambers.map((c) => ({ c, t: roomType(lv, c) }));
      expect(types.filter((x) => x.t === 'start' && x.c.kind === 'start')).toHaveLength(1);
      expect(types.filter((x) => x.c.kind === 'shop').map((x) => x.t)).toEqual(['start']); // the Gene Shaper borrows the calm start look
      expect(types.filter((x) => x.t === 'boss')).toHaveLength(1);
      expect(types.filter((x) => x.t === 'antechamber').length).toBeLessThanOrEqual(1);
      for (const { c, t } of types) {
        expect(t === 'chest').toBe(lv.chests.some((k) => k.chamber === c.id));
        if (t === 'antechamber') expect(c.onPath && c.id === antechamberId(lv)).toBe(true);
      }
    }
  });

  it('puts the antechamber right before the boss on the path', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      const ante = lv.chambers.find((c) => roomType(lv, c) === 'antechamber');
      if (!ante) continue;
      const later = lv.chambers.filter((c) => c.onPath && c.kind === 'combat' && c.section > ante.section);
      expect(later).toHaveLength(0);
    }
  });
});

describe('palettes', () => {
  it('start at the first palette and end on the last, in order of depth', () => {
    expect(paletteIndex(TUNE.palettes, 0)).toBe(0);
    expect(paletteIndex(TUNE.palettes, 1)).toBe(TUNE.palettes.length - 1);
    let last = 0;
    for (let s = 0; s <= 1; s += 0.05) {
      const i = paletteIndex(TUNE.palettes, s);
      expect(i).toBeGreaterThanOrEqual(last);
      last = i;
    }
  });

  it('gives a chamber its own palette alone, and a corridor a blend that sums to 1', () => {
    for (const seed of SEEDS.slice(0, 15)) {
      const lv = make(seed);
      for (const c of lv.chambers) {
        const w = paletteWeights(lv, TUNE, c.cx, c.cz);
        expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
        expect(w[paletteIndex(TUNE.palettes, c.section)]).toBeGreaterThan(0.95);
      }
      for (const k of lv.corridors) {
        const w = paletteWeights(lv, TUNE, (k.rect.x0 + k.rect.x1) / 2, (k.rect.z0 + k.rect.z1) / 2);
        expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 6);
      }
    }
  });
});

describe('landmarks', () => {
  const landmarks = TUNE.props.map((p, i) => ({ p, i })).filter(({ p }) => p.landmark);

  it('has one landmark prop per room type', () => {
    expect(landmarks.map(({ p }) => p.landmark!.room).sort()).toEqual([...ROOM_TYPES].sort());
  });

  it('stands one in a room of its type, on its back or side wall, never twice in a room', () => {
    for (const seed of SEEDS) {
      const lv = make(seed);
      const spots = scatterDressing(lv, TUNE).filter((s) => s.landmark);
      for (const c of lv.chambers) {
        const here = spots.filter((s) => s.x >= chamberRect(c).x0 && s.x <= chamberRect(c).x1 && s.z >= chamberRect(c).z0 && s.z <= chamberRect(c).z1);
        expect(here.length, `${c.id} of seed ${seed}`).toBeLessThanOrEqual(1);
        for (const s of here) {
          expect(TUNE.props[s.prop]!.landmark!.room).toBe(roomType(lv, c));
          expect(s.side).not.toBe('south');
        }
      }
    }
  });

  it('finds a place in nearly every room (a room too crowded goes without)', () => {
    let rooms = 0;
    let got = 0;
    for (const seed of SEEDS) {
      const lv = make(seed);
      const spots = scatterDressing(lv, TUNE);
      for (const c of lv.chambers) {
        const t = roomType(lv, c);
        if (t === 'combat') continue;
        rooms++;
        if (spots.some((s) => s.landmark && TUNE.props[s.prop]!.landmark!.room === t && s.x >= chamberRect(c).x0 && s.x <= chamberRect(c).x1 && s.z >= chamberRect(c).z0 && s.z <= chamberRect(c).z1)) got++;
      }
    }
    expect(got / rooms).toBeGreaterThan(0.95);
  });

  it('keeps room-only props in their own rooms and the landmark kin small', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      const lv = make(seed);
      for (const s of scatterDressing(lv, TUNE)) {
        const p = TUNE.props[s.prop]!;
        if (!s.landmark) expect(s.size).toBeLessThanOrEqual(p.size[1]);
      }
    }
  });

  it('keeps the tissue palette of a prop the one of its chamber', () => {
    const lv = make(3);
    for (const s of scatterDressing(lv, TUNE)) {
      const w = paletteWeights(lv, TUNE, s.x, s.z);
      expect(w[s.palette]).toBeGreaterThan(0.95);
    }
  });
});
