import { execSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { resolve, sep } from 'node:path';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';

function gitSha(): string {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA.slice(0, 7);
  try {
    return execSync('git rev-parse --short HEAD').toString().trim();
  } catch {
    return 'unknown';
  }
}

/** Every .glb under public/ (paths under public/), for the ?lineup sheet's list of models nothing references. */
function modelFiles(): string[] {
  const out: string[] = [];
  const walk = (dir: string): void => {
    for (const e of readdirSync(resolve('public', dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel);
      else if (e.name.endsWith('.glb')) out.push(rel);
    }
  };
  walk('models');
  return out.sort();
}

/**
 * Dev only: saving data/**\/*.json sends the new JSON to the debug panel
 * (src/debug) instead of reloading the page, so the game keeps running and a
 * bad edit just shows its errors.
 */
function dataHotReload(): Plugin {
  const dataDir = resolve('data') + sep;
  return {
    name: 'data-hot-reload',
    apply: 'serve',
    async handleHotUpdate({ file, server }) {
      const abs = resolve(file);
      if (!abs.startsWith(dataDir) || !abs.endsWith('.json')) return;
      const name = `data/${abs.slice(dataDir.length).split(sep).join('/')}`;
      let data: { name: string; json?: unknown; error?: string };
      try {
        data = { name, json: JSON.parse(await readFile(abs, 'utf8')) };
      } catch (e) {
        data = { name, error: `invalid JSON: ${(e as Error).message}` };
      }
      server.ws.send({ type: 'custom', event: 'data:changed', data });
      return [];
    },
  };
}

// GitHub Pages serves the repo at /adapt-or-die/.
export default defineConfig(({ command, isPreview }) => ({
  plugins: [dataHotReload()],
  base: command === 'build' || isPreview ? '/adapt-or-die/' : '/',
  build: {
    // charview.html is a second page (the S1 character on its own); it shares nothing with the game's entry.
    rollupOptions: { input: { main: resolve('index.html'), charview: resolve('charview.html') } },
  },
  define: {
    __BUILD_NUMBER__: JSON.stringify(process.env.GITHUB_RUN_NUMBER ?? 'dev'),
    __COMMIT__: JSON.stringify(gitSha()),
    __MODEL_FILES__: JSON.stringify(modelFiles()),
  },
  test: {
    include: ['src/**/*.test.ts', 'tests/unit/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000, // the level tests generate 120 seeds; a shared CI runner is several times slower than a laptop
  },
}));
