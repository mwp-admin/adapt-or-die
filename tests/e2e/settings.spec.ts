import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const settings = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage.getItem('adapt-or-die/settings') ?? 'null'));

test('title card opens Settings with O and a click; changes persist and the card keeps waiting', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?nostarter');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.locator('[data-row=title-settings]').click();
  await expect(page.locator('.hud-menu-title', { hasText: 'SETTINGS' })).toBeVisible();
  await expect(page.locator('.hud-logo')).toBeVisible(); // the card is still waiting
  await page.locator('[data-row="Music"]').hover(); // the pointer picks a row
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowLeft');
  expect((await settings(page)).music).toBeCloseTo(0.8);
  await page.keyboard.press('ArrowDown'); // Screen shake
  await page.keyboard.press('ArrowDown'); // Hitstop
  await page.keyboard.press('Enter');
  expect((await settings(page)).hitstop).toBe(false);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'SETTINGS' })).toBeHidden();
  await expect(page.locator('.hud-logo')).toBeVisible(); // Esc closed Settings, it did not start the game
  await page.keyboard.press('KeyO');
  await expect(page.locator('.hud-menu-title', { hasText: 'SETTINGS' })).toBeVisible();
  await page.keyboard.press('Escape');
  await page.reload();
  await page.waitForFunction(() => window.__game !== undefined);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('adapt-or-die/settings')!).music)).toBeCloseTo(0.8);
  expect(errors).toEqual([]);
});

test('pause is a menu: Settings and back, Resume', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect(page.locator('[data-row="Back to town"]')).toBeHidden(); // ?autostart has no town
  await page.locator('[data-row="Settings"]').click();
  await expect(page.locator('.hud-menu-title', { hasText: 'SETTINGS' })).toBeVisible();
  await page.keyboard.press('Escape'); // back to the pause card, not out of the pause
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  await page.keyboard.press('Escape');
  await page.locator('[data-row="Resume"]').click();
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('pause in a run: Restart run and Back to town ask twice, keyboard only', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');

  // The site click left the pointer where the pause card's first rows will appear. A card that opens under a still pointer gets a late
  // hover on that row (about a second later at CI frame rates), which takes the focus back from the keys. Park the pointer first.
  await page.mouse.move(2, 2);
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await page.keyboard.press('ArrowDown'); // Restart run
  await expect(page.locator('[data-row="Restart run"]')).toHaveClass(/\bon\b/);
  await page.keyboard.press('Enter'); // arms
  await expect(page.locator('[data-row="Restart run"]')).toHaveText('Restart run? Press again');
  await page.keyboard.press('ArrowDown'); // moving away disarms
  await expect(page.locator('[data-row="Restart run"]')).toHaveText('Restart run');
  await page.keyboard.press('Enter'); // Back to town: arms
  await expect(page.locator('[data-row="Back to town"]')).toHaveText('Leave the run? Press again');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => window.__hub!.scene() === 'town');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  expect(errors).toEqual([]);
});

test('town: Esc opens the pause card (no run to restart or leave), Settings opens, Esc resumes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect(page.locator('[data-row="Restart run"]')).toBeHidden();
  await expect(page.locator('[data-row="Back to town"]')).toBeHidden();
  await page.locator('[data-row="Settings"]').click();
  await expect(page.locator('.hud-menu-title', { hasText: 'SETTINGS' })).toBeVisible();
  await page.keyboard.press('Escape'); // back to the pause card
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  // a building panel keeps its own Esc: it closes the panel, it does not pause
  await standOnPad(page, 'armory');
  await page.keyboard.press('KeyE');
  await expect(page.locator('[data-panel=armory]')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-panel=armory]')).toBeHidden();
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  expect(errors).toEqual([]);
});
