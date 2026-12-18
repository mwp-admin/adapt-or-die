// art/tools: manifest validation, budgets, GLB normalisation + ingest, sprite -> atlas alpha. The tools are plain .mjs (they run from npm
// scripts and CI), so they are imported by a runtime URL: tsc does not type them.
import { describe, expect, it } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Document, NodeIO } from '@gltf-transform/core';

const ROOT = resolve(__dirname, '../..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = async (f: string): Promise<any> => import(/* @vite-ignore */ pathToFileURL(join(ROOT, 'art/tools', f)).href);

const row = (over: Record<string, unknown> = {}) => ({
  id: 'chaser_v2', type: 'model', class: 'germ', model: 'fal-ai/meshy/v6/image-to-3d', prompt: 'a germ', refs: [], owner: 'hugo',
  status: 'concept', ...over,
});

/** A (nx x nz) grid of quads, 2 tris each, bumpy so it does not simplify to nothing: a stand-in for a Meshy mesh. */
function gridGlb(nx: number, nz: number, opts: { height: number; offset?: [number, number, number] }) {
  const doc = new Document();
  const buf = doc.createBuffer();
  const pos: number[] = [];
  const idx: number[] = [];
  const [ox, oy, oz] = opts.offset ?? [0, 0, 0];
  for (let z = 0; z <= nz; z++) for (let x = 0; x <= nx; x++) pos.push(ox + x, oy + ((x + z) % 2 ? opts.height : 0), oz + z);
  for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
    const a = z * (nx + 1) + x, b = a + 1, c = a + nx + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const prim = doc.createPrimitive()
    .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(pos)).setBuffer(buf))
    .setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(idx)).setBuffer(buf));
  const mesh = doc.createMesh('m').addPrimitive(prim);
  doc.createScene('s').addChild(doc.createNode('n').setMesh(mesh));
  return doc;
}

describe('manifest', () => {
  it('accepts a valid row and rejects the usual mistakes', async () => {
    const { validateManifest } = await load('manifest.mjs');
    expect(validateManifest({ version: 1, assets: [row()] }, ROOT)).toEqual([]);
    expect(validateManifest({ version: 1, assets: [row(), row()] }, ROOT).join()).toMatch(/duplicate id/);
    expect(validateManifest({ version: 1, assets: [row({ class: undefined })] }, ROOT).join()).toMatch(/needs a budget class/);
    expect(validateManifest({ version: 1, assets: [row({ type: 'sfx' })] }, ROOT).join()).toMatch(/class is for models only/);
    expect(validateManifest({ version: 1, assets: [row({ status: 'approved' })] }, ROOT).join()).toMatch(/needs a file/);
    expect(validateManifest({ version: 1, assets: [row({ status: 'in-game', file: 'public/models/nope.glb' })] }, ROOT).join()).toMatch(/does not exist/);
    expect(validateManifest({ version: 1, assets: [row({ id: 'Bad Id' })] }, ROOT).length).toBeGreaterThan(0);
    expect(validateManifest({ version: 1, assets: [row({ extra: 1 })] }, ROOT).length).toBeGreaterThan(0);
  });
});

describe('budgets', () => {
  it('flags tris, bytes and texture size', async () => {
    const { checkModelBudget, loadBudgets } = await load('budget.mjs');
    const b = loadBudgets(ROOT);
    expect(b.models.germ).toMatchObject({ tris: 8000, bytes: 500000, tex: 512 });
    expect(b.models.hero).toMatchObject({ tris: 20000, bytes: 1500000, tex: 1024 });
    expect(b.models.prop).toMatchObject({ tris: 2000, bytes: 150000 });
    expect(b.models.building).toMatchObject({ tris: 10000, bytes: 800000 });
    expect(b.sfx.maxBytes).toBe(60000);
    expect(checkModelBudget({ tris: 8000, bytes: 500000, maxTex: 512 }, b.models.germ, 'x')).toEqual([]);
    expect(checkModelBudget({ tris: 8001, bytes: 500001, maxTex: 1024 }, b.models.germ, 'x')).toHaveLength(3);
  });
});

describe('ingest', () => {
  it('scales to the class height, puts the pivot at the feet and centres x/z', async () => {
    const { normalizeScene } = await load('ingest_glb.mjs');
    const { sceneBounds } = await load('glb.mjs');
    const doc = gridGlb(4, 4, { height: 10, offset: [20, 5, -30] });
    const n = normalizeScene(doc, { height: 1.7, forward: '+z' });
    expect(n.scale).toBeCloseTo(0.17);
    const b = sceneBounds(doc);
    expect(b[1]).toBeCloseTo(0);
    expect(b[4]).toBeCloseTo(1.7);
    expect((b[0] + b[3]) / 2).toBeCloseTo(0);
    expect((b[2] + b[5]) / 2).toBeCloseTo(0);
  });

  it('turns the named forward axis into +Z (a mesh long in X becomes long in Z for --forward +x) and rejects bad axes', async () => {
    const { normalizeScene } = await load('ingest_glb.mjs');
    const { sceneBounds } = await load('glb.mjs');
    const doc = gridGlb(8, 2, { height: 2 });
    normalizeScene(doc, { height: 2, forward: '+x' });
    const b = sceneBounds(doc);
    expect(b[5] - b[2]).toBeCloseTo(8 * (2 / 2)); // z extent is the old x extent (8), height stays 2 so scale is 1
    expect(b[3] - b[0]).toBeCloseTo(2);
    expect(() => normalizeScene(gridGlb(1, 1, { height: 1 }), { height: 1, forward: 'up' })).toThrow(/--forward/);
  });

  it('simplifies a too-dense mesh into the class budget and writes a valid GLB; fails (and writes nothing) when it cannot', async () => {
    const { ingest } = await load('ingest_glb.mjs');
    const { glbStats, makeIO } = await load('glb.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'ingest-'));
    const input = join(dir, 'dense.glb');
    const io = (await makeIO()) as NodeIO;
    await io.write(input, gridGlb(60, 60, { height: 0.4 })); // 7200 tris
    const out = join(dir, 'out', 'dense.glb');
    const r = await ingest(input, { class: 'prop', out, root: ROOT });
    expect(r.errors).toEqual([]);
    expect(r.ok).toBe(true);
    const s = await glbStats(out, io);
    expect(s.tris).toBeLessThanOrEqual(2000);
    expect(s.height).toBeCloseTo(1.0, 1);
    expect(s.bounds[1]).toBeCloseTo(0, 1);

    const bad = await ingest(input, { class: 'prop', out: join(dir, 'bad.glb'), simplify: false, root: ROOT });
    expect(bad.ok).toBe(false);
    expect(bad.errors.join()).toMatch(/tris > budget 2000/);
    expect(existsSync(join(dir, 'bad.glb'))).toBe(false);
  });
});

describe('art:check', () => {
  it('passes on the repo as it is', async () => {
    const { runCheck } = await load('art_check.mjs');
    const r = await runCheck(ROOT);
    expect(r.errors).toEqual([]);
    expect(r.glbs).toBeGreaterThan(20);
  });

  it('rejects an unregistered GLB and an oversized sfx, accepts a manifest row with a class', async () => {
    const { runCheck } = await load('art_check.mjs');
    const { makeIO } = await load('glb.mjs');
    const dir = mkdtempSync(join(tmpdir(), 'check-'));
    for (const d of ['art', 'public/models', 'public/sfx']) mkdirSync(join(dir, d), { recursive: true });
    copyFileSync(join(ROOT, 'art/budgets.json'), join(dir, 'art/budgets.json'));
    writeFileSync(join(dir, 'art/manifest.json'), JSON.stringify({ version: 1, assets: [] }));
    await ((await makeIO()) as NodeIO).write(join(dir, 'public/models/new.glb'), gridGlb(2, 2, { height: 1 }));
    writeFileSync(join(dir, 'public/sfx/big.mp3'), Buffer.alloc(60001));
    const r = await runCheck(dir);
    expect(r.errors.join('\n')).toMatch(/new\.glb: not in art\/manifest\.json/);
    expect(r.errors.join('\n')).toMatch(/big\.mp3: 60001 bytes/);

    writeFileSync(join(dir, 'art/manifest.json'), JSON.stringify({ version: 1, assets: [row({ id: 'new', class: 'prop', status: 'in-game', file: 'public/models/new.glb' })] }));
    expect((await runCheck(dir)).errors.join('\n')).not.toMatch(/new\.glb/);
  });
});

describe('vfx atlas', () => {
  it('turns luminance into alpha and crops to the shape', async () => {
    const { lumaToAlpha, alphaBBox } = await load('vfx_atlas.mjs');
    const grey = new Uint8Array(16 * 16);
    for (let y = 4; y < 8; y++) for (let x = 6; x < 12; x++) grey[y * 16 + x] = 255;
    const a = lumaToAlpha(grey);
    expect(a[0]).toBe(0);
    expect(a[5 * 16 + 8]).toBeCloseTo(1, 1);
    expect(alphaBBox(a, 16, 16)).toEqual([6, 4, 12, 8]);
    expect(alphaBBox(new Float32Array(16), 4, 4)).toBeNull();
  });
});
