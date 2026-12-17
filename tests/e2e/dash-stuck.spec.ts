import { expect, test } from '@playwright/test';

// Kreso playtest: "lost control, only dashing works, keeps sliding in the dash direction".
// Spam dash + attack while germs hit us, then let go of everything: the cell must stop, and WASD must steer again.
test('dash spam + attacks, then idle: no sliding, control comes back', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./?autostart');
  await page.locator('canvas').click();
  await page.waitForFunction(() => window.__game !== undefined);

  const dirs = ['KeyD', 'KeyW', 'KeyA', 'KeyS'];
  for (let i = 0; i < 40; i++) {
    const k = dirs[i % 4]!;
    await page.keyboard.down(k);
    await page.keyboard.press('Space');
    await page.keyboard.press('ShiftLeft');
    await page.mouse.down();
    await page.waitForTimeout(60);
    await page.mouse.up();
    await page.keyboard.up(k);
  }
  await page.waitForTimeout(1500); // staggers, dash and swings all done

  const pos = () => page.evaluate(() => ({ ...window.__game!.player }));
  const a = await pos();
  await page.waitForTimeout(600);
  const b = await pos();
  // germs may shove a little; a slide is metres per second
  expect(Math.hypot(b.x - a.x, b.z - a.z), 'cell keeps sliding with no input').toBeLessThan(1);

  // hold D until it has moved (a slow CI frame rate or a germ in the way can eat the first half second)
  await page.keyboard.down('KeyD');
  const deadline = Date.now() + 3000;
  let c = await pos();
  while (c.x - b.x <= 0.5 && Date.now() < deadline) {
    await page.waitForTimeout(250);
    c = await pos();
  }
  await page.keyboard.up('KeyD');
  expect(c.x - b.x, 'WASD does not steer after the spam').toBeGreaterThan(0.5);
  expect(errors, errors.join('\n')).toEqual([]);
});
