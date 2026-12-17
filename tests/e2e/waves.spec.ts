import { expect, test } from '@playwright/test';

test('wave 1 arrives after the first delay: tells, then 3 chasers; restart clears them', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?autostart');
  await page.locator('canvas').click();
  const count = () => page.evaluate(() => (window as any).__game.actors.length as number);
  expect(await count()).toBe(1); // just the player
  await expect.poll(count, { timeout: process.env.CI ? 30_000 : 8000 }).toBe(4);
  await page.evaluate(() => (window as any).__game.run.restart());
  expect(await count()).toBe(1);
  expect(errors).toEqual([]);
});
