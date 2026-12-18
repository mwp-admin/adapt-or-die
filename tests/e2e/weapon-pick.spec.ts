import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('the weapon is picked at the Armory before the run and stays through it', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const weapon = () => page.evaluate(() => window.__game!.weapon());

  // a fresh save: the spear, and the others locked (no digit switches weapons, in town or in a run)
  expect(await weapon()).toBe('spear');
  await page.keyboard.press('Digit3');
  expect(await weapon()).toBe('spear');

  await standOnPad(page, 'armory');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();
  const rows = panel.locator('[data-weapon]');
  await expect(rows).toHaveCount(3);
  await expect(panel.locator('[data-weapon=spear]')).toHaveAttribute('data-state', 'equipped');
  await expect(panel.locator('[data-weapon=sword]')).toHaveAttribute('data-state', 'locked');
  await expect(panel.locator('[data-weapon=bow]')).toHaveAttribute('data-state', 'locked');
  await page.keyboard.press('Digit3'); // locked: nothing happens, and the digit does not reach the game either
  expect(await weapon()).toBe('spear');

  // the Armory's levels wait for the World Tree's: Rebuild is off until the Tree is up
  await expect(panel.locator('[data-role=needs]')).toHaveText('Needs World Tree L1');
  await expect(panel.locator('[data-role=upgrade]')).toBeDisabled();
  await page.evaluate(() => window.__hub!.town.debugSetBuilding('tree', 1));
  await expect(panel.locator('[data-role=needs]')).toHaveCount(0);
  await expect(panel.locator('[data-role=upgrade]')).toBeEnabled();

  // crafted: pick the bow with its key, then the sword with a click
  await page.evaluate(() => window.__hub!.town.debugSetBuilding('armory', 2));
  await expect(panel.locator('[data-weapon=bow]')).toHaveAttribute('data-state', 'owned');
  await page.keyboard.press('Digit3');
  await expect(panel.locator('[data-weapon=bow]')).toHaveAttribute('data-state', 'equipped');
  expect(await weapon()).toBe('bow');
  await panel.locator('[data-weapon=sword]').click();
  expect(await weapon()).toBe('sword');
  await expect(panel.locator('[data-weapon=sword]')).toHaveAttribute('data-state', 'equipped');
  await page.screenshot({ path: 'test-results/armory-weapons.png' });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // into a run: the sword is in the hands, and the digits no longer switch it
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await goFromMap(page, 'lungs');
  await page.waitForFunction(() => window.__hub?.scene() === 'run', undefined, { timeout: SLOW });
  expect(await weapon()).toBe('sword');
  await page.keyboard.press('Digit1');
  await page.keyboard.press('Digit3');
  expect(await weapon()).toBe('sword');
  expect(errors, errors.join('\n')).toEqual([]);
});
