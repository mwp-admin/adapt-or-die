import { expect, test } from '@playwright/test';

test('minimap: top right during a run, shows the chambers the fog allows, hidden in town', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  const map = page.locator('#minimap');
  await expect(map).toBeVisible();
  const box = (await map.boundingBox())!;
  const vp = page.viewportSize()!;
  expect(box.x + box.width).toBeGreaterThan(vp.width - 40); // right edge
  expect(box.y).toBeLessThan(40); // top edge

  const shot = () => page.evaluate(() => document.querySelector<HTMLImageElement>('#minimap img')!.src);
  await expect.poll(async () => (await shot()).length).toBeGreaterThan(1000); // the start chamber and its neighbour are drawn
  const atStart = await shot();

  // walking on to the next chamber reveals more of the level
  const next = await page.evaluate(() => {
    const lv = window.__game!.level().def;
    const c = lv.chambers.filter((c) => c.onPath)[1]!;
    return { id: c.id, x: c.cx, z: c.cz };
  });
  await page.evaluate(({ x, z }) => window.__game!.teleport(x, z), next);
  // wait on the game state (the fog's input), not on pixels; then the drawing must have followed it
  await page.waitForFunction((id) => window.__game!.level().runtime.minimapState().current === id, next.id, { timeout: 45_000 });
  await expect.poll(shot, { timeout: 45_000 }).not.toBe(atStart);
  expect(errors).toEqual([]);

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect(page.locator('#minimap')).toBeHidden();
});
