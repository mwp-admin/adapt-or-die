import { expect, test } from '@playwright/test';

// ?lineup: every model of the game on one grey sheet, the knight in the middle. It is a debug scene of its own (no game boots).
async function open(page: import('@playwright/test').Page, query: string) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(`./?lineup&${query}`);
  await page.waitForFunction(() => window.__lineup?.ready === true, null, { timeout: 45_000 });
  return errors;
}

test('?lineup shows every model the game uses, loads them all and has the knight among them', async ({ page }) => {
  const errors = await open(page, 'lowfx');
  const lineup = await page.evaluate(() => window.__lineup!);
  expect(lineup.errors).toEqual([]);
  const ids = lineup.items.map((i) => i.id);
  for (const id of ['player', 'colony_colossus', 'chaser', 'weapon_sword', 'armory', 'tree', 'vein_clump', 'tumour_landmark']) expect(ids).toContain(id);
  expect(lineup.items.filter((i) => i.type === 'knight')).toHaveLength(1);
  expect(lineup.items.every((i) => i.tris > 0 && i.h > 0)).toBe(true);
  expect(await page.locator('canvas').count()).toBe(1);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('?lineup&type=germ lists the germs with the knight for scale', async ({ page }) => {
  const errors = await open(page, 'lowfx&type=germ');
  const items = await page.evaluate(() => window.__lineup!.items);
  expect(items.filter((i) => i.type === 'germ').length).toBeGreaterThanOrEqual(6);
  expect(items.filter((i) => i.type !== 'germ').map((i) => i.id)).toEqual(['player (scale)']);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the game page still boots with no ?lineup', async ({ page }) => {
  await page.goto('./?autostart&lowfx');
  await page.waitForFunction(() => window.__game !== undefined);
  expect(await page.evaluate(() => window.__lineup)).toBeUndefined();
});
