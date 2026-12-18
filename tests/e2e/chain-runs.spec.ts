import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;
/** a chaser's max HP at depth 1 (data/characters/chaser.json) */
const CHASER_HP = 30;

/** A pick card may open when DNA lands (it pauses the sim): take the first card, as often as needed. */
async function settle(page: import('@playwright/test').Page): Promise<void> {
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Digit1');
    await page.waitForTimeout(150);
  }
}

test('a boss kill opens the bloodstream: pick a site for leg 2 (depth 2, same HP and build), or go home', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto('./?autostart&seed=7');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.locator('canvas').click();
  expect(await page.evaluate(() => window.__game!.chain.depth)).toBe(1);

  // a build and a wound that must come along
  await page.evaluate(() => window.__game!.grantPlayer('mitosis'));
  await page.evaluate(() => window.__game!.hurtPlayer(35));
  await page.evaluate(() => window.__game!.dna.add(17)); // the DNA pouch comes along too
  const hp = await page.evaluate(() => window.__game!.hp());
  const firstSeed = await page.evaluate(() => window.__game!.level().def.seed);

  // the boss chamber: kill the boss
  const boss = await page.evaluate(() => {
    const c = window.__game!.level().def.chambers.find((c) => c.kind === 'boss')!;
    return { x: c.cx, z: c.cz };
  });
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [boss.x, boss.z]);
  await expect.poll(() => page.evaluate(() => window.__game!.boss()?.alive), { timeout: SLOW }).toBe(true);
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));
  await expect
    .poll(() => page.evaluate(() => (window.__game!.hurtBoss(1e6), window.__game!.boss()!.alive)), { timeout: SLOW })
    .toBe(false);
  await settle(page);

  // the bloodstream: the body map, with the depth it leads to and a way home
  await expect(page.locator('#map')).toBeVisible({ timeout: SLOW * 2 });
  await expect(page.locator('#map [data-role=map-title]')).toHaveText('Enter the bloodstream');
  await expect(page.locator('#map')).toContainText('Depth 2');
  await expect(page.locator('#map [data-action=back]')).toContainText('Return home');
  await page.screenshot({ path: 'test-results/bloodstream.png' });
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('won'); // the sim waits under it

  // into a body part and a site: the click starts the next leg
  await goFromMap(page, 'lungs');

  // leg 2: a new level, depth 2, the same HP (no healing) and build, the clock keeps counting
  await expect(page.locator('#map')).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.__game!.run.state), { timeout: SLOW }).toBe('playing');
  expect(await page.evaluate(() => window.__game!.chain.depth)).toBe(2);
  expect(await page.evaluate(() => window.__game!.level().def.seed)).not.toBe(firstSeed);
  expect(await page.evaluate(() => window.__game!.hp())).toBeLessThanOrEqual(hp);
  expect(await page.evaluate(() => window.__game!.hp())).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__game!.run.time)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__game!.owned())).toContain('mitosis');
  expect(await page.evaluate(() => window.__game!.dna.balance)).toBeGreaterThanOrEqual(17); // carried across the leg
  await expect(page.locator('.hud-offer')).toBeHidden(); // no free pick on a later leg
  await expect(page.locator('[data-role=run-tag]')).toContainText('Depth 2');
  await page.screenshot({ path: 'test-results/leg-2.png' });

  // a germ of leg 2 is tougher than the same germ at depth 1
  const germ = async () => {
    await page.evaluate(() => window.__game!.spawnGerm('chaser'));
    return page.evaluate(() => window.__game!.germ(window.__game!.actors.length - 1)!);
  };
  const deep = await germ();
  expect(deep.max).toBeGreaterThan(CHASER_HP);
  expect(deep.damageMul).toBeGreaterThan(1);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('from the town: two legs, then death at depth 2 settles the whole chain once (both visits, the first boss, best depth 2)', async ({ page }) => {
  test.setTimeout(process.env.CI ? 150_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource/.test(m.text()) && errors.push(m.text()));
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'lungs');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => void ((window as unknown as { release: () => void }).release = window.__game!.holdPlayerTag('god')));

  const boss = await page.evaluate(() => {
    const c = window.__game!.level().def.chambers.find((c) => c.kind === 'boss')!;
    return { x: c.cx, z: c.cz };
  });
  await page.evaluate(([x, z]) => window.__game!.teleport(x!, z!), [boss.x, boss.z]);
  await expect.poll(() => page.evaluate(() => window.__game!.boss()?.alive), { timeout: SLOW }).toBe(true);
  await expect.poll(() => page.evaluate(() => (window.__game!.hurtBoss(1e6), window.__game!.boss()!.alive)), { timeout: SLOW }).toBe(false);
  await settle(page);
  await expect(page.locator('#map')).toBeVisible({ timeout: SLOW * 2 });
  // nothing is settled while the player is still out there
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(0);

  await goFromMap(page, 'gut');
  await expect.poll(() => page.evaluate(() => window.__game!.chain.depth), { timeout: SLOW }).toBe(2);
  expect(await page.evaluate(() => window.__hub!.run()?.incursion)).toBe('gut');
  await page.evaluate(() => (window as unknown as { release: () => void }).release()); // the god tag off: now the cell can die
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await expect(page.locator('[data-stat=depth]')).toContainText('Depth 2');

  const town = await page.evaluate(() => {
    const t = window.__hub!.town.state;
    return { runs: t.runs, visits: t.visits, wins: t.wins, depth: t.best.depth };
  });
  expect(town.runs).toBe(1);
  expect(town.visits).toMatchObject({ lungs: 1, gut: 1 });
  expect(town.wins.lungs).toBe(1);
  expect(town.wins.gut).toBeUndefined();
  expect(town.depth).toBe(2);
  expect(errors, errors.join('\n')).toEqual([]);
});
