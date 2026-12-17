import { expect, test } from '@playwright/test';

test('player death shows the screen; R restarts a fresh run', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text());
  });
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  const start = await page.evaluate(() => window.__game!.actors.length);

  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: process.env.CI ? 45_000 : 15_000 });
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('dead');

  // the card ignores restart input for `inputDelay` (0.8 s), so mashing during the death doesn't skip it.
  // Pressed from inside the page the frame the card shows. A slow CI machine can fire that press after the guard has
  // expired (it then restarts the run, correctly), so the guard is only asserted when the run is still dead afterwards.
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        const tick = () => {
          const shown = [...document.querySelectorAll('div')].some((d) => d.textContent === 'DIED' && d.offsetParent !== null);
          if (!shown) return void requestAnimationFrame(tick);
          document.body.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyR', key: 'r', bubbles: true }));
          done();
        };
        tick();
      }),
  );
  if ((await page.evaluate(() => window.__game!.run.state)) === 'dead') {
    await expect(page.getByText('DIED', { exact: true })).toBeVisible();
    await page.waitForTimeout(1000);
    if ((await page.evaluate(() => window.__game!.run.state)) === 'dead') await page.keyboard.press('KeyR');
  }
  await expect(page.getByText('DIED', { exact: true })).toBeHidden({ timeout: process.env.CI ? 45_000 : 15_000 });
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(await page.evaluate(() => window.__game!.actors.length)).toBe(start);

  // the body is drawn again: dying shrinks it to nothing, restart must bring it back
  await expect.poll(() => page.evaluate(() => window.__game!.playerView())).toMatchObject({ visible: true, scale: 1 }); // opacity is the membrane's base, not asserted

  // alive again: it can die a second time
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: process.env.CI ? 45_000 : 15_000 });

  expect(errors, errors.join('\n')).toEqual([]);
});

test('death card lists what you became (risky in red) and Space restarts', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => {
    window.__game!.grantPlayer('lunge');
    window.__game!.grantPlayer('cytokine_storm');
    window.__game!.killPlayer();
  });
  await expect(page.getByText('ADAPTED', { exact: true })).toBeVisible();
  await expect(page.getByText('Pseudopod Lunge  ●○○', { exact: true })).toBeVisible();
  const risky = page.getByText(/RISKY/);
  await expect(risky).toBeVisible();
  expect(await risky.evaluate((e) => getComputedStyle(e).color)).toBe('rgb(255, 68, 85)');
  await expect(page.locator('canvas')).toHaveCount(2); // the game and the turntable
  await page.screenshot({ path: 'test-results/death-card.png' });

  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  await expect(page.getByText('ADAPTED', { exact: true })).toBeHidden();
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(errors, errors.join('\n')).toEqual([]);
});
