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
  await expect(page.getByText('INFECTED')).toBeVisible();
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('dead');

  await page.keyboard.press('KeyR');
  await expect(page.getByText('INFECTED')).toBeHidden();
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(await page.evaluate(() => window.__game!.actors.length)).toBe(start);

  // the body is drawn again: dying shrinks it to nothing, restart must bring it back
  await expect.poll(() => page.evaluate(() => window.__game!.playerView())).toEqual({ visible: true, scale: 1 });

  // alive again: it can die a second time
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('INFECTED')).toBeVisible();

  expect(errors, errors.join('\n')).toEqual([]);
});
