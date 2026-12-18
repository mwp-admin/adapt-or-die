import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('the town floats: the knight is stopped at the rim in every direction, nothing blocks the ground inside it', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  const pos = () => page.evaluate(() => ({ ...window.__hub!.townScene.position }));

  // from the middle of the open south side, hold S: the knight walks right up to the edge (no box wall in the ground), then stops there
  await page.evaluate(() => window.__hub!.townScene.teleport(6, 6));
  await page.waitForTimeout(300);
  await page.keyboard.down('KeyS');
  await expect.poll(async () => (await pos()).z, { timeout: SLOW }).toBeGreaterThan(13);
  await page.keyboard.press('Space'); // a dash into the rim does not go through either
  await page.waitForTimeout(1500);
  const south = await pos();
  await page.keyboard.up('KeyS');
  expect(south.z).toBeLessThan(14.5); // the island ends at bounds.halfZ

  // and east, past the Tree's side: same
  await page.evaluate(() => window.__hub!.townScene.teleport(8, 0));
  await page.waitForTimeout(300);
  await page.keyboard.down('KeyD');
  await expect.poll(async () => (await pos()).x, { timeout: SLOW }).toBeGreaterThan(17);
  await expect(page.locator('.hud-ab-cool')).toHaveCount(0, { timeout: SLOW }); // the first dash's 3 s cooldown is over
  await page.keyboard.press('Space');
  await page.waitForTimeout(1500);
  const east = await pos();
  await page.keyboard.up('KeyD');
  expect(east.x).toBeLessThan(19);

  expect(errors).toEqual([]);
});
