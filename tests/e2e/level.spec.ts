import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

/** A pick card may open when DNA lands (it pauses the sim): take the first card, as often as needed. */
async function settle(page: import('@playwright/test').Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(150);
  }
}

test('a run is a level: calm start, locked fights that open when cleared, killing the boss wins, the next run is another level', async ({ page }) => {
  test.setTimeout(process.env.CI ? 180_000 : 60_000); // a whole run, boss included, on a software renderer (1.5 min+ on CI and growing with the polish)
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.locator('canvas').click();

  // the germs are not what this test is about: the cell cannot be hurt while it walks the run
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));

  // no waves: the start chamber stays empty
  const count = () => page.evaluate(() => window.__game!.actors.length);
  await page.waitForTimeout(1500);
  expect(await count()).toBe(1); // just the player
  const level = await page.evaluate(() => {
    const l = window.__game!.level();
    return { seed: l.def.seed, chambers: l.def.chambers.map((c) => ({ id: c.id, kind: c.kind, cx: c.cx, cz: c.cz })) };
  });
  expect(level.seed).toBe(7);
  const fights = level.chambers.filter((c) => c.kind === 'combat' || c.kind === 'branch');
  expect(fights.length).toBeGreaterThanOrEqual(4);

  for (const [i, c] of fights.entries()) {
    await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [c.cx, c.cz]);
    // walking in locks the doors and rings the germs onto the floor
    await expect.poll(() => page.evaluate((id) => window.__game!.level().runtime.isLocked(id), c.id), { timeout: SLOW }).toBe(true);
    // the rings run out and become germs (the dead of the last fight may still be on the list, so count the rings)
    await expect.poll(() => page.evaluate(() => window.__game!.fight.pending.length), { timeout: SLOW }).toBe(0);
    expect(await count()).toBeGreaterThan(1);
    await page.evaluate(() => window.__game!.killGerms());
    await settle(page);
    // the last germ is gone: the doors open and the run counts it
    await expect.poll(() => page.evaluate((id) => window.__game!.level().runtime.isLocked(id), c.id), { timeout: SLOW }).toBe(false);
    await expect.poll(() => page.evaluate(() => window.__game!.run.chambers), { timeout: SLOW }).toBe(i + 1);
  }

  // the boss chamber: getting in shuts it and wakes the boss; killing it ends the run as a win
  const boss = level.chambers.find((c) => c.kind === 'boss')!;
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [boss.cx, boss.cz]);
  await expect.poll(() => page.evaluate(() => window.__game!.level().runtime.sealed), { timeout: SLOW }).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__game!.boss()?.alive), { timeout: SLOW }).toBe(true);
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  await expect(page.locator('#boss-bar')).toBeVisible();
  await expect(page.locator('#boss-bar')).toContainText('Colony Colossus');
  await page.screenshot({ path: 'test-results/boss-phase1.png' });
  // below half HP: phase 2 shows on the bar
  await page.evaluate(() => window.__game!.hurtBoss(window.__game!.boss()!.max * 0.55));
  await expect(page.locator('#boss-bar')).toContainText('Phase 2');
  await page.screenshot({ path: 'test-results/boss-phase2.png' });
  // the phase change is an invulnerable roar: keep hitting until it is over
  await expect
    .poll(
      () =>
        page.evaluate(() => {
          window.__game!.hurtBoss(1e6);
          return window.__game!.boss()!.alive;
        }),
      { timeout: SLOW },
    )
    .toBe(false);
  await expect(page.locator('#boss-bar')).toBeHidden();
  await settle(page); // a pick card from the DNA on the floor pauses the win until it is taken
  // the boss is down: the bloodstream opens (chain-runs.spec.ts walks on from it); going home is the win card
  await expect(page.locator('#map')).toBeVisible({ timeout: SLOW * 2 });
  await page.locator('#map [data-action=back]').click();
  await expect(page.getByText('VICTORY', { exact: true })).toBeVisible({ timeout: SLOW });
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('won');
  await expect(page.locator('[data-stat=chambers]')).toContainText(`Chambers cleared ${fights.length}/${fights.length}`);
  await expect(page.locator('[data-stat=kills]')).toContainText('Germs killed');
  await expect(page.locator('[data-stat=time]')).toContainText(/Time \d+:\d\d/);
  await expect(page.locator('[data-stat=weapon]')).toContainText('Weapon');
  await page.screenshot({ path: 'test-results/win-card.png' });

  // back to the start in a new level
  await page.waitForTimeout(1000);
  await page.keyboard.press('Space');
  await expect(page.getByText('VICTORY', { exact: true })).toBeHidden();
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(await page.evaluate(() => window.__game!.run.chambers)).toBe(0);
  expect(await page.evaluate(() => window.__game!.level().def.seed)).not.toBe(7);
  expect(await count()).toBe(1);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('acid and spikes hurt; a cyst in a dead end bursts into DNA after three swings', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);

  const hp = () => page.evaluate(() => window.__game!.hp());
  const acid = await page.evaluate(() => window.__game!.level().def.hazards.find((h) => h.id === 'start_pool')!);
  const spikes = await page.evaluate(() => window.__game!.level().def.hazards.find((h) => h.id === 'start_spikes')!);
  expect(await hp()).toBe(100);
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [acid.x, acid.z]);
  await expect.poll(hp, { timeout: SLOW }).toBeLessThan(100);
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [spikes.x, spikes.z]);
  const before = await hp();
  await expect.poll(hp, { timeout: SLOW }).toBeLessThan(before);

  // a cyst: the cell stands next to it, the cursor on it, and swings
  const branch = await page.evaluate(() => {
    const l = window.__game!.level().def;
    const chest = l.chests[0]!;
    const room = l.chambers.find((c) => c.id === chest.chamber)!;
    return { chest, cx: room.cx, cz: room.cz };
  });
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [branch.cx, branch.cz]);
  await expect.poll(() => page.evaluate(() => window.__game!.fight.chamber), { timeout: SLOW }).not.toBeNull();
  await expect.poll(() => page.evaluate(() => window.__game!.fight.pending.length), { timeout: SLOW }).toBe(0); // the rings have become germs
  await page.evaluate(() => window.__game!.killGerms());
  await settle(page);
  await expect.poll(() => page.evaluate(() => window.__game!.fight.chamber), { timeout: SLOW }).toBeNull();
  await page.evaluate(() => (window.__game!.dna.drops.length = 0));
  const dna0 = await page.evaluate(() => window.__game!.dna.collected);
  await page.evaluate((c) => window.__game!.teleport(c.x - 2.2, c.z), branch.chest);
  await page.waitForTimeout(500);
  const aim = await page.evaluate((c) => {
    const g = window.__game!;
    const v = g.iso.camera.position.clone().set(c.x, 0.5, c.z).project(g.iso.camera);
    return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
  }, branch.chest);
  await page.mouse.move(aim.x, aim.y);
  for (let i = 0; i < 12; i++) {
    await page.mouse.click(aim.x, aim.y);
    await page.waitForTimeout(500);
    if ((await page.evaluate(() => window.__game!.dna.drops.length)) > 0 || (await page.evaluate(() => window.__game!.dna.collected)) > dna0) break;
  }
  await expect.poll(() => page.evaluate(() => window.__game!.dna.collected), { timeout: SLOW }).toBeGreaterThanOrEqual(dna0 + branch.chest.loot.dna);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('dying in a level shows the death summary with the chambers line, then a fresh run', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await expect(page.locator('[data-stat=chambers]')).toContainText('Chambers cleared 0/');
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('dead');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('dying to the boss shows the death summary', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  const boss = await page.evaluate(() => window.__game!.level().def.chambers.find((c) => c.kind === 'boss')!);
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [boss.cx, boss.cz]);
  await expect.poll(() => page.evaluate(() => window.__game!.boss()?.alive), { timeout: SLOW }).toBe(true);
  await expect(page.locator('#boss-bar')).toBeVisible();
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('dead');
  expect(errors, errors.join('\n')).toEqual([]);
});
