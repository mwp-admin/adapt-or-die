import { expect, test } from '@playwright/test';

/** the four debuffs (data/tuning/statuses.json) on a live germ: they land, show their numbers and the page stays clean */
test('Frozen, Electrocuted, Poisoned and Ablaze land on a germ in a run without errors', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto('./?autostart&nostarter');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => {
    const g = window.__game!;
    for (let i = 0; i < 4; i++) g.spawnGerm('chaser');
  });
  const first = await page.evaluate(() => window.__game!.actors.length - 4);
  const status = (i: number) => page.evaluate(([f, idx]) => window.__game!.statusOf(f! + idx!), [first, i]);
  await page.evaluate((f) => {
    const g = window.__game!;
    g.applyStatus(f, 'poisoned');
    g.applyStatus(f, 'poisoned');
    g.applyStatus(f + 1, 'frozen');
    g.applyStatus(f + 2, 'electrocuted');
    g.applyStatus(f + 3, 'ablaze');
  }, first);
  await page.waitForTimeout(400);
  // germs spawn side by side, so a shock or a fire may have jumped: each germ has at least its own status
  expect((await status(0))!.names).toContain('poisoned');
  expect((await status(0))!.stacks).toBeGreaterThanOrEqual(2);
  expect((await status(1))!.names).toContain('frozen');
  expect((await status(1))!.speed).toBeLessThan(1);
  expect((await status(2))!.names).toContain('electrocuted');
  expect((await status(3))!.names).toContain('ablaze');
  await page.waitForTimeout(300);
  await page.screenshot({ path: 'test-results/statuses.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});
