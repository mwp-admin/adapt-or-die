import { expect, test } from '@playwright/test';

test('title card pauses the sim until the first click; ?autostart skips it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./');
  await expect(page.getByText('ADAPT OR DIE')).toBeVisible();
  await expect(page.getByText('You are a white blood cell. Eat germs. Adapt.')).toBeVisible();
  await page.waitForTimeout(1500);
  expect(await page.evaluate(() => window.__game!.run.time)).toBe(0);

  await page.mouse.click(200, 200);
  await expect(page.getByText('ADAPT OR DIE')).toBeHidden();
  await expect.poll(() => page.evaluate(() => window.__game!.run.time)).toBeGreaterThan(0);

  await page.goto('./?autostart');
  await expect(page.getByText('ADAPT OR DIE')).toBeHidden();
  expect(errors).toEqual([]);
});

test('any key starts the run', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined); // models load before the game starts, so input listeners come later than `load`
  await page.keyboard.press('KeyW');
  await expect(page.getByText('ADAPT OR DIE')).toBeHidden();
});
