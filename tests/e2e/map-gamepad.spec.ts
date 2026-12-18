import { expect, test } from '@playwright/test';

// The body map used to take only the mouse and Enter / Esc: a pad player could not leave it.
test('body map: the pad walks the parts and the sites, A goes in then starts the run, B backs out', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const w = window as any;
    w.__pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], connected: true, id: 'fake', index: 0, mapping: 'standard' };
    navigator.getGamepads = () => [w.__pad];
  });
  // A real tap: down, then up again before the next frame is guaranteed to have polled. The pad sampler (timer + frame)
  // must still deliver it exactly once; no frame is waited on while the button is down.
  const tap = async (i: number) => {
    await page.evaluate(async (i) => {
      const w = window as any;
      w.__pad.buttons[i].pressed = true;
      await new Promise((r) => setTimeout(r, 40));
      w.__pad.buttons[i].pressed = false;
      await new Promise((r) => requestAnimationFrame(r));
    }, i);
  };
  await page.goto('./?town');
  await page.waitForFunction(() => (window as any).__hub?.scene() === 'town');
  await page.evaluate(() => (window as any).__hub.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as any).__hub.scene() === 'map');
  await expect(page.locator('[data-action=back]')).toHaveText('Back to town (Esc)');
  const active = () => page.evaluate(() => (window as any).__hub.mapScene.view.activePart);
  expect(await active()).toBeNull(); // a mouse hovers; a pad has nothing lit until it is used
  await tap(13); // D-pad down: the first press lights the first part (Lungs), the press itself moves on to the one below (Gut)
  await expect.poll(active).toBe('gut');
  await expect(page.locator('[data-popup=gut]')).toBeVisible(); // the focus shows the same popup as hover
  await tap(12); // D-pad up: a part above Gut (a slow frame may repeat the press and reach the one above that)
  await expect.poll(active).not.toBe('gut');
  const part = (await active())!;
  await expect(page.getByText('D-pad: choose · A: go in')).toBeVisible();
  await tap(0); // A: go into its picture
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).toBe(part);
  const site = await page.evaluate(() => (window as any).__hub.mapScene.view.activeSite);
  expect(site).not.toBeNull(); // the first site is lit, with its popup
  await expect(page.locator('[data-popup-site]')).toBeVisible();
  await expect(page.getByText('D-pad: choose a site')).toBeVisible();
  // a pad was the last input: the Back button shows B, not Esc
  await expect(page.locator('[data-action=back] .hud-pad')).toHaveText('B');
  await expect(page.locator('[data-action=back]')).not.toContainText('Esc');
  // The D-pad moves the focus toward a direction and the sites are laid out at random: "right" from the rightmost site goes nowhere.
  // Try each direction until the lit site changes; one of them must.
  const lit = () => page.evaluate(() => (window as any).__hub.mapScene.view.activeSite);
  let moved = false;
  for (const dir of [15, 14, 13, 12]) {
    await tap(dir); // right, left, down, up
    moved = await expect.poll(lit, { timeout: 3_000 }).not.toBe(site).then(() => true, () => false);
    if (moved) break;
  }
  expect(moved).toBe(true);
  await tap(1); // B: out of the zoom, still on the map
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).toBeNull();
  expect(await page.evaluate(() => (window as any).__hub.scene())).toBe('map');
  await page.waitForTimeout(600); // the zoom-out ignores the pad for its first 450 ms
  await tap(1); // B: back to the town
  await page.waitForFunction(() => (window as any).__hub.scene() === 'town');
  await page.evaluate(() => (window as any).__hub.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as any).__hub.scene() === 'map');
  await tap(13); // lights Lungs, then Gut
  await expect.poll(active).toBe('gut');
  await tap(0); // A: go into Gut
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).toBe('gut');
  await page.waitForTimeout(600); // the first moments of the transition ignore A
  await tap(0); // A: start the lit site's run
  await page.waitForFunction(() => (window as any).__hub.scene() === 'run', null, { timeout: 30_000 });
  // coming from the town, the HP bar keeps its row layout (heart beside the bar, not above it)
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.hud-hp')!).display)).toBe('flex');
  expect(errors).toEqual([]);
});
