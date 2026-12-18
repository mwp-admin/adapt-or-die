import { describe, expect, it } from 'vitest';
import shapesFile from '../scenes/body_map.shapes.json';
import layout from '../scenes/body_map.layout.json';
import { MAX_SITES } from '../meta/sites';
import { anchorOf, focusNext, popupBeside, shapeBounds, shapeCentroid, shapeContains, shapesOf, type Shape } from './bodyMapModel';

const square: Shape = { type: 'polygon', points: [[0.2, 0.2], [0.6, 0.2], [0.6, 0.6], [0.2, 0.6]] };
const ellipse: Shape = { type: 'ellipse', cx: 0.5, cy: 0.5, rx: 0.2, ry: 0.1 };

describe('shapes', () => {
  it('contains: polygon and ellipse, inside and outside', () => {
    expect(shapeContains(square, 0.4, 0.4)).toBe(true);
    expect(shapeContains(square, 0.7, 0.4)).toBe(false);
    expect(shapeContains(ellipse, 0.65, 0.5)).toBe(true);
    expect(shapeContains(ellipse, 0.5, 0.65)).toBe(false);
  });
  it('a rotated ellipse turns its long axis', () => {
    const tall: Shape = { ...ellipse, rot: 90 };
    expect(shapeContains(tall, 0.5, 0.65)).toBe(true);
    expect(shapeContains(tall, 0.65, 0.5)).toBe(false);
  });
  it('centroid and bounds', () => {
    const [cx, cy] = shapeCentroid(square);
    expect(cx).toBeCloseTo(0.4);
    expect(cy).toBeCloseTo(0.4);
    expect(shapeBounds(ellipse)).toEqual({ x0: 0.3, y0: 0.4, x1: 0.7, y1: 0.6 });
  });
  it('anchor: the label wins, else the middle of all the shapes (two lungs sit between them)', () => {
    expect(anchorOf([square], [0.9, 0.1])).toEqual([0.9, 0.1]);
    const left: Shape = { type: 'ellipse', cx: 0.3, cy: 0.5, rx: 0.1, ry: 0.1 };
    const right: Shape = { type: 'ellipse', cx: 0.7, cy: 0.5, rx: 0.1, ry: 0.1 };
    expect(anchorOf([left, right])).toEqual([0.5, 0.5]);
  });
  it('shapesOf takes shape or shapes and drops bad ones', () => {
    expect(shapesOf({ shape: ellipse })).toEqual([ellipse]);
    expect(shapesOf({ shapes: [square, { type: 'blob' }, { type: 'polygon', points: [[0, 0]] }, { type: 'ellipse', cx: 1, cy: 1, rx: 0, ry: 1 }] })).toEqual([square]);
    expect(shapesOf({})).toEqual([]);
  });
});

describe('focusNext', () => {
  const items = [
    { id: 'head', x: 0.5, y: 0.1 },
    { id: 'chest', x: 0.5, y: 0.3 },
    { id: 'gut', x: 0.5, y: 0.55 },
    { id: 'arm', x: 0.2, y: 0.5 },
  ];
  it('walks the nearest item in the direction', () => {
    expect(focusNext(items, 'head', 'down')).toBe('chest');
    expect(focusNext(items, 'chest', 'down')).toBe('gut');
    expect(focusNext(items, 'gut', 'up')).toBe('chest');
    expect(focusNext(items, 'gut', 'left')).toBe('arm');
    expect(focusNext(items, 'arm', 'right')).toBe('gut');
  });
  it('stays put when nothing lies that way, and starts at the first item', () => {
    expect(focusNext(items, 'head', 'up')).toBe('head');
    expect(focusNext(items, 'arm', 'left')).toBe('arm');
    expect(focusNext(items, null, 'down')).toBe('head');
    expect(focusNext([], null, 'down')).toBeNull();
  });
  it('a straight line beats a nearer diagonal', () => {
    const grid = [
      { id: 'a', x: 0.2, y: 0.2 },
      { id: 'near-diag', x: 0.3, y: 0.32 },
      { id: 'straight', x: 0.2, y: 0.5 },
    ];
    expect(focusNext(grid, 'a', 'down')).toBe('straight');
  });
});

describe('popupBeside', () => {
  const part = { x0: 100, y0: 100, x1: 160, y1: 160 };
  it('goes right of the lit item, vertically near its middle', () => {
    const p = popupBeside(part, 250, 120, 600, 600);
    expect(p.left).toBe(172);
    expect(p.top).toBeCloseTo(130 - 42);
  });
  it('flips left, then below, then above, when the side does not fit', () => {
    expect(popupBeside({ x0: 500, y0: 100, x1: 560, y1: 160 }, 250, 120, 600, 600).left).toBe(500 - 12 - 250);
    const narrow = popupBeside({ x0: 200, y0: 100, x1: 300, y1: 160 }, 250, 120, 500, 600);
    expect(narrow.top).toBe(172);
    const low = popupBeside({ x0: 200, y0: 440, x1: 300, y1: 500 }, 250, 120, 500, 540);
    expect(low.top).toBe(440 - 12 - 120);
  });
  it('never leaves the stage', () => {
    const p = popupBeside({ x0: 0, y0: 580, x1: 40, y1: 600 }, 250, 120, 300, 600);
    expect(p.left).toBeGreaterThanOrEqual(6);
    expect(p.top + 120).toBeLessThanOrEqual(594);
  });
});

describe('body_map.shapes.json', () => {
  const parts = Object.entries(shapesFile.body.parts);
  const unit = (n: number) => n >= 0 && n <= 1;
  it('every part has valid shapes inside the image', () => {
    expect(parts.length).toBeGreaterThanOrEqual(3);
    for (const [id, p] of parts) {
      const shapes = shapesOf(p);
      expect(shapes.length, id).toBeGreaterThan(0);
      for (const s of shapes) {
        const b = shapeBounds(s);
        expect([b.x0, b.y0, b.x1, b.y1].every(unit), id).toBe(true);
      }
    }
  });
  it('every region has a picture and at least MAX_SITES anchors inside it, not on top of each other', () => {
    for (const [id, r] of Object.entries(shapesFile.regions)) {
      expect(r.image, id).toMatch(/^assets\/ui\//);
      expect(r.sites.length, id).toBeGreaterThanOrEqual(MAX_SITES);
      for (const a of r.sites) expect(unit(a.x) && unit(a.y), id).toBe(true);
      for (let i = 0; i < r.sites.length; i++) for (let j = i + 1; j < r.sites.length; j++) expect(Math.hypot(r.sites[i]!.x - r.sites[j]!.x, r.sites[i]!.y - r.sites[j]!.y), `${id} ${i}/${j}`).toBeGreaterThan(0.08);
    }
  });
  it('the fallbacks in the layout file are enough for a part with no entry', () => {
    expect(layout.siteSlots.length).toBeGreaterThanOrEqual(MAX_SITES);
    expect(layout.spare.length).toBeGreaterThanOrEqual(1);
  });
});
