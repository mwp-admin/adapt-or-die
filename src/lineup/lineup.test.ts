import { describe, expect, it } from 'vitest';
import { applyFilter, arrange, buildCatalog, filterFromQuery, manifestRows, type CatalogInput } from './catalog';
import { packRows } from './layout';

const char = (id: string, file: string, tags: string[]) => ({ id, tags, model: { glb: { file } } }) as never;
const input: CatalogInput = {
  characters: [char('player', 'models/k.glb', ['player']), char('chaser', 'models/c.glb', []), char('brute', 'models/b.glb', []), char('boss', 'models/boss.glb', ['boss']), char('dummy', 'models/d.glb', ['dummy'])],
  weapons: [{ id: 'sword', name: 'Sword', held: { file: 'models/w.glb', pos: [0, 0, 0], rot: [0, 0, 0], scale: 1 } }, { id: 'fists', name: 'Fists' }],
  town: { tree: { id: 'tree', model: 'models/town/tree.glb', radius: 2 }, gate: { id: 'gate', model: 'models/town/gate.glb', w: 6, d: 1 }, buildings: [{ id: 'lab', model: 'models/town/lab.glb', w: 8, d: 8 }] },
  props: [{ id: 'vein', model: 'models/level/vein.glb', size: [1, 2], glow: 0.1 }, { id: 'tumour', model: 'models/level/t.glb', size: [1, 2], glow: 0, landmark: { size: [6, 8] } }],
  files: ['models/k.glb', 'models/old.glb', 'models/town/lab.glb'],
};

describe('catalog', () => {
  const all = buildCatalog(input);
  it('sorts every referenced model into its type and leaves the dummy and weaponless out', () => {
    const by = (t: string) => all.filter((e) => e.type === t).map((e) => e.id);
    expect(by('knight')).toEqual(['player']);
    expect(by('germ')).toEqual(['chaser', 'brute']);
    expect(by('boss')).toEqual(['boss']);
    expect(by('weapon')).toEqual(['weapon_sword']);
    expect(by('town')).toEqual(['tree', 'gate', 'lab']);
    expect(by('prop')).toEqual(['vein', 'tumour', 'tumour_landmark']);
    expect(by('unused')).toEqual(['old']);
  });
  it('shows a landmark prop at its landmark size', () => {
    expect(all.find((e) => e.id === 'tumour_landmark')!.fit).toEqual({ w: 7, d: 7 });
  });
  it('filters by type, batch (name or number) and id', () => {
    expect(applyFilter(all, filterFromQuery(new URLSearchParams('type=germ,boss'))).map((e) => e.id)).toEqual(['chaser', 'brute', 'boss']);
    expect(applyFilter(all, filterFromQuery(new URLSearchParams('batch=2'))).map((e) => e.id)).toEqual(['chaser', 'brute']);
    expect(applyFilter(all, filterFromQuery(new URLSearchParams('id=Lab'))).map((e) => e.id)).toEqual(['lab']);
  });
  it('puts the knight in the middle, or adds the scale reference when there is none', () => {
    const germs = applyFilter(all, filterFromQuery(new URLSearchParams('type=germ')));
    const knight = all.find((e) => e.type === 'knight');
    expect(arrange(germs, knight).map((e) => e.id)).toEqual(['chaser', 'player (scale)', 'brute']);
    const mixed = arrange(applyFilter(all, filterFromQuery(new URLSearchParams('type=germ,knight,boss'))), knight);
    expect(mixed.map((e) => e.id)).toEqual(['boss', 'player', 'chaser', 'brute']);
  });
  it('adds the models a manifest lists, at their class, and gives the ones the game uses the row\'s status', () => {
    const m = { version: 1, assets: [{ id: 'chaser', type: 'model', class: 'germ', file: 'public/models/c.glb', status: 'approved', batch: 'germs' }, { id: 'new_germ', type: 'model', class: 'germ', file: 'public/models/germs/new.glb', status: 'concept' }, { id: 'sfx', type: 'sfx', file: 'public/sfx/a.mp3' }, { id: 'sketch', type: 'concept' }] };
    expect(manifestRows(m).map((r) => r.id)).toEqual(['chaser', 'new_germ']);
    const shown = buildCatalog({ ...input, manifest: m, classHeights: { germ: 0.9 } });
    expect(shown.find((e) => e.id === 'chaser')).toMatchObject({ type: 'germ', status: 'approved' });
    expect(shown.find((e) => e.id === 'new_germ')).toMatchObject({ type: 'germ', batch: 'germs', kind: 'raw', status: 'concept', height: 0.9, file: 'models/germs/new.glb' });
    expect(shown).toHaveLength(all.length + 1);
  });
  it('marks the models from before the manifest as legacy, but not the ones nothing uses', () => {
    const shown = buildCatalog({ ...input, legacy: ['public/models/c.glb', 'public/models/old.glb'] });
    expect(shown.find((e) => e.id === 'chaser')!.status).toBe('legacy');
    expect(shown.find((e) => e.id === 'old')!.status).toBeUndefined();
  });
  it('reads a manifest it does not know as no manifest', () => {
    expect(manifestRows({ nope: 1 })).toEqual([]);
    expect(buildCatalog({ ...input, manifest: { nope: 1 } })).toEqual(all);
  });
});

describe('packRows', () => {
  const boxes = (n: number, w = 1, h = 1.5) => Array.from({ length: n }, () => ({ w, h }));
  it('puts one model alone at the origin', () => {
    expect(packRows(boxes(1), 1.6).pos).toEqual([{ u: 0, v: 0 }]);
  });
  it('keeps a few models in one row, centred', () => {
    const p = packRows(boxes(3), 3);
    expect(new Set(p.row).size).toBe(1);
    expect(p.pos.reduce((s, x) => s + x.u, 0)).toBeCloseTo(0);
  });
  it('wraps a crowd into rows so the sheet is not a strip, and no two models overlap', () => {
    const b = boxes(40, 1.2);
    const p = packRows(b, 1.6);
    expect(Math.max(...p.row)).toBeGreaterThan(0);
    expect(p.width / p.depth).toBeLessThan(6);
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(Math.hypot(p.pos[i]!.u - p.pos[j]!.u, p.pos[i]!.v - p.pos[j]!.v)).toBeGreaterThanOrEqual(1.2 - 1e-9);
  });
  it('gives a tall model more room in its row', () => {
    const flat = packRows([{ w: 1, h: 1 }, { w: 1, h: 1 }], 0.2);
    const tall = packRows([{ w: 1, h: 1 }, { w: 1, h: 9 }], 0.2);
    expect(tall.depth).toBeGreaterThan(flat.depth);
  });
});
