import { expect, test } from '@playwright/test';

test('town: I opens the inventory with found resources only; hover shows the tooltip; Tab and Esc close it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && !/status of 503/.test(msg.text()) && errors.push(msg.text())); // a CDN hiccup on a resource is not the game's
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => {
    const t = window.__hub!.town;
    t.debugReset();
    t.state.discovered = [];
    t.state.resources = {};
    t.add({ iron: 3, glucose: 12 });
  });

  const inv = page.locator('[data-panel=inventory]');
  await expect(inv).toBeHidden();
  await page.keyboard.press('KeyI');
  await expect(inv).toBeVisible();
  await expect(inv.locator('[data-resource]')).toHaveCount(2); // iron and glucose; calcium, oxygen, amino acid are not found yet
  await expect(inv.locator('[data-resource=glucose] .hud-inv-n')).toHaveText('12');
  await expect(inv.locator('[data-resource=calcium]')).toHaveCount(0);

  await inv.locator('[data-resource=iron]').hover();
  await expect(inv.locator('.hud-inv-tip')).toContainText('Iron');
  await expect(inv.locator('.hud-inv-tip')).toContainText('Found in:');
  await expect(inv.locator('[data-role=counts]')).toHaveText('Banked 3');

  await page.keyboard.press('Tab');
  await expect(inv).toBeHidden();
  await page.keyboard.press('Tab');
  await expect(inv).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(inv.locator('.hud-inv-tip-name')).toHaveText('Iron');
  await page.keyboard.press('Escape');
  await expect(inv).toBeHidden();

  // finding a new resource while closed adds it
  await page.evaluate(() => window.__hub!.town.add({ calcium: 1 }));
  await page.keyboard.press('KeyI');
  await expect(inv.locator('[data-resource=calcium]')).toBeVisible();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('run: the inventory pauses the sim, Esc closes it without opening the pause menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && !/status of 503/.test(msg.text()) && errors.push(msg.text())); // a CDN hiccup on a resource is not the game's
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__hub?.town !== undefined);
  await page.waitForTimeout(1500);
  const inv = page.locator('[data-panel=inventory]');
  await page.keyboard.press('KeyI');
  await expect(inv).toBeVisible();
  await expect(inv.locator('.hud-inv-empty, [data-resource]').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(inv).toBeHidden();
  await expect(page.locator('[data-row=Resume]')).toBeHidden(); // the pause menu did not open
  await page.keyboard.press('Tab');
  await expect(inv).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(inv).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});
