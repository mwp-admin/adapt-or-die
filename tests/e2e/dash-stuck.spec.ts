import { expect, test } from '@playwright/test';

// Playtest: "lost control, only dashing works, keeps sliding in the dash direction".
// Spam dash + attack while germs hit us, then let go of everything: the cell must stop, and WASD must steer again.
test('dash spam + attacks, then idle: no sliding, control comes back', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/status of 503/.test(m.text())) errors.push(m.text()); }); // a Pages hiccup on a resource is not the game's
  await page.goto('./?autostart');
  await page.locator('canvas').click();
  await page.waitForFunction(() => window.__game !== undefined);

  const dirs = ['KeyD', 'KeyW', 'KeyA', 'KeyS'];
  for (let i = 0; i < 40; i++) {
    if (i > 0 && i % 10 === 0) await page.waitForTimeout(3100); // the dash cools down for 3 s: four bursts of spam, each starting with a ready dash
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

  // The spam leaves the cell wherever the dashes drifted, sometimes against the +x wall. D is (+x, -z) on screen, so
  // there it only slides along the wall and x barely changes (0.1 m): a false "no control". Steer from the open middle
  // (teleport touches position and velocity only, not the action or override state) and measure distance, not x.
  await page.evaluate(() => window.__game!.teleport(0, 0));
  const start = await pos();

  // hold D until it has moved (a slow CI frame rate or a germ in the way can eat the first half second)
  await page.keyboard.down('KeyD');
  const deadline = Date.now() + 3000;
  let c = await pos();
  while (Math.hypot(c.x - start.x, c.z - start.z) <= 0.5 && Date.now() < deadline) {
    await page.waitForTimeout(250);
    c = await pos();
  }
  await page.keyboard.up('KeyD');
  expect(Math.hypot(c.x - start.x, c.z - start.z), 'WASD does not steer after the spam').toBeGreaterThan(0.5);
  expect(errors, errors.join('\n')).toEqual([]);
});
