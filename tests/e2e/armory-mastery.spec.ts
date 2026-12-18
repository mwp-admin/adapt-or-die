import { expect, test } from '@playwright/test';
import { standOnPad } from './mapFlow';

test('the Armory shows each weapon\'s mastery, and it goes on the weapon in the hands at L3', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('tree', 2);
    window.__hub!.town.debugSetBuilding('armory', 2);
  });
  await standOnPad(page, 'armory');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();

  // below L3 every perk is listed, greyed, with the level it needs
  const perk = (w: string) => panel.locator(`[data-weapon=${w}] [data-role=mastery]`);
  await expect(perk('sword')).toContainText('Cleave');
  await expect(perk('spear')).toContainText('Skewer');
  await expect(perk('bow')).toContainText('Split');
  await expect(perk('bow')).toHaveAttribute('data-state', 'off');
  await expect(perk('bow')).toContainText('Armory L3');
  expect(await page.evaluate(() => window.__game!.mastery())).toBe('');

  // L3: lit, and the sword in the hands has Cleave
  await page.evaluate(() => window.__hub!.town.debugSetBuilding('armory', 3));
  await expect(perk('bow')).toHaveAttribute('data-state', 'on');
  await expect(perk('bow')).not.toContainText('Armory L3');
  await page.waitForFunction(() => window.__game!.mastery() === 'sword');
  await panel.locator('[data-weapon=bow]').click();
  await page.waitForFunction(() => window.__game!.mastery() === 'bow');
  await page.screenshot({ path: 'test-results/armory-mastery.png' });
  expect(errors, errors.join('\n')).toEqual([]);
});
