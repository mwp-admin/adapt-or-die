import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('the Gym: pick one upgrade per run (key, click), it is saved, and the run applies it and shows it', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?town&reset');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const savedPerk = () => page.evaluate(() => (JSON.parse(localStorage.getItem('adapt-or-die/save')!) as { loadout: { perk?: string } }).loadout.perk ?? null);

  // a ruined Gym offers nothing to rebuild without the World Tree; once both stand, level 1 opens Vitality and Swift
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('tree', 1);
    window.__hub!.town.debugSetBuilding('marrow_gym', 1);
  });
  await standOnPad(page, 'marrow_gym');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=marrow_gym]');
  await expect(panel).toBeVisible();
  const rows = panel.locator('[data-role=perks] [data-perk]');
  await expect(rows).toHaveCount(6);
  await expect(panel.locator('[data-perk=vitality]')).toHaveAttribute('data-state', 'owned');
  await expect(panel.locator('[data-perk=cilia]')).toHaveAttribute('data-state', 'locked');
  await expect(panel).not.toContainText(/armor|chitin/i);

  await page.keyboard.press('Digit3'); // Cilia: locked, nothing happens
  expect(await savedPerk()).toBeNull();
  await page.keyboard.press('Digit2');
  await expect(panel.locator('[data-perk=swift]')).toHaveAttribute('data-state', 'picked');
  await panel.locator('[data-perk=vitality]').click(); // one at a time: it replaces Swift
  await expect(panel.locator('[data-perk=vitality]')).toHaveAttribute('data-state', 'picked');
  await expect(panel.locator('[data-perk=swift]')).toHaveAttribute('data-state', 'owned');
  await expect.poll(savedPerk).toBe('vitality');
  await page.screenshot({ path: 'test-results/gym-perks.png' });
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // into a run: the tag names it, the knight has +30 max HP
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'lungs');
  await page.waitForFunction(() => window.__hub!.scene() === 'run', undefined, { timeout: SLOW });
  await expect(page.locator('[data-role=run-tag]')).toContainText('Vitality (+30 max HP)');
  await page.waitForFunction(() => window.__game !== undefined);
  expect(await page.evaluate(() => window.__game!.hp())).toBe(130);
  expect(errors, errors.join('\n')).toEqual([]);
});
