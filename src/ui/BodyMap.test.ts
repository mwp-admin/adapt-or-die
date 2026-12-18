import { describe, expect, it } from 'vitest';
import type { IncursionDef } from '../meta';
import { placeParts, regionOf } from './BodyMap';

const inc = (id: string) => ({ id, name: id }) as unknown as IncursionDef;

describe('placeParts', () => {
  it('matches shapes by incursion id and gives the rest a spare ellipse in order', () => {
    const parts = placeParts([inc('a'), inc('b'), inc('c')], { a: { color: '#111111', shape: { type: 'ellipse', cx: 0.4, cy: 0.4, rx: 0.1, ry: 0.1 } } }, [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.9 }], [0.05, 0.05]);
    expect(parts[0]!.anchor).toEqual([0.4, 0.4]);
    expect(parts[0]!.color).toBe('#111111');
    expect(parts[1]!.anchor).toEqual([0.1, 0.1]);
    expect(parts[2]!.anchor).toEqual([0.9, 0.9]);
    expect(parts[2]!.shapes[0]).toMatchObject({ type: 'ellipse', rx: 0.05 });
  });
  it('an entry whose shapes are all invalid falls back to a spare spot', () => {
    const parts = placeParts([inc('a')], { a: { shape: { type: 'nope' } } }, [{ x: 0.2, y: 0.3 }], [0.05, 0.05]);
    expect(parts[0]!.anchor).toEqual([0.2, 0.3]);
  });
  it('the real data places the three body parts', () => {
    expect(placeParts([inc('brain'), inc('lungs'), inc('gut')]).map((p) => p.shapes.length)).toEqual([1, 2, 1]);
  });
});

describe('regionOf', () => {
  it('reads the region entry; a part with none shows the body picture around its anchor with the default slots', () => {
    expect(regionOf('x', [0.5, 0.5], { x: { image: 'assets/ui/r.jpg', sites: [{ x: 0.1, y: 0.2 }] } })).toEqual({ image: 'assets/ui/r.jpg', crop: undefined, sites: [[0.1, 0.2]] });
    const r = regionOf('y', [0.5, 0.05], {});
    expect(r.crop!.y).toBe(0);
    expect(r.sites.length).toBeGreaterThanOrEqual(6);
  });
});
