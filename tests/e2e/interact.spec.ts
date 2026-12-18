import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('the town pads and the gate portal animate without errors: stepping on a pad and off it again', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?town&fx');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  for (const id of ['armory', 'gate', 'tree']) {
    await page.evaluate((pad) => window.__hub!.townScene.teleportToPad(pad), id);
    await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near), { timeout: SLOW }).toBe(id);
    await page.waitForTimeout(600);
  }
  await page.evaluate(() => window.__hub!.townScene.teleport(0, 12));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near), { timeout: SLOW }).toBeNull();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('a run has clean console through a locked fight opening: the doors slam, then peel when the chamber is cleared', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('./?autostart&seed=7&fx');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));
  const room = await page.evaluate(() => {
    const l = window.__game!.level().def;
    const c = l.chambers.find((q) => q.kind === 'combat')!;
    return { id: c.id, x: c.cx, z: c.cz };
  });
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [room.x, room.z]);
  await expect.poll(() => page.evaluate(() => window.__game!.level().runtime.isLocked(window.__game!.level().def.chambers.find((q) => q.kind === 'combat')!.id)), { timeout: SLOW }).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__game!.fight.pending.length), { timeout: SLOW }).toBe(0); // the rings have become germs
  await page.waitForTimeout(500); // the slam
  const before = await page.evaluate(() => window.__game!.particles.count);
  await page.evaluate(() => window.__game!.killGerms());
  await expect.poll(() => page.evaluate(() => window.__game!.level().runtime.isLocked(window.__game!.level().def.chambers.find((q) => q.kind === 'combat')!.id)), { timeout: SLOW }).toBe(false);
  await expect.poll(() => page.evaluate(() => window.__game!.particles.count), { timeout: SLOW }).toBeGreaterThan(before); // the doorway's burst
  await page.waitForTimeout(1500); // the peel and the floor strip
  expect(errors, errors.join('\n')).toEqual([]);
});
