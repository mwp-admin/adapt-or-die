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

  // Top speed while a key is held, read from the cell's velocity. It waits for the speed to stop rising instead of timing a
  // fixed window, so a slow machine (fewer sim steps per second) doesn't change the answer.
  const run = async (key: string) => {
    const speed = () => page.evaluate(() => { const v = window.__game!.actors[0]!.rb.velocity; return Math.hypot(v.x, v.z); });
    await page.keyboard.down(key);
    let top = 0;
    let steady = 0;
    for (let i = 0; i < 40 && steady < 3; i++) {
      await page.waitForTimeout(100);
      const s = await speed();
      steady = s > 1 && s <= top * 1.02 ? steady + 1 : 0;
      top = Math.max(top, s);
    }
    await page.keyboard.up(key);
    await page.waitForTimeout(500);
    return top;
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
