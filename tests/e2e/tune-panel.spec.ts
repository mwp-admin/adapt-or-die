import { expect, test } from '@playwright/test';

// Kreso's tuning panel: F1 / ?tune, sliders change the running game with no reload, Copy JSON lists only the changes.
test('F1 opens the tuning panel; move speed applies live; Copy JSON holds only the change', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./?autostart');
  await page.locator('canvas').click();
  await page.waitForFunction(() => window.__game !== undefined);

  const panel = page.locator('#tune-panel');
  await expect(panel).toBeHidden();
  await page.keyboard.press('F1');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('dash speed');

  const run = async (key: string) => {
    const a = await page.evaluate(() => ({ ...window.__game!.player }));
    await page.keyboard.down(key);
    await page.waitForTimeout(400);
    await page.keyboard.up(key);
    const b = await page.evaluate(() => ({ ...window.__game!.player }));
    await page.waitForTimeout(300);
    return Math.hypot(b.x - a.x, b.z - a.z);
  };
  // opposite directions: the second run must not be clamped by the arena wall
  const slow = await run('KeyD');

  // typing in the panel must not move the cell; Enter hands the keys back to the game
  const row = panel.locator('.tn-item', { hasText: 'move speed' }).first();
  await row.locator('input[type=number]').fill('16');
  await page.keyboard.press('Enter');
  await expect(row).toHaveClass(/tn-changed/);
  const fast = await run('KeyA');
  expect(fast, 'twice the move speed should carry the cell clearly further').toBeGreaterThan(slow * 1.4);

  await panel.getByRole('button', { name: /^Copy JSON/ }).click();
  const copied = JSON.parse(await panel.locator('textarea').inputValue());
  expect(copied).toEqual({ 'data/characters/player.json': { 'stats.moveSpeed': 16 } });

  await panel.getByRole('button', { name: 'reset all' }).click();
  await expect(row).not.toHaveClass(/tn-changed/);
  await page.keyboard.press('F1');
  await expect(panel).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('?tune opens the panel at start', async ({ page }) => {
  await page.goto('./?tune');
  await expect(page.locator('#tune-panel')).toBeVisible();
});
