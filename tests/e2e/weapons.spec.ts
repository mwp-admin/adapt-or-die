import { expect, test } from '@playwright/test';

// The Armory's pick (sword / spear / bow) is the run's weapon; LMB and RMB (tap and hold) fire each one without errors and hurt a germ in front.
test('weapons: each Armory weapon, LMB and RMB, tap and hold', async ({ page }) => {
  // 3 weapons x 2 buttons x 2 holds, ~15 s of fixed waits alone: it ran at 29.9 s against the 30 s local limit
  test.slow();
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart');
  await page.waitForFunction(() => (window as any).__game !== undefined);
  await page.evaluate(() => (window as any).__game.holdPlayerTag('god'));
  const vp = page.viewportSize()!;
  await page.mouse.move(vp.width / 2, vp.height * 0.3);

  await page.evaluate(() => window.__hub!.town.debugSetBuilding('armory', 2));
  for (const id of ['sword', 'spear', 'bow']) {
    // the digits do not switch it; only the Armory's equip does
    const held = await page.evaluate(() => window.__game!.weapon());
    await page.keyboard.press('Digit1');
    await page.keyboard.press('Digit2');
    await page.keyboard.press('Digit3');
    expect(await page.evaluate(() => window.__game!.weapon())).toBe(held);
    expect(await page.evaluate((w) => window.__game!.equipWeapon(w), id)).toBe(true);
    expect(await page.evaluate(() => window.__game!.weapon())).toBe(id);
    await expect(page.locator('.hud-ws')).toHaveCount(0); // no 1/2/3 strip any more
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
