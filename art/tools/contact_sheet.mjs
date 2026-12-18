// Contact sheet: a picture of the ?lineup scene, saved to art/contact/<name>.png (the review gate of an art batch).
//   npm run art:contact -- --batch germs          (batch: knight, germs, boss, town, props, or 1-5)
//   npm run art:contact -- --type germ,boss --name my_check
//   npm run art:contact -- --id chaser,brute
//   npm run art:contact                           (everything the game uses)
// Needs a build (npm run build): it serves dist/ with vite preview. --url <page> checks a deployed build instead.
// Options: --size 1920x1080  --out art/contact  --name <file name>  --fx|--lowfx  --wait <ms of idle clips>  --no-labels
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const [width, height] = opt('size', '1920x1080').split('x').map(Number);
const outDir = resolve(root, opt('out', 'art/contact'));
const filters = ['batch', 'type', 'id'].filter((k) => opt(k));
const name = opt('name', filters.length ? filters.map((k) => opt(k).replace(/[^\w]+/g, '-')).join('_') : 'all');
// a free port: other people's servers (and other worktrees' previews) are often running
const port = Number(opt('port', 0)) || (await new Promise((ok) => { const s = createServer().listen(0, () => { const { port } = s.address(); s.close(() => ok(port)); }); }));
const external = opt('url');

let server = null;
let base = external;
if (!external) {
  server = spawn('npx', ['vite', 'preview', '--port', String(port), '--strictPort'], { cwd: root, stdio: 'ignore' });
  base = `http://localhost:${port}/adapt-or-die/`;
  for (let i = 0; i < 50; i++) {
    if (await fetch(base).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 200));
    if (i === 49) throw new Error(`no server on ${base}: run npm run build first`);
  }
}

const q = new URLSearchParams({ lineup: '' });
for (const k of filters) q.set(k, opt(k));
q.set(flag('lowfx') ? 'lowfx' : 'fx', '');
if (flag('no-labels')) q.set('labels', '0');
const url = `${base}?${q.toString().replace(/=(&|$)/g, '$1')}`;

// a real GPU where there is one (Metal on a Mac): the look is the game's. ART_GPU=swiftshader forces the software renderer.
const gpu = process.env.ART_GPU === 'swiftshader' ? ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] : process.platform === 'darwin' ? ['--use-angle=metal'] : ['--enable-unsafe-swiftshader'];
const browser = await chromium.launch({ args: gpu });
const page = await browser.newPage({ viewport: { width, height } });
const problems = [];
page.on('pageerror', (e) => problems.push(e.message));
page.on('console', (m) => m.type() === 'error' && !/GPU stall/.test(m.text()) && problems.push(m.text()));
await page.goto(url);
await page.waitForFunction(() => window.__lineup?.ready, null, { timeout: 120_000 });
await page.waitForTimeout(Number(opt('wait', 2500)));
mkdirSync(outDir, { recursive: true });
const png = resolve(outDir, `${name}.png`);
await page.screenshot({ path: png });
const info = await page.evaluate(() => ({ items: window.__lineup.items, errors: window.__lineup.errors, triangles: window.__lineup.triangles }));
await browser.close();
server?.kill();

writeFileSync(resolve(outDir, `${name}.json`), `${JSON.stringify(info, null, 2)}\n`);
console.log(`${png}\n${info.items.length} models, ${info.triangles.toLocaleString('en')} triangles`);
for (const i of info.items) console.log(`  ${i.id.padEnd(24)} ${i.type.padEnd(7)} ${String(i.w).padStart(5)} x ${String(i.h).padStart(5)} m ${String(i.tris).padStart(8)} tris${i.status ? `  [${i.status}]` : ''}${i.error ? `  FAILED ${i.error}` : ''}`);
if (info.errors.length || problems.length) {
  console.error(`${info.errors.length} model(s) failed, ${problems.length} console error(s):\n${[...info.errors, ...problems].join('\n')}`);
  process.exit(1);
}
