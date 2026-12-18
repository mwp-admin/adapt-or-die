// art/manifest.json: one row per asset (replaces fal_log.md). Validation lives here so `npm run art:check`, CI and the tests share it.
import { z } from 'zod';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const ASSET_TYPES = ['model', 'animation', 'vfx', 'sfx', 'music', 'icon', 'texture', 'concept'];
export const MODEL_CLASSES = ['hero', 'boss', 'germ', 'prop', 'building'];
export const STATUSES = ['concept', 'approved', 'in-game'];

export const assetSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9_]*$/, 'lower_snake_case id'),
    type: z.enum(ASSET_TYPES),
    class: z.enum(MODEL_CLASSES).optional().describe('budget class (models only)'),
    batch: z.string().optional().describe('knight, germs, boss, town, props, vfx, sfx, music, icons'),
    model: z.string().describe('fal model id, e.g. fal-ai/nano-banana/edit'),
    prompt: z.string().min(1),
    refs: z.array(z.string()).default([]).describe('reference image paths in the repo (art/ref/...) or URLs'),
    falRequestId: z.string().optional(),
    owner: z.string().min(1).describe('agent id that made it'),
    status: z.enum(STATUSES),
    file: z.string().optional().describe('path under the repo, e.g. public/models/germs/chaser.glb'),
    notes: z.string().optional(),
  })
  .strict();

export const manifestSchema = z.object({ version: z.literal(1), assets: z.array(assetSchema) }).strict();

/** Returns a list of error strings (empty = valid). `root` is the repo root, used to check files exist. */
export function validateManifest(raw, root = '.') {
  const parsed = manifestSchema.safeParse(raw);
  if (!parsed.success) return parsed.error.issues.map((i) => `manifest.json > ${i.path.join('.')}: ${i.message}`);
  const errors = [];
  const seen = new Set();
  for (const a of parsed.data.assets) {
    const at = `manifest.json > ${a.id}`;
    if (seen.has(a.id)) errors.push(`${at}: duplicate id`);
    seen.add(a.id);
    if (a.type === 'model' && !a.class) errors.push(`${at}: a model needs a budget class (${MODEL_CLASSES.join('/')})`);
    if (a.type !== 'model' && a.class) errors.push(`${at}: class is for models only`);
    if (a.status !== 'concept' && !a.file) errors.push(`${at}: status ${a.status} needs a file`);
    if (a.file && a.status !== 'concept' && !existsSync(join(root, a.file))) errors.push(`${at}: file ${a.file} does not exist`);
    for (const r of a.refs) if (!/^https?:/.test(r) && !existsSync(join(root, r))) errors.push(`${at}: ref ${r} does not exist`);
  }
  return errors;
}

export function loadManifest(root = '.') {
  return JSON.parse(readFileSync(join(root, 'art/manifest.json'), 'utf8'));
}
