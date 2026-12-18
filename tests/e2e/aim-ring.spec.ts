import { expect, test } from '@playwright/test';

const cursor = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.querySelector('canvas')!).cursor);

test('the cursor is hidden while playing and comes back with the pause menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.move(300, 200);
  await expect.poll(() => cursor(page)).toBe('none');

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect.poll(() => cursor(page)).not.toBe('none');

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  await expect.poll(() => cursor(page)).toBe('none');
  expect(errors).toEqual([]);
});

test('the title card shows the cursor', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined);
  await expect.poll(() => cursor(page)).not.toBe('none');
});
