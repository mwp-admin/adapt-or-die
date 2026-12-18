import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('boots into the town; a building panel shows name and level 0', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect(page.locator('canvas')).toBeVisible();

  // walk: hold D and the player moves
  const before = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyD');
  const after = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);

  // stand at the Armory door: prompt, E opens the panel, E closes it
  await page.evaluate(() => window.__hub!.townScene.teleport(-9, -5.5));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('armory');
  await expect(page.locator('[data-role=prompt]')).toContainText('Armory');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=name]')).toHaveText('Armory');
  await expect(panel.locator('[data-role=level]')).toHaveText('Level 0/3');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the gate starts a run; dying returns to the town and the run count survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(0);

  await page.evaluate(() => window.__hub!.townScene.teleport(0, -12.5));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');

  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  // counted the moment the card shows
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(1);

  await page.waitForTimeout(1000); // the card ignores input for a moment
  await page.keyboard.press('KeyR');
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });
  await expect(page.getByText('DIED', { exact: true })).toBeHidden();

  await page.reload();
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(1);

  expect(errors, errors.join('\n')).toEqual([]);
});
