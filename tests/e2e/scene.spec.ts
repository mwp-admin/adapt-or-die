import { expect, test } from '@playwright/test';

// The full look (post-processing, soft shadows, drifting life) must boot clean. CI renders in software, so the
// other specs run on the cheap look automatically; this one forces the full path with ?fx.
test('the full look (?fx) boots with no errors and draws', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?autostart&fx');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.waitForTimeout(2000);
  expect(await page.evaluate(() => window.__game!.env.postEnabled)).toBe(true);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('?lowfx boots with the heavy parts off', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?autostart&lowfx');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => window.__game!.env.postEnabled)).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});
