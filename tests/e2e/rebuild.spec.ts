import { expect, test } from '@playwright/test';
import { standOnPad } from './mapFlow';

test('rebuild the Armory from the ruin: cost shows have/need with the short one red, E buys, the level and the save follow', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&reset');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const level = () => page.evaluate(() => window.__hub!.town.buildingLevel('armory'));
  const saved = () => page.evaluate(() => (JSON.parse(localStorage.getItem('adapt-or-die/save')!) as { buildings: Record<string, number> }).buildings.armory);
  expect(await level()).toBe(0);

  await standOnPad(page, 'armory');
  await expect(page.locator('[data-role=prompt]')).toContainText('ruined');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();
  const btn = panel.locator('[data-role=upgrade]');
  await expect(btn).toHaveText('Rebuild (E)');

  // empty-handed: every cost chip is red, E does nothing but stay open
  const chips = panel.locator('[data-role=cost] [data-resource]');
  await expect(chips).toHaveCount(2); // armory L1: oxygen + iron
  await expect(panel.locator('[data-resource][data-short=true]')).toHaveCount(2);
  await expect(chips.first().locator('[data-role=have-need]')).toHaveText('0/6');
  await page.keyboard.press('KeyE');
  expect(await level()).toBe(0);
  await expect(panel).toBeVisible();

  // enough oxygen, no iron: only iron stays red
  await page.evaluate(() => window.__hub!.town.add({ oxygen: 6 }));
  await expect(panel.locator('[data-resource=oxygen]')).toHaveAttribute('data-short', 'false');
  await expect(panel.locator('[data-resource=iron]')).toHaveAttribute('data-short', 'true');

  // afford it: E buys, the panel moves on to L2's cost, the visual and the save follow
  await page.evaluate(() => window.__hub!.town.add({ iron: 1, glucose: 5 }));
  // ...but the Armory waits for the World Tree: the panel says so, the button is off and E buys nothing
  await expect(panel.locator('[data-role=needs]')).toHaveText('Needs World Tree L1');
  await expect(btn).toBeDisabled();
  await page.keyboard.press('KeyE');
  expect(await level()).toBe(0);
  await page.evaluate(() => window.__hub!.town.debugSetBuilding('tree', 1));
  await expect(panel.locator('[data-role=needs]')).toHaveCount(0);
  await expect(btn).toBeEnabled();
  await page.keyboard.press('KeyE');
  await expect.poll(level).toBe(1);
  await expect.poll(saved).toBe(1);
  expect(await page.evaluate(() => window.__hub!.townScene.visualLevel('armory'))).toBe(1);
  await expect(panel.locator('[data-role=level]')).toHaveText('Level 1/3');
  await expect(btn).toHaveText('Upgrade (E)');
  expect(await page.evaluate(() => window.__hub!.town.resource('oxygen'))).toBe(0);
  expect(await page.evaluate(() => window.__hub!.town.resource('glucose'))).toBe(5); // not in the cost: untouched

  // the button works with a click too, up to the top; then E closes
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('tree', 2);
    window.__hub!.town.debugSetAllResources(999);
  });
  await btn.click();
  await expect.poll(level).toBe(2);
  await page.keyboard.press('KeyE');
  await expect.poll(level).toBe(3);
  await expect(panel.locator('[data-role=maxed]')).toBeVisible();
  await expect(btn).toHaveCount(0);
  await page.keyboard.press('KeyE');
  await expect(panel).toBeHidden();
  expect(await level()).toBe(3);

  expect(errors, errors.join('\n')).toEqual([]);
});
