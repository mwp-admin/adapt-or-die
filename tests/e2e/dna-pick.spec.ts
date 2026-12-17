import { expect, test } from '@playwright/test';

test('DNA fills the meter, the pick screen pauses and grants, Tab shows it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./?autostart');
  await page.locator('canvas').click();

  // A drop next to the player is magnetised, picked up and fills the meter.
  const firstPick = await page.evaluate(() => {
    const g = (window as any).__game;
    g.dna.drop({ x: g.player.x + 1, y: 0.5, z: g.player.z }, 2);
    return g.dna.threshold as number;
  });
  await expect.poll(() => page.evaluate(() => (window as any).__game.dna.dna)).toBe(2);

  // Enough DNA for a pick: the overlay opens and the sim is paused.
  await page.evaluate((n) => (window as any).__game.dna.add(n - 2), firstPick);
  await expect(page.getByText('ADAPT', { exact: true })).toBeVisible();
  const x0 = await page.evaluate(() => (window as any).__game.player.x);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyD');
  expect(await page.evaluate(() => (window as any).__game.player.x)).toBe(x0);

  // Pick card 1, then Tab shows it as owned.
  await page.keyboard.press('Digit1');
  await expect(page.getByText('ADAPT', { exact: true })).toBeHidden();
  // The adapt moment: a hit right after the pick does nothing (the cell can't be hurt during it).
  const hp0 = await page.evaluate(() => (window as any).__game.hp());
  await page.evaluate(() => (window as any).__game.hurtPlayer(1));
  expect(await page.evaluate(() => (window as any).__game.hp())).toBe(hp0);
  await page.keyboard.press('Tab');
  await expect(page.getByText('SYSTEMS (Tab)')).toBeVisible();
  await expect(page.getByText('none yet: kill germs, eat DNA')).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});
