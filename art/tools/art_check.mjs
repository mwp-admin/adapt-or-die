#!/usr/bin/env node
// `npm run art:check`: manifest is valid, every GLB in public/models and every sfx in public/sfx is inside its budget.
// New GLBs must be in art/manifest.json with a class (budget from art/budgets.json). The GLBs that predate the manifest are
// frozen in art/legacy.json and may only get smaller (`--freeze-legacy` rewrites it; do that only when a legacy model shrinks).
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { validateManifest, loadManifest } from './manifest.mjs';
import { loadBudgets, checkModelBudget, checkSfxBudget, walk, rel } from './budget.mjs';
import { makeIO, glbStats } from './glb.mjs';

export async function runCheck(root = '.', { freeze = false } = {}) {
  const errors = [];
  const manifestPath = join(root, 'art/manifest.json');
  if (!existsSync(manifestPath)) return { errors: ['art/manifest.json is missing'], checked: 0 };
  const manifest = loadManifest(root);
  errors.push(...validateManifest(manifest, root));
  const budgets = loadBudgets(root);
  const legacyPath = join(root, 'art/legacy.json');
  const legacy = existsSync(legacyPath) ? JSON.parse(readFileSync(legacyPath, 'utf8')) : {};
  const byFile = new Map((manifest.assets ?? []).filter((a) => a.file).map((a) => [a.file, a]));

  const io = await makeIO();
  const glbs = walk(join(root, 'public/models'), (p) => p.endsWith('.glb'));
  const frozen = {};
  for (const p of glbs) {
    const key = rel(root, p);
    const s = await glbStats(p, io);
    const a = byFile.get(key);
    if (a && a.status !== 'concept' && a.class) {
      errors.push(...checkModelBudget(s, budgets.models[a.class], `${key} (${a.class})`));
    } else if (legacy[key] && !freeze) {
      const l = legacy[key];
      errors.push(...checkModelBudget(s, { tris: l.tris, bytes: l.bytes, tex: l.tex }, `${key} (legacy, may only shrink)`));
    } else if (freeze) {
      frozen[key] = { tris: s.tris, bytes: s.bytes, tex: s.maxTex };
    } else {
      errors.push(`${key}: not in art/manifest.json. Run art/tools/ingest_glb.mjs and add a manifest row with a class.`);
    }
  }
  if (freeze) writeFileSync(legacyPath, JSON.stringify(frozen, null, 2) + '\n');

  const sfx = walk(join(root, 'public/sfx'), (p) => /\.(mp3|ogg)$/.test(p));
  for (const p of sfx) errors.push(...checkSfxBudget(statSync(p).size, budgets, rel(root, p)));

  const atlas = join(root, 'public/vfx/vfx_atlas.png');
  if (existsSync(atlas) && statSync(atlas).size > budgets.vfx.maxBytes)
    errors.push(`public/vfx/vfx_atlas.png: ${statSync(atlas).size} bytes > budget ${budgets.vfx.maxBytes}`);

  return { errors, checked: glbs.length + sfx.length, glbs: glbs.length, sfx: sfx.length, assets: manifest.assets?.length ?? 0 };
}

if (process.argv[1] && process.argv[1].endsWith('art_check.mjs')) {
  const freeze = process.argv.includes('--freeze-legacy');
  const r = await runCheck('.', { freeze });
  if (r.errors.length) {
    console.error(`art:check FAILED (${r.errors.length})\n  ` + r.errors.join('\n  '));
    process.exit(1);
  }
  console.log(`art:check OK: ${r.assets} manifest rows, ${r.glbs} GLBs, ${r.sfx} sfx within budget${freeze ? ' (legacy.json rewritten)' : ''}`);
}
