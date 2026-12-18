import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

/** a chaser's max HP at Fever 0 (data/characters/chaser.json) */
const CHASER_HP = 30;

test('the Heart: flip Fever switches in its panel (click and arrows), they are saved, and the run shows them and scales the germs', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?town&reset');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const saved = () => page.evaluate(() => (JSON.parse(localStorage.getItem('adapt-or-die/save')!) as { fever: Record<string, boolean> }).fever);

  // a ruined Heart has no switch rows; once rebuilt to L2 it has three: Tough germs and Elites open, Boss rage locked
  await standOnPad(page, 'heart');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=heart]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=name]')).toHaveText('Heart');
  await expect(panel.locator('[data-role=fever]')).toHaveCount(0);
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('tree', 2);
    window.__hub!.town.debugSetBuilding('heart', 2);
  });
  const rows = panel.locator('[data-role=fever] [data-fever]');
  await expect(rows).toHaveCount(3);
  for (const i of [0, 1]) await expect(rows.nth(i)).toHaveAttribute('data-state', 'off');
  await expect(rows.nth(2)).toHaveAttribute('data-state', 'locked');
  await expect(rows.nth(2)).toContainText('Heart L3');
  await rows.nth(2).click({ force: true });
  expect(await saved()).toEqual({});
  // click flips a row; the switches are independent (Elites on without Tough germs)
  await rows.nth(1).click();
  await expect(rows.nth(1)).toHaveAttribute('data-state', 'on');
  await expect(rows.nth(0)).toHaveAttribute('data-state', 'off');
  await expect.poll(saved).toEqual({ elite: true });
  // arrows: up/down move the focus, left/right flip the focused row
  await page.keyboard.press('ArrowUp');
  await expect(rows.nth(0)).toHaveAttribute('data-focus', 'true');
  await page.keyboard.press('ArrowLeft');
  await expect(rows.nth(0)).toHaveAttribute('data-state', 'on');
  await expect.poll(saved).toEqual({ hp: true, elite: true });
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown'); // stops at the last row (locked: a flip does nothing)
  await expect(rows.nth(2)).toHaveAttribute('data-focus', 'true');
  await page.keyboard.press('ArrowRight');
  await expect(rows.nth(2)).toHaveAttribute('data-state', 'locked');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowRight'); // flips Elites off
  await expect(rows.nth(1)).toHaveAttribute('data-state', 'off');
  await expect.poll(saved).toEqual({ hp: true });
  await page.screenshot({ path: 'test-results/heart-panel.png' });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // Tough germs into a run: the HUD tag names it and a germ has +25% HP
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'gut');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await expect(page.locator('[data-role=run-tag]')).toContainText('Tough germs');
  await expect(page.locator('[data-role=run-tag]')).not.toContainText('Elites');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game!.spawnGerm('chaser'));
  const hp = await page.evaluate(() => window.__game!.germ(window.__game!.actors.length - 1)!.max);
  expect(hp).toBe(Math.round(CHASER_HP * 1.25));
  expect(errors, errors.join('\n')).toEqual([]);
});
