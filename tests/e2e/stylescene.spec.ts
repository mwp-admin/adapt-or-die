import { expect, test } from '@playwright/test';

// ?stylescene is the B1 art test bench: its own scene, no game systems. It must boot clean and draw something.
test('?stylescene boots with no errors and draws the room', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?stylescene&w=640&h=360');
  await page.waitForFunction(() => (window as unknown as { __stylescene?: { ready: boolean } }).__stylescene?.ready === true, null, { timeout: 60_000 });
  expect(await page.locator('canvas').count()).toBe(1);
  // the canvas is not blank: the room is pink, the void outside is dark violet
  const lit = await page.evaluate(() => {
    const c = document.querySelector('canvas')!;
    const t = document.createElement('canvas');
    t.width = 64;
    t.height = 36;
    const g = t.getContext('2d')!;
    g.drawImage(c, 0, 0, 64, 36);
    const d = g.getImageData(0, 0, 64, 36).data;
    let pinkish = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i]! > 150 && d[i + 1]! < 120) pinkish++;
    return pinkish;
  });
  expect(lit).toBeGreaterThan(300);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the game still boots from the same page without ?stylescene', async ({ page }) => {
  await page.goto('./?autostart&lowfx');
  await page.waitForFunction(() => window.__game !== undefined, null, { timeout: 60_000 });
});
