import { expect, test } from '@playwright/test';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('boots into the town; a building panel shows name and level 0', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect(page.locator('canvas')).toBeVisible();

  // walk: hold D and the player moves
  const before = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(700);
  await page.keyboard.up('KeyD');
  const after = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeGreaterThan(0.5);

  // stand on the Armory pad: prompt, E opens the panel, E closes it
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('armory'));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('armory');
  await expect(page.locator('[data-role=prompt]')).toContainText('Armory');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=name]')).toHaveText('Armory');
  await expect(panel.locator('[data-role=level]')).toHaveText('Level 0/3');
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // next to the building but off the pad: no prompt
  await page.evaluate(() => window.__hub!.townScene.teleport(-7.4, -2.7));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBeNull();
  await expect(page.locator('[data-role=prompt]')).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the gate starts a run; dying returns to the town and the run count survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(0);

  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await page.locator('[data-action=go]').click(); // Lungs is selected first
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(await page.evaluate(() => window.__hub!.run()?.incursion)).toBe('lungs');

  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  // counted the moment the card shows
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(1);
  expect(await page.evaluate(() => window.__hub!.town.state.visits.lungs)).toBe(1);

  await page.waitForTimeout(1000); // the card ignores input for a moment
  await page.keyboard.press('KeyT'); // Back to town (R would retry)
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });
  await expect(page.getByText('DIED', { exact: true })).toBeHidden();

  await page.reload();
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(1);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the gate opens the body map: three incursions with different cards; Go starts the picked one with its biome; Esc goes back', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await expect(page.locator('[data-incursion]')).toHaveCount(3);

  const cards: Record<string, { threat: string; size: string; boss: string }> = {};
  for (const id of ['lungs', 'gut', 'brain']) {
    await page.locator(`[data-incursion=${id}]`).click();
    const card = page.locator(`[data-card=${id}]`);
    await expect(card).toBeVisible();
    cards[id] = {
      threat: (await card.locator('[data-role=threat]').textContent())!,
      size: (await card.locator('[data-role=size]').textContent())!,
      boss: (await card.locator('[data-role=boss]').textContent())!,
    };
  }
  expect(new Set(Object.values(cards).map((c) => c.threat)).size).toBe(3);
  expect(new Set(Object.values(cards).map((c) => c.size)).size).toBeGreaterThan(1);
  expect(cards.lungs!.boss).toBe('Colony Colossus'); // the first Lungs visit
  // the boss shown is the boss kept: reselecting does not reroll
  await page.locator('[data-incursion=gut]').click();
  await expect(page.locator('[data-card=gut] [data-role=boss]')).toHaveText(cards.gut!.boss);

  // Esc: back to the town
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__hub!.scene() === 'town');
  await expect(page.locator('#map')).toHaveCount(0);

  // Gut: Go starts a run with Gut's settings and tint
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await page.locator('[data-incursion=gut]').click();
  await page.locator('[data-card=gut] [data-action=go]').click();
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  const setup = await page.evaluate(() => window.__hub!.run()!);
  expect(setup.incursion).toBe('gut');
  expect(setup.level!.chambers).toEqual([4, 5]);
  expect(setup.tint).not.toBeNull();
  await expect(page.locator('[data-role=run-tag]')).toContainText('Gut Outbreak');

  expect(errors, errors.join('\n')).toEqual([]);
});
