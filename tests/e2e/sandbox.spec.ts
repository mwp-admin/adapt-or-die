import { expect, test } from '@playwright/test';

test('sandbox: spawn at cursor, god mode, restart', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?debug');

  const panel = page.locator('#debug-panel');
  await expect(panel).toBeVisible();
  const count = () => page.evaluate(() => (window as any).__game.actors.length as number);
  const start = await count();

  // Button spawn, with the cursor last seen on the floor around the player (the camera follows them, so the screen centre is floor).
  const vp = page.viewportSize()!;
  await page.mouse.move(vp.width * 0.5 - 90, vp.height * 0.5);
  await panel.getByRole('button', { name: /chaser/ }).click();
  expect(await count()).toBe(start + 1);

  // Hotkey: 2 = second spawnable germ.
  await page.mouse.move(vp.width * 0.5 + 90, vp.height * 0.5 + 40);
  await page.keyboard.press('Digit2');
  expect(await count()).toBe(start + 2);

  // They landed where the cursor was: different spots, on the level floor.
  const [a, b] = await page.evaluate(() =>
    (window as any).__game.actors.slice(-2).map((x: any) => [x.rb.position.x, x.rb.position.z]),
  );
  expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(0.5);

  await panel.getByRole('button', { name: /god mode/ }).click();
  await expect(panel.getByRole('button', { name: 'god mode ON' })).toBeVisible();
  await expect(panel.locator('.dbg-live')).toContainText('god');

  await panel.getByRole('button', { name: 'clear germs' }).click();
  expect(await count()).toBe(1);

  await panel.getByRole('button', { name: 'restart' }).click();
  expect(await count()).toBe(start);

  expect(errors, errors.join('\n')).toEqual([]);
});
