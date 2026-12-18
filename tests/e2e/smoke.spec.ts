import { expect, test } from '@playwright/test';

test('game boots, renders, has no console errors, and the player moves', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');

  const canvas = page.locator('canvas');
  await expect(canvas).toBeVisible();
  const box = await canvas.boundingBox();
  expect(box?.width).toBeGreaterThan(0);
  expect(box?.height).toBeGreaterThan(0);

  await expect(page.locator('#build')).toContainText('build #');

  await page.waitForFunction(() => window.__game !== undefined);
  const start = await page.evaluate(() => ({ ...window.__game!.player }));

  // No LMB click: it starts a sword swing, which roots the player for its windup/strike/recover.
  // Hold D until the player has moved instead of for a fixed time: sim time is frame-driven, and a slow runner renders few frames in 500ms.
  await page.keyboard.down('KeyD');
  await page.waitForFunction((x0) => window.__game!.player.x - x0 > 0.5, start.x, { timeout: 15_000 });
  await page.keyboard.up('KeyD');

  expect(errors, errors.join('\n')).toEqual([]);
});
