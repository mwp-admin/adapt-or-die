import { expect, test } from '@playwright/test';

test('low HP: red vignette + heartbeat, cleared on restart; the cell dims while invulnerable', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined); // models load before the game starts, so input listeners come later than `load`
  await page.mouse.click(200, 200); // unlock audio
  const vignette = page.locator('[data-role=lowhp-vignette]');
  await expect.poll(() => vignette.evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(0);

  // Blink: while the cell carries `invulnerable` its view dims and un-dims (software GL is too slow to catch the 0.15 s hurt window, so hold the tag).
  await page.evaluate(() => {
    (window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('invulnerable');
  });
  const seen = await page.evaluate(
    () =>
      new Promise<number[]>((resolve) => {
        const out: number[] = [];
        const t0 = performance.now();
        const tick = () => {
          out.push(window.__game!.playerView().opacity);
          if (performance.now() - t0 > 1200) resolve(out);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  // the body is translucent to begin with, so compare the two halves of the blink rather than an absolute opacity
  expect(Math.max(...seen), 'the off half dims the cell well below the on half').toBeGreaterThan(Math.min(...seen) * 1.5);
  expect(await page.evaluate(() => window.__game!.playerView().visible), 'dimmed, never hidden').toBe(true);
  await page.evaluate(() => (window as unknown as { release: () => void }).release());
  await expect.poll(() => page.evaluate(() => window.__game!.playerView().visible)).toBe(true);

  // Under 25%: vignette up, heartbeat plays.
  await page.waitForTimeout(300);
  await page.evaluate(() => window.__game!.hurtPlayer(80, true));
  expect(await page.evaluate(() => window.__game!.hp())).toBeLessThan(25);
  await expect.poll(() => vignette.evaluate((e) => Number(getComputedStyle(e).opacity))).toBeGreaterThan(0.1);
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.heartbeat ?? 0)).toBeGreaterThan(0);

  // Dying and restarting clears it.
  await page.evaluate(() => window.__game!.killPlayer());
  await expect.poll(() => vignette.evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(0);
  await page.evaluate(() => window.__game!.run.restart());
  await page.waitForTimeout(300);
  expect(await vignette.evaluate((e) => Number(getComputedStyle(e).opacity))).toBe(0);
  expect(errors).toEqual([]);
});

test('a hit on the player flashes the screen edge red; a self cost does not', async ({ page }) => {
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.click(200, 200);
  const flash = page.locator('[data-role=hurt-flash]');
  expect(await flash.evaluate((e) => e.getAnimations().length), 'idle: nothing playing').toBe(0);
  await page.evaluate(() => window.__game!.hurtPlayer(10, true));
  expect(await flash.evaluate((e) => e.getAnimations().length), 'a self cost stays quiet').toBe(0);
  await page.evaluate(() => window.__game!.hurtPlayer(14));
  expect(await flash.evaluate((e) => e.getAnimations().length), 'a hit pulses the edge').toBeGreaterThan(0);
  expect(Number(await flash.evaluate((e) => getComputedStyle(e).opacity))).toBeGreaterThan(0);
});
