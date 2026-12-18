import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('ore: swinging at a node breaks it, its pickups are collected into the pouch, and a death recap keeps half (rounded up)', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && !/GL Driver/.test(m.text()) && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));
  const nodes = await page.evaluate(() => window.__game!.ore().nodes);
  expect(nodes.length, 'seed 7 holds ore').toBeGreaterThan(0);
  const node = nodes[0]!;

  // stand west of the node and aim at it with the mouse
  await page.evaluate(([x, z]) => window.__game!.teleport(x! - 1.5, z!), [node.x, node.z]);
  // the camera is still following the teleport, so the aim is re-read from the node's screen spot before every swing
  const aim = () =>
    page.evaluate(([x, z]) => {
      const g = window.__game!;
      const v = g.iso.camera.position.clone().set(x!, 0.6, z!).project(g.iso.camera);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    }, [node.x, node.z]);
  const until = Date.now() + 2 * SLOW;
  while (Date.now() < until && (await page.evaluate(() => window.__game!.ore().intact(0)))) {
    const at = await aim();
    await page.mouse.move(at.x, at.y);
    await page.mouse.down();
    await page.mouse.up();
    await page.waitForTimeout(450);
  }
  expect(await page.evaluate(() => window.__game!.ore().intact(0))).toBe(false);

  // the pickups are thrown out and drawn; the ones in magnet range come at once, the player walks over the rest (here: onto the node's spot)
  await expect.poll(() => page.evaluate(() => { const o = window.__game!.ore(); return o.shown - o.onFloor; }), { timeout: SLOW }).toBe(0); // what is drawn is what lies there
  await expect.poll(() => page.evaluate(() => Object.values(window.__game!.ore().carried).reduce((a, b) => a + b, 0)), { timeout: SLOW }).toBeGreaterThan(0);
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [node.x, node.z]);
  await expect.poll(() => page.evaluate(() => window.__game!.ore().onFloor), { timeout: SLOW }).toBe(0);
  const carried = await page.evaluate(() => window.__game!.ore().carried);
  expect(Object.keys(carried)).toEqual([node.resource]);
  const n = carried[node.resource]!;
  await expect(page.locator(`[data-role=ore-pouch] [data-resource=${node.resource}]`)).toBeVisible();

  // the inventory shows the pouch next to the banked count
  await page.keyboard.press('KeyI');
  await expect(page.locator(`[data-panel=inventory] [data-resource=${node.resource}] .hud-inv-run`)).toHaveText(`+${n}`);
  await page.keyboard.press('KeyI');

  // a death banks ceil(n / 2) and shows the rest as lost
  await page.evaluate(() => {
    (window as unknown as { release: () => void }).release();
    window.__game!.killPlayer();
  });
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  const row = page.locator(`[data-role=recap-ore] [data-resource=${node.resource}]`);
  await expect(row).toBeVisible();
  const kept = Math.ceil(n / 2);
  await expect(row).toContainText(`+${kept}`);
  if (n - kept > 0) await expect(row).toContainText(`(${n - kept} lost)`);
  else await expect(row).not.toContainText('lost');
  expect(errors, errors.join('\n')).toEqual([]);
});
