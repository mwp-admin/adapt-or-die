// Budget checks shared by ingest_glb and art_check. Pure functions: easy to test, no I/O besides the readers at the bottom.
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, relative } from 'node:path';

export function loadBudgets(root = '.') {
  return JSON.parse(readFileSync(join(root, 'art/budgets.json'), 'utf8'));
}

/** stats = {tris, bytes, maxTex}; limits = {tris, bytes, tex}. Returns error strings (empty = within budget). */
export function checkModelBudget(stats, limits, label) {
  const errs = [];
  if (stats.tris > limits.tris) errs.push(`${label}: ${stats.tris} tris > budget ${limits.tris}`);
  if (stats.bytes > limits.bytes) errs.push(`${label}: ${stats.bytes} bytes > budget ${limits.bytes}`);
  if (limits.tex && stats.maxTex > limits.tex) errs.push(`${label}: texture ${stats.maxTex}px > budget ${limits.tex}px`);
  return errs;
}

export function checkSfxBudget(bytes, budgets, label) {
  return bytes > budgets.sfx.maxBytes ? [`${label}: ${bytes} bytes > sfx budget ${budgets.sfx.maxBytes}`] : [];
}

export function walk(dir, pred, out = []) {
  if (!existsSync(dir)) return out;
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, pred, out);
    else if (pred(p)) out.push(p);
  }
  return out;
}
export const rel = (root, p) => relative(root, p).split('\\').join('/');
