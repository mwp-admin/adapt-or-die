import { describe, expect, it } from 'vitest';
import { readDataDir } from '../core/content/readDataDir';
import { loadMeta } from '../meta/loader';
import { Town } from '../meta/town';
import { gridStep, inventorySlots, slotLines } from './inventoryModel';

const town = () => new Town(loadMeta(readDataDir('data/meta')).meta!);

describe('inventorySlots', () => {
  it('lists only found resources, in data order, with their counts', () => {
    const t = town();
    t.state.discovered = [];
    expect(inventorySlots(t)).toEqual([]);
    t.add({ iron: 3, glucose: 1 });
    expect(inventorySlots(t).map((s) => [s.id, s.count, s.run])).toEqual([['glucose', 1, 0], ['iron', 3, 0]]);
  });

  it('a resource spent down to 0 stays listed', () => {
    const t = town();
    t.add({ iron: 2 });
    t.state.resources.iron = 0;
    expect(inventorySlots(t).map((s) => s.id)).toContain('iron');
  });

  it('shows the run pouch next to the banked count, and a pouch-only resource counts as found', () => {
    const t = town();
    t.state.discovered = [];
    t.state.resources = { glucose: 4 };
    const slots = inventorySlots(t, { glucose: 2, calcium: 1, amino_acid: 0 });
    expect(slots.map((s) => [s.id, s.count, s.run])).toEqual([['glucose', 4, 2], ['calcium', 0, 1]]);
  });

  it('carries the tooltip fields from the data', () => {
    const t = town();
    t.add({ oxygen: 1 });
    const s = inventorySlots(t).find((x) => x.id === 'oxygen')!;
    const l = slotLines(s);
    expect(l.title).toBe('Oxygen');
    expect(l.what.length).toBeGreaterThan(0);
    expect(l.where).toMatch(/^Found in: /);
    expect(l.counts).toBe(`Banked ${t.resource('oxygen')}`);
    expect(slotLines({ ...s, run: 3 }).counts).toContain('this run +3');
  });
});

describe('gridStep', () => {
  it('moves in rows of 4 and stops at the edges', () => {
    expect(gridStep(0, 6, 4, 'right')).toBe(1);
    expect(gridStep(3, 6, 4, 'right')).toBe(3);
    expect(gridStep(0, 6, 4, 'left')).toBe(0);
    expect(gridStep(4, 6, 4, 'left')).toBe(4);
    expect(gridStep(1, 6, 4, 'down')).toBe(5);
    expect(gridStep(5, 6, 4, 'up')).toBe(1);
    expect(gridStep(1, 6, 4, 'up')).toBe(1);
  });
  it('down onto a short last row lands on its last slot; the last slot stops right', () => {
    expect(gridStep(3, 6, 4, 'down')).toBe(5);
    expect(gridStep(5, 6, 4, 'right')).toBe(5);
    expect(gridStep(5, 6, 4, 'down')).toBe(5);
  });
  it('handles empty and single grids', () => {
    expect(gridStep(0, 0, 4, 'down')).toBe(0);
    expect(gridStep(0, 1, 4, 'down')).toBe(0);
    expect(gridStep(9, 3, 4, 'left')).toBe(1);
  });
});
