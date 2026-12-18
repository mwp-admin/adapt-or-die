#!/usr/bin/env node
// White-on-black sprite sheets -> the tintable VFX atlas (public/vfx/vfx_atlas_white.png, 256 px cells, alpha = luminance).
// usage: node art/tools/vfx_atlas.mjs <sprites_dir> [--base public/vfx/vfx_atlas_white.png] [--out public/vfx/vfx_atlas_white.png]
//          [--particles data/tuning/particles.json] [--write-particles] [--fresh]
//   <sprites_dir>/<cell_name>.png: one white shape on black per file. A name that already exists in the atlas replaces that cell,
//   a new name is appended. The grid grows to the next square (5x5 -> 6x6) when needed. --fresh ignores the base atlas.
//   --write-particles rewrites the `atlas` block (image, grid, cells) of particles.json to match; colour stays in the recipes.
import sharp from 'sharp';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { basename, join, relative } from 'node:path';
import { loadBudgets } from './budget.mjs';

/** Luminance -> alpha like the old build script: black floor cut, mild gamma. Returns Float32Array in 0..1. */
export function lumaToAlpha(grey) {
  const a = new Float32Array(grey.length);
  for (let i = 0; i < grey.length; i++) a[i] = Math.pow(Math.min(1, Math.max(0, (grey[i] / 255 - 0.04) / 0.9)), 0.9);
  return a;
}

/** Bounding box [x0,y0,x1,y1) of alpha > threshold, or null if the sprite is empty. */
export function alphaBBox(a, w, h, thr = 0.06) {
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (a[y * w + x] > thr) {
    if (x < x0) x0 = x; if (x >= x1) x1 = x + 1; if (y < y0) y0 = y; if (y >= y1) y1 = y + 1;
  }
  return x1 > x0 ? [x0, y0, x1, y1] : null;
}

/** One sprite file -> CELL x CELL RGBA buffer (white, alpha from luminance, cropped to the shape, centred with a margin). */
export async function spriteCell(file, cell) {
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  const a = lumaToAlpha(data);
  const bb = alphaBBox(a, info.width, info.height);
  if (!bb) throw new Error(`${file}: empty sprite (no shape brighter than the black background)`);
  const mean = data.reduce((s, v) => s + v, 0) / data.length;
  if (mean > 170) throw new Error(`${file}: background is not black (mean luminance ${mean.toFixed(0)}): white-on-black only`);
  const [x0, y0, x1, y1] = bb;
  const w = x1 - x0, h = y1 - y0;
  const alpha = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) alpha[y * w + x] = Math.round(a[(y0 + y) * info.width + x0 + x] * 255);
  const s = (cell * 0.92) / Math.max(w, h);
  const tw = Math.max(1, Math.round(w * s)), th = Math.max(1, Math.round(h * s));
  const small = await sharp(alpha, { raw: { width: w, height: h, channels: 1 } }).resize(tw, th, { kernel: 'lanczos3' }).raw().toBuffer();
  const out = Buffer.alloc(cell * cell * 4, 255);
  const ox = Math.floor((cell - tw) / 2), oy = Math.floor((cell - th) / 2);
  for (let i = 0; i < cell * cell; i++) out[i * 4 + 3] = 0;
  for (let y = 0; y < th; y++) for (let x = 0; x < tw; x++) out[((oy + y) * cell + ox + x) * 4 + 3] = small[y * tw + x];
  return out;
}

/** Cells of an existing atlas PNG -> {name: RGBA buffer}, names row-major from particles.json's atlas block. */
async function baseCells(png, names, grid, cell) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.width !== grid * cell) throw new Error(`${png} is ${info.width}px, expected ${grid} x ${cell}`);
  const out = new Map();
  names.forEach((name, i) => {
    const c = Buffer.alloc(cell * cell * 4);
    const cx = (i % grid) * cell, cy = Math.floor(i / grid) * cell;
    for (let y = 0; y < cell; y++) data.copy(c, y * cell * 4, ((cy + y) * info.width + cx) * 4, ((cy + y) * info.width + cx + cell) * 4);
    out.set(name, c);
  });
  return out;
}

export async function buildAtlas({ spritesDir, base, particles, out, fresh = false, writeParticles = false, root = '.' }) {
  const budgets = loadBudgets(root);
  const cell = budgets.vfx.cell;
  const pj = JSON.parse(readFileSync(particles, 'utf8'));
  const cells = new Map();
  if (!fresh && existsSync(base)) {
    for (const [k, v] of await baseCells(base, pj.atlas.cells, pj.atlas.grid, cell)) cells.set(k, v);
  }
  const files = readdirSync(spritesDir).filter((f) => f.endsWith('.png')).sort();
  const added = [], replaced = [];
  for (const f of files) {
    const name = basename(f, '.png');
    (cells.has(name) ? replaced : added).push(name);
    cells.set(name, await spriteCell(join(spritesDir, f), cell));
  }
  const names = [...cells.keys()];
  const grid = Math.ceil(Math.sqrt(names.length));
  const size = grid * cell;
  const sheet = Buffer.alloc(size * size * 4, 255);
  for (let i = 0; i < size * size; i++) sheet[i * 4 + 3] = 0;
  names.forEach((name, i) => {
    const c = cells.get(name);
    const cx = (i % grid) * cell, cy = Math.floor(i / grid) * cell;
    for (let y = 0; y < cell; y++) c.copy(sheet, ((cy + y) * size + cx) * 4, y * cell * 4, (y + 1) * cell * 4);
  });
  const png = await sharp(sheet, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 9 }).toBuffer();
  const errors = [];
  if (png.length > budgets.vfx.maxBytes) errors.push(`${out}: ${png.length} bytes > vfx budget ${budgets.vfx.maxBytes}`);
  if (!errors.length) {
    writeFileSync(out, png);
    if (writeParticles) {
      pj.atlas = { ...pj.atlas, image: relative('public', out).split('\\').join('/'), grid, cells: names };
      writeFileSync(particles, JSON.stringify(pj, null, 2) + '\n');
    }
  }
  return { errors, grid, size, bytes: png.length, names, added, replaced };
}

if (process.argv[1] && process.argv[1].endsWith('vfx_atlas.mjs')) {
  const args = process.argv.slice(2);
  const o = { base: 'public/vfx/vfx_atlas_white.png', out: 'public/vfx/vfx_atlas_white.png', particles: 'data/tuning/particles.json' };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--base') o.base = args[++i];
    else if (args[i] === '--out') o.out = args[++i];
    else if (args[i] === '--particles') o.particles = args[++i];
    else if (args[i] === '--write-particles') o.writeParticles = true;
    else if (args[i] === '--fresh') o.fresh = true;
    else o.spritesDir = args[i];
  }
  if (!o.spritesDir || !existsSync(o.spritesDir) || !statSync(o.spritesDir).isDirectory()) {
    console.error('usage: vfx_atlas.mjs <sprites_dir> [--base png] [--out png] [--particles json] [--write-particles] [--fresh]');
    process.exit(2);
  }
  const r = await buildAtlas(o).catch((e) => ({ errors: [e.message] }));
  if (r.errors.length) {
    console.error('VFX ATLAS FAILED:\n  ' + r.errors.join('\n  '));
    process.exit(1);
  }
  console.log(`${o.out}: ${r.grid}x${r.grid} cells of 256 px (${r.size}px, ${r.bytes} bytes), ${r.names.length} cells; added [${r.added}] replaced [${r.replaced}]`);
  console.log(o.writeParticles ? `${o.particles} atlas block updated` : 'cell list (paste into data/tuning/particles.json atlas.cells, or rerun with --write-particles):\n' + JSON.stringify(r.names));
}
