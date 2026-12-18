import { expect, test } from '@playwright/test';

const cursor = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.querySelector('canvas')!).cursor);

test('the cursor is hidden while playing and comes back with the pause menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.move(300, 200);
  await expect.poll(() => cursor(page)).toBe('none');
  // the big crosshair stands in for the hidden cursor, centred on the pointer
  const reticle = page.locator('#aim-reticle');
  await expect(reticle).toBeVisible();
  const box = (await reticle.boundingBox())!;
  expect(box.width).toBeGreaterThanOrEqual(48);
  expect(Math.abs(box.x + box.width / 2 - 300)).toBeLessThan(1.5);
  expect(Math.abs(box.y + box.height / 2 - 200)).toBeLessThan(1.5);

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect.poll(() => cursor(page)).not.toBe('none');
  await expect(reticle).toBeHidden();

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  await expect.poll(() => cursor(page)).toBe('none');
  await expect(reticle).toBeVisible();
  expect(errors).toEqual([]);
});

test('the title card shows the cursor, not the crosshair', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.move(300, 200);
  await expect.poll(() => cursor(page)).not.toBe('none');
  await expect(page.locator('#aim-reticle')).toBeHidden();
});

test('holding the bow shows the aim line, which grows with the charge and goes on release', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  // the bow, as the Armory would hand it over
  await page.evaluate(() => {
    window.__hub!.town.debugSetBuilding('armory', 2);
    window.__game!.equipWeapon('bow');
  });
  const vp = page.viewportSize()!; // CI renders small: a fixed point can fall off the page, and the click then never reaches the canvas
  await page.mouse.move(vp.width * 0.7, vp.height * 0.4);
  await page.mouse.down(); // the first click after load is swallowed (it may be the one that focused the page); this one is a tap
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__aim!.ring.visible)).toBe(true);
  expect(await page.evaluate(() => window.__aim!.preview.visible)).toBe(false);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__aim!.preview.visible), { timeout: 20_000 }).toBe(true);
  const len = () => page.evaluate(() => window.__aim!.preview.children.find((c) => c.visible)!.scale.x);
  const early = await len();
  await expect.poll(len, { timeout: 20_000 }).toBeGreaterThan(early);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__aim!.preview.visible), { timeout: 20_000 }).toBe(false);
  expect(errors).toEqual([]);
});
