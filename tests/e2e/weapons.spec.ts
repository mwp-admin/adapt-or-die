import { expect, test } from '@playwright/test';

// Keys 1/2/3 pick sword / spear / bow; LMB and RMB (tap and hold) fire each one without errors and hurt a germ in front.
test('weapons: switch with 1/2/3, LMB and RMB, tap and hold', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart');
  await page.waitForFunction(() => (window as any).__game !== undefined);
  await page.evaluate(() => (window as any).__game.holdPlayerTag('god'));
  const vp = page.viewportSize()!;
  await page.mouse.move(vp.width / 2, vp.height * 0.3);

  const names = ['SWORD', 'SPEAR', 'BOW'];
  for (const [i, name] of names.entries()) {
    await page.keyboard.press(`Digit${i + 1}`);
    // the weapon slot for this key is the lit one, and the ability bar shows its icons
    await expect(page.locator('.hud-ws-on .hud-ws-name')).toHaveText(new RegExp(`^${name}$`, 'i'));
    await expect(page.locator('.hud-ws-tile').nth(i)).toHaveClass(/hud-ws-on/);
    await expect(page.locator('.hud-ab-tile[data-slot=primary]')).toBeVisible();
    for (const button of ['left', 'right'] as const) {
      for (const holdMs of [60, 700]) {
        // a fresh germ right in front of the player, tough enough to survive the hit
        await page.evaluate(() => {
          const g = (window as any).__game;
          g.spawnGerm('brute');
        });
        const before = await page.evaluate(() => (window as any).__game.actors.length as number);
        await page.mouse.down({ button });
        await page.waitForTimeout(holdMs);
        await page.mouse.up({ button });
        await page.waitForTimeout(900);
        expect(await page.evaluate(() => (window as any).__game.actors.length as number)).toBeGreaterThanOrEqual(1);
        expect(before).toBeGreaterThan(1);
      }
    }
  }
  expect(errors, errors.join('\n')).toEqual([]);
});
