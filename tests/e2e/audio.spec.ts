import { expect, test } from '@playwright/test';
import { goFromMap } from './mapFlow';

test('sound starts on the title click; a chamber fight start and a swing play; M mutes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));

  await page.goto('./?nostarter');
  await expect(page.getByText('M: sound ON').first()).toBeVisible();
  expect(await page.evaluate(() => window.__game!.sfx.unlocked)).toBe(false);

  // M toggles on the title card without starting the run.
  await page.keyboard.press('KeyM');
  await expect(page.getByText('M: sound OFF (muted)').first()).toBeVisible();
  await expect(page.locator('.hud-logo')).toBeVisible();
  await page.keyboard.press('KeyM');
  await expect(page.getByText('M: sound ON').first()).toBeVisible();

  await page.mouse.click(200, 200);
  await expect(page.locator('.hud-logo')).toBeHidden();
  expect(await page.evaluate(() => window.__game!.sfx.unlocked)).toBe(true);
  // the click lands in the town: walk to the gate, pick Lungs on the map and start the run
  await page.waitForFunction(() => window.__hub!.scene() === 'town');
  await page.evaluate(() => window.__hub!.townScene.teleport(0, -12.5));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  // the start chamber is calm: the chamber-start sound plays when the player walks into the first fight
  await page.evaluate(() => {
    const g = window.__game!;
    const c = g.level().def.chambers.find((x) => x.id === 'c1')!;
    g.teleport(c.cx, c.cz);
  });
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.wave_start ?? 0), { timeout: process.env.CI ? 45_000 : 15_000 }).toBeGreaterThan(0);

  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.sword_swing ?? 0)).toBeGreaterThan(0);

  // Muted: nothing new plays, and the pause card shows it.
  await page.keyboard.press('KeyM');
  const before = await page.evaluate(() => JSON.stringify(window.__game!.sfx.played));
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(600);
  expect(await page.evaluate(() => JSON.stringify(window.__game!.sfx.played))).toBe(before);
  await page.keyboard.press('Escape');
  await expect(page.getByText('M: sound OFF (muted)').last()).toBeVisible(); // the pause card
  expect(errors).toEqual([]);
});
