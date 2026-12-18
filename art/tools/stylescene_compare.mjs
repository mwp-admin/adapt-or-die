// Screenshots ?stylescene at the concept's size and puts it next to art/concept/scene_room.png.
// usage: node art/tools/stylescene_compare.mjs [baseUrl] [extra query, e.g. "&dist=14"]
//   default baseUrl = http://localhost:4173/adapt-or-die/ (npm run preview). Writes art/concept/engine_room.png and compare_room.png.
import { chromium } from '@playwright/test';
import sharp from 'sharp';
import { resolve } from 'node:path';

const base = process.argv[2] ?? 'http://localhost:4173/adapt-or-die/';
const extra = process.argv[3] ?? '';
const W = 1344;
const H = 768;
const out = resolve('art/concept');

const b = await chromium.launch({ args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--ignore-gpu-blocklist'] });
const p = await (await b.newContext({ viewport: { width: W, height: H } })).newPage();
const errs = [];
p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
p.on('pageerror', (e) => errs.push(e.message));
await p.goto(`${base}?stylescene&w=${W}&h=${H}${extra}`);
await p.waitForFunction(() => window.__stylescene?.ready, null, { timeout: 90000 });
await p.waitForTimeout(500);
await p.screenshot({ path: `${out}/engine_room.png` });
console.log('models', JSON.stringify(await p.evaluate(() => window.__stylescene.used)));
await b.close();
if (errs.length) {
  console.error('console errors:', errs);
  process.exit(1);
}
const label = (text, x) =>
  Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="34"><rect width="${W}" height="34" fill="#141018"/><text x="12" y="23" font-family="Helvetica" font-size="20" fill="#F4F2EC">${text}</text></svg>`);
await sharp({ create: { width: W * 2, height: H + 34, channels: 3, background: '#141018' } })
  .composite([
    { input: label('concept (art/concept/scene_room.png)'), left: 0, top: 0 },
    { input: label('engine (?stylescene)'), left: W, top: 0 },
    { input: `${out}/scene_room.png`, left: 0, top: 34 },
    { input: `${out}/engine_room.png`, left: W, top: 34 },
  ])
  .png()
  .toFile(`${out}/compare_room.png`);
console.log('wrote art/concept/engine_room.png, compare_room.png');
