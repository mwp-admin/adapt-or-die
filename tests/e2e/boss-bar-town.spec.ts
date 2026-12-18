import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;

/** town -> gate -> lungs site -> the boss chamber, boss up with its bar on screen */
async function toBoss(page: import('@playwright/test').Page): Promise<void> {
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'lungs');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await page.waitForFunction(() => window.__game !== undefined);
  const boss = await page.evaluate(() => {
    const c = window.__game!.level().def.chambers.find((c) => c.kind === 'boss')!;
    return { x: c.cx, z: c.cz };
  });
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [boss.x, boss.z]);
  await expect.poll(() => page.evaluate(() => window.__game!.boss()?.alive), { timeout: SLOW }).toBe(true);
  await expect(page.locator('#boss-bar')).toBeVisible({ timeout: SLOW });
}

test('dying to the boss, then Back to town: no boss bar in town', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toBoss(page);
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await page.waitForTimeout(1500); // the card ignores input for a moment
  await page.keyboard.press('KeyT'); // Back to town (R would retry)
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });
  await expect(page.locator('#boss-bar')).toBeHidden();
  expect(await page.evaluate(() => document.body.classList.contains('boss-on'))).toBe(false);
  expect(await page.evaluate(() => window.__game!.boss())).toBeNull();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('quitting to town from the pause menu mid boss fight: no boss bar in town', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await toBoss(page);
  await page.keyboard.press('Escape');
  await page.getByText('Back to town').first().click({ timeout: SLOW });
  await page.getByText('Leave the run? Press again').first().click({ timeout: SLOW }); // the button asks once more
  await page.waitForFunction(() => window.__hub!.scene() === 'town');
  await expect(page.locator('#boss-bar')).toBeHidden();
  expect(await page.evaluate(() => document.body.classList.contains('boss-on'))).toBe(false);
  expect(errors, errors.join('\n')).toEqual([]);
});
