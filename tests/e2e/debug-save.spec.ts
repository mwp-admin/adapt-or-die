import { expect, test } from '@playwright/test';

const SAVE_KEY = 'adapt-or-die/save';

test('debug Save: reset, set resources and a building level, reload: the values stick; ?reset wipes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('dialog', (d) => void d.accept());

  await page.goto('./?debug');
  const panel = page.locator('#debug-panel');
  await expect(panel).toBeVisible();
  const save = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)!) as { resources: Record<string, number>; buildings: Record<string, number> }, SAVE_KEY);

  await panel.getByRole('button', { name: 'All 999' }).click();
  await expect.poll(async () => (await save()).resources.iron).toBe(999);

  // reset: confirm accepted, fresh town
  await panel.getByRole('button', { name: 'Reset save' }).click();
  await expect.poll(async () => Object.values((await save()).buildings).every((l) => l === 0)).toBe(true);
  expect(Object.values((await save()).resources).reduce((a, b) => a + b, 0)).toBe(0);

  // the number field, +10 / -1, and a building level
  const iron = panel.locator('input[data-resource=iron]');
  await iron.fill('50');
  await iron.dispatchEvent('change');
  await panel.locator('[data-resource=glucose]').locator('xpath=..').getByRole('button', { name: '+10', exact: true }).click();
  await panel.locator('[data-resource=glucose]').locator('xpath=..').getByRole('button', { name: '-1', exact: true }).click();
  await panel.locator('button[data-building=armory][data-level="2"]').click();
  await expect.poll(async () => (await save()).buildings.armory).toBe(2);
  const before = await save();
  expect(before.resources.iron).toBe(50);
  expect(before.resources.glucose).toBe(9);

  // reload without ?reset: everything sticks, and the panel shows it
  await page.reload();
  await expect(page.locator('#debug-panel input[data-resource=iron]')).toHaveValue('50');
  expect(await save()).toEqual(before);

  // ?reset wipes on boot and drops itself from the URL, so a further reload keeps the fresh save
  await page.goto('./?debug&reset');
  await expect(page.locator('#debug-panel input[data-resource=iron]')).toHaveValue('0');
  expect(page.url()).not.toContain('reset');
  const wiped = await save();
  expect(wiped.buildings.armory).toBe(0);

  expect(errors, errors.join('\n')).toEqual([]);
});
