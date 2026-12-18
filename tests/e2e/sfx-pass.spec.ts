import { expect, test } from '@playwright/test';

test('every recorded sound decodes; walking plays footsteps; big germs die with their own voice', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.click(200, 200); // unlocks the audio
  // all files the tuning names are fetched and decoded (failed ones would leave the synth as the fallback)
  const notDecoded = () =>
    page.evaluate(() => {
      const sfx = window.__game!.sfx as any;
      const t = sfx.opts.tuning();
      return ([...new Set(Object.values(t.samples).flatMap((x: any) => x.files))] as string[]).filter((f) => !sfx.buffer(t.sampleBase + f));
    });
  await expect.poll(notDecoded, { timeout: 20_000 }).toEqual([]);

  // walking
  await page.keyboard.down('KeyD');
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.step ?? 0), { timeout: 8_000 }).toBeGreaterThan(2);
  await page.keyboard.up('KeyD');

  // germs die with their own voice: a chaser with `die_chaser`, a brute with `kill_big`
  await page.evaluate(() => {
    window.__game!.spawnGerm('chaser');
    window.__game!.spawnGerm('brute');
  });
  await page.evaluate(() => window.__game!.killGerms());
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.die_chaser ?? 0)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.kill_big ?? 0)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
