import { expect, test } from '@playwright/test';

// The body map used to take only the mouse and Enter / Esc: a pad player could not leave it.
test('body map: the pad walks the parts and the sites, A zooms then goes, B backs out', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript(() => {
    const w = window as any;
    w.__pad = { buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), axes: [0, 0, 0, 0], connected: true, id: 'fake', index: 0, mapping: 'standard' };
    navigator.getGamepads = () => [w.__pad];
  });
  // The menus poll the pad once per frame, so a press only counts if it is down on a frame. Hold it across two
  // real frames (a frame that stalls on a shader compile can be longer than any fixed hold), then let go.
  const tap = async (i: number) => {
    await page.evaluate(async (i) => {
      const w = window as any;
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      w.__pad.buttons[i].pressed = true;
      await frame();
      await frame();
      w.__pad.buttons[i].pressed = false;
      await frame();
    }, i);
  };
  await page.goto('./?town');
  await page.waitForFunction(() => (window as any).__hub?.scene() === 'town');
  await page.evaluate(() => (window as any).__hub.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as any).__hub.scene() === 'map');
  await expect(page.locator('[data-action=back]')).toHaveText('Back to town (Esc)');
  const first = await page.evaluate(() => (window as any).__hub.mapScene.view.selectedId);
  await tap(15); // D-pad right: the next body part
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.selectedId)).not.toBe(first);
  await expect(page.getByText('D-pad: pick')).toBeVisible();
  await tap(0); // A: zoom into it
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).not.toBeNull();
  const site = await page.evaluate(() => (window as any).__hub.mapScene.view.selectedSite);
  expect(site).not.toBeNull();
  await expect(page.getByText('D-pad: site')).toBeVisible();
  // a pad was the last input: the Back button shows B, not Esc
  await expect(page.locator('[data-action=back] .hud-pad')).toHaveText('B');
  await expect(page.locator('[data-action=back]')).not.toContainText('Esc');
  await tap(15); // D-pad right: the next site
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.selectedSite)).not.toBe(site);
  await tap(1); // B: out of the zoom, still on the map
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).toBeNull();
  expect(await page.evaluate(() => (window as any).__hub.scene())).toBe('map');
  await tap(1); // B: back to the town
  await page.waitForFunction(() => (window as any).__hub.scene() === 'town');
  await page.evaluate(() => (window as any).__hub.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => (window as any).__hub.scene() === 'map');
  await page.evaluate(() => (window as any).__hub.mapScene.view.select([...(window as any).__hub.town.meta.incursions.keys()][0]));
  await tap(0); // A: zoom
  await expect.poll(() => page.evaluate(() => (window as any).__hub.mapScene.view.zoomedId)).not.toBeNull();
  await tap(0); // A: Go
  await page.waitForFunction(() => (window as any).__hub.scene() === 'run', null, { timeout: 30_000 });
  // coming from the town, the HP bar keeps its row layout (heart beside the bar, not above it)
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('.hud-hp')!).display)).toBe('flex');
  expect(errors).toEqual([]);
});
