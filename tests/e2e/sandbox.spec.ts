import { expect, test } from '@playwright/test';

test('sandbox: spawn at cursor, god mode, restart', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?debug&seed=7');

  const panel = page.locator('#debug-panel');
  await expect(panel).toBeVisible();
  const count = () => page.evaluate(() => (window as any).__game.actors.length as number);
  const start = await count();

  // Button spawn: the mouse is on the button (over the panel), so the germ lands in front of the player.
  await panel.getByRole('button', { name: /chaser/ }).click();
  expect(await count()).toBe(start + 1);

  // Hotkey: 2 = second spawnable germ, at the cursor. Aim at a floor point beside the player, found through the camera (west, clear of the panel on the right).
  const [sx, sy] = await page.evaluate(() => {
    const g = (window as any).__game;
    const p = g.iso.camera;
    const v = p.position.clone().set(g.player.x - 2.5, 0, g.player.z - 1).project(p);
    return [((v.x + 1) / 2) * innerWidth, ((1 - v.y) / 2) * innerHeight];
  });
  await page.mouse.move(sx!, sy!);
  await page.keyboard.press('Digit2');
  expect(await count()).toBe(start + 2);

  // They landed in different spots.
  const [a, b] = await page.evaluate(() =>
    (window as any).__game.actors.slice(-2).map((x: any) => [x.rb.position.x, x.rb.position.z]),
  );
  expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.5);

  await panel.getByRole('button', { name: /god mode/ }).click();
  await expect(panel.getByRole('button', { name: 'god mode ON' })).toBeVisible();
  await expect(panel.locator('.dbg-live').first()).toContainText('god');

  await panel.getByRole('button', { name: 'clear germs' }).click();
  expect(await count()).toBe(1);

  await panel.getByRole('button', { name: 'restart' }).click();
  expect(await count()).toBe(start);

  expect(errors, errors.join('\n')).toEqual([]);
});
