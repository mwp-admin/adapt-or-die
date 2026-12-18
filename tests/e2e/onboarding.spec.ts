import { expect, test } from '@playwright/test';
import { goFromMap } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 20_000;
const seen = (page: import('@playwright/test').Page) => page.evaluate(() => JSON.parse(localStorage.getItem('adapt-or-die/tips') ?? '[]') as string[]);

test('first run: the move prompt shows once, WASD completes it, and it is remembered across a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  const tip = page.locator('[data-role=tip]');
  await expect(tip).toContainText('Move', { timeout: SLOW });
  await expect(tip.locator('.hud-key')).toHaveText(['W', 'A', 'S', 'D']);
  expect(await seen(page)).toEqual([]); // shown, not yet done
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyD');
  await expect.poll(() => seen(page)).toContain('move');
  await expect(tip).not.toHaveClass(/\bin\b/, { timeout: SLOW });

  await page.reload();
  await page.waitForFunction(() => window.__game !== undefined);
  await page.waitForTimeout(4000);
  await expect(tip).not.toContainText('Move');
  expect(errors).toEqual([]);
});

test('Settings: "Show tips again" forgets the prompts', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('adapt-or-die/tips', JSON.stringify(['move', 'attack'])));
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.keyboard.press('KeyO');
  await page.locator('[data-row="Show tips again"]').click();
  await expect(page.locator('[data-row="Show tips again"]')).toHaveText('Tips will show again');
  expect(await seen(page)).toEqual([]);
});

test('glyphs follow the last input: a gamepad press turns the title card to pad buttons', async ({ page }) => {
  await page.addInitScript(() => {
    const pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], connected: true, id: 'fake', index: 0, mapping: 'standard' };
    (window as unknown as { __pad: typeof pad }).__pad = pad;
    navigator.getGamepads = () => [pad as unknown as Gamepad];
  });
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined);
  const start = page.locator('[data-row=title-start]');
  await expect(start.locator('.hud-key')).toHaveText('ENTER');
  await page.evaluate(() => ((window as unknown as { __pad: { axes: number[] } }).__pad.axes = [0.9, 0, 0, 0]));
  await expect(start.locator('.hud-pad')).toHaveText('A');
  await expect(page.locator('.hud-controls .hud-pad').first()).toHaveText('L-STICK');
  // back to the keyboard
  await page.evaluate(() => ((window as unknown as { __pad: { axes: number[] } }).__pad.axes = [0, 0, 0, 0]));
  await page.mouse.move(300, 300);
  await expect(start.locator('.hud-key')).toHaveText('ENTER');
});

test('run recap from the town: numbers, weapon, and both buttons; T goes back to the town', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  for (const id of ['time', 'chambers', 'kills', 'dna', 'adaptations', 'weapon']) await expect(page.locator(`[data-stat=${id}]`)).toBeVisible();
  await expect(page.locator('[data-stat=weapon]')).toContainText(/Weapon\s*\S+/);
  await expect(page.locator('[data-row=recap-town]')).toBeVisible();
  await expect(page.locator('[data-row=recap-retry]')).toBeVisible();
  await page.waitForTimeout(1000);
  await page.locator('[data-row=recap-town]').click();
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });
  expect(errors).toEqual([]);
});

test('run recap without a town (?autostart): only Retry, and a click on it starts a fresh run', async ({ page }) => {
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await expect(page.locator('[data-row=recap-town]')).toHaveCount(0);
  // the weapon slots and the ability bar do not show through behind the card
  await expect(page.locator('.hud-ws')).toBeHidden();
  await expect(page.locator('.hud-ab')).toBeHidden();
  await expect(page.locator('.hud-hp')).toBeHidden();
  await page.waitForTimeout(1000);
  await page.locator('[data-row=recap-retry]').click();
  await expect(page.getByText('DIED', { exact: true })).toBeHidden();
  await expect(page.locator('.hud-ws')).toBeVisible();
  await expect(page.locator('.hud-ab')).toBeVisible();
  await expect(page.locator('.hud-hp')).toBeVisible();
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
});
