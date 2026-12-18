import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

/** a chaser's max HP at Fever 0 (data/characters/chaser.json) */
const CHASER_HP = 30;

test('the Heart: set a Fever in its panel (click and arrows), it is saved, and the run shows it and scales the germs', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?town&reset');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const fever = () => page.evaluate(() => window.__hub!.town.fever);
  const saved = () => page.evaluate(() => (JSON.parse(localStorage.getItem('adapt-or-die/save')!) as { fever: number }).fever);

  // a ruined Heart has no Fever row; once rebuilt to L2 it offers Off, 1, 2 and 3 (locked)
  await standOnPad(page, 'heart');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=heart]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=name]')).toHaveText('Heart');
  await expect(panel.locator('[data-role=fever]')).toHaveCount(0);
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('tree', 3);
    window.__hub!.town.debugSetBuilding('heart', 2);
  });
  const chips = panel.locator('[data-role=fever] [data-fever]');
  await expect(chips).toHaveCount(4);
  await expect(chips.nth(0)).toHaveAttribute('data-state', 'selected');
  await expect(chips.nth(3)).toHaveAttribute('data-state', 'locked');
  await chips.nth(3).click({ force: true });
  expect(await fever()).toBe(0);
  await chips.nth(2).click();
  await expect.poll(fever).toBe(2);
  await expect.poll(saved).toBe(2);
  await page.keyboard.press('ArrowRight'); // stops at the Heart's level
  expect(await fever()).toBe(2);
  await page.keyboard.press('ArrowLeft');
  await expect.poll(fever).toBe(1);
  await expect(chips.nth(1)).toHaveAttribute('data-state', 'selected');
  await page.screenshot({ path: 'test-results/heart-panel.png' });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Fever 1 into a run: the HUD tag says so and a germ has +25% HP
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'gut');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await expect(page.locator('[data-role=run-tag]')).toContainText('Fever 1');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game!.spawnGerm('chaser'));
  const hp = await page.evaluate(() => window.__game!.germ(window.__game!.actors.length - 1)!.max);
  expect(hp).toBe(Math.round(CHASER_HP * 1.25));
  expect(errors, errors.join('\n')).toEqual([]);
});
