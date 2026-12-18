#!/usr/bin/env node
// Meshy GLB -> game-ready GLB: metres, pivot at the feet, +Z forward, textures capped, meshopt + webp, then a hard budget check.
// usage: node art/tools/ingest_glb.mjs <in.glb> --class hero|boss|germ|prop|building --out <out.glb>
//          [--height <m>] [--forward +z|-z|+x|-x] [--no-simplify] [--dry]
// Fails (exit 1, writes nothing) when the result is still over the class budget.
import { dedup, prune, weld, simplify, textureCompress, meshopt } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { statSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { makeIO, glbStats, countTris, sceneBounds } from './glb.mjs';
import { loadBudgets, checkModelBudget } from './budget.mjs';

// Rotation about +Y (radians) that turns the source's forward axis into +Z.
export const FORWARD_YAW = { '+z': 0, '-z': Math.PI, '+x': -Math.PI / 2, '-x': Math.PI / 2 };

/** Wraps the scene in one node: rotate forward to +Z, scale to `height` metres, pivot at the feet (xz centre, min y = 0). */
export function normalizeScene(doc, { height, forward = '+z' }) {
  const b = sceneBounds(doc);
  if (!b) throw new Error('no geometry in the GLB');
  const h = b[4] - b[1];
  if (h <= 0) throw new Error('model has zero height');
  const s = height / h;
  const yaw = FORWARD_YAW[forward];
  if (yaw === undefined) throw new Error(`--forward must be one of ${Object.keys(FORWARD_YAW).join(' ')}`);
  const c = Math.cos(yaw), si = Math.sin(yaw);
  const p = [(b[0] + b[3]) / 2, b[1], (b[2] + b[5]) / 2]; // pivot in source space
  const rp = [(p[0] * c + p[2] * si) * s, p[1] * s, (-p[0] * si + p[2] * c) * s];
  const scene = doc.getRoot().getDefaultScene() ?? doc.getRoot().listScenes()[0];
  const wrapper = doc.createNode('ingest_root')
    .setRotation([0, Math.sin(yaw / 2), 0, Math.cos(yaw / 2)])
    .setScale([s, s, s])
    .setTranslation([-rp[0], -rp[1], -rp[2]]);
  for (const child of scene.listChildren()) {
    scene.removeChild(child);
    wrapper.addChild(child);
  }
  scene.addChild(wrapper);
  return { scale: s, sourceHeight: h };
}

export async function ingest(input, opts) {
  const budgets = loadBudgets(opts.root ?? '.');
  const limits = budgets.models[opts.class];
  if (!limits) throw new Error(`unknown class "${opts.class}" (${Object.keys(budgets.models).join(', ')})`);
  const io = await makeIO();
  const doc = await io.read(input);
  const before = { tris: countTris(doc), bytes: statSync(input).size };
  const norm = normalizeScene(doc, { height: opts.height ?? limits.height, forward: opts.forward });

  await doc.transform(dedup(), prune());
  if (opts.simplify !== false && countTris(doc) > limits.tris) {
    await MeshoptSimplifier.ready;
    await doc.transform(weld());
    for (let i = 0; i < 4 && countTris(doc) > limits.tris; i++) {
      const ratio = (limits.tris * (0.97 - i * 0.05)) / countTris(doc);
      await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.05 }));
    }
  }
  await doc.transform(
    textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [limits.tex, limits.tex], quality: 82 }),
    meshopt({ encoder: MeshoptEncoder, level: 'high' }),
  );
  const buf = await io.writeBinary(doc);
  const tmp = `${opts.out}.tmp`;
  mkdirSync(dirname(opts.out), { recursive: true });
  writeFileSync(tmp, buf);
  const after = await glbStats(tmp, io);
  const errors = checkModelBudget(after, limits, `${opts.out} (${opts.class})`);
  if (errors.length) {
    const { rmSync } = await import('node:fs');
    rmSync(tmp);
    return { ok: false, errors, before, after, norm };
  }
  const { renameSync } = await import('node:fs');
  if (opts.dry) (await import('node:fs')).rmSync(tmp);
  else renameSync(tmp, opts.out);
  return { ok: true, errors, before, after, norm };
}

function parseArgs(argv) {
  const o = { simplify: true };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--class') o.class = argv[++i];
    else if (a === '--out') o.out = argv[++i];
    else if (a === '--height') o.height = +argv[++i];
    else if (a === '--forward') o.forward = argv[++i];
    else if (a === '--no-simplify') o.simplify = false;
    else if (a === '--dry') o.dry = true;
    else rest.push(a);
  }
  return { input: rest[0], ...o };
}

if (process.argv[1] && process.argv[1].endsWith('ingest_glb.mjs')) {
  const { input, ...opts } = parseArgs(process.argv.slice(2));
  if (!input || !opts.class || !opts.out) {
    console.error('usage: ingest_glb.mjs <in.glb> --class hero|boss|germ|prop|building --out <out.glb> [--height m] [--forward +z|-z|+x|-x] [--no-simplify] [--dry]');
    process.exit(2);
  }
  const r = await ingest(input, opts).catch((e) => ({ ok: false, errors: [e.message] }));
  if (r.before) {
    console.log(`scale x${r.norm.scale.toFixed(4)} (source height ${r.norm.sourceHeight.toFixed(3)} -> ${(opts.height ?? 'class default')} m)`);
    console.log(`tris ${r.before.tris} -> ${r.after.tris}, bytes ${r.before.bytes} -> ${r.after.bytes}, tex ${r.after.maxTex}px, height ${r.after.height.toFixed(3)} m, minY ${r.after.bounds[1].toFixed(3)}`);
  }
  if (!r.ok) {
    console.error('INGEST FAILED:\n  ' + r.errors.join('\n  '));
    process.exit(1);
  }
  console.log(opts.dry ? 'OK (dry run, nothing written)' : `OK -> ${opts.out}`);
  console.log('next: add/update the asset row in art/manifest.json (file, status), then npm run art:check');
}
