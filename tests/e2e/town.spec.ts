import { expect, test } from '@playwright/test';
import { enterRegion, goFromMap, hoverPart, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;

test('boots into the town; a building panel shows name and level 0', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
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
  await standOnPad(page, 'armory');
  await expect(page.locator('[data-role=prompt]')).toContainText('Armory');
  await page.keyboard.press('KeyE');
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=name]')).toHaveText('Armory');
  await expect(panel.locator('[data-role=level]')).toHaveText('Ruined');
  expect((await panel.innerText()).match(/Ruined/gi)).toHaveLength(1); // the level tag says it; the text under it does not repeat it
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // just outside the Armory's zone (the footprint + 1.5 m): no prompt
  await page.evaluate(() => window.__hub!.townScene.teleport(-7.4, -2.7));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBeNull();
  await expect(page.locator('[data-role=prompt]')).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});

for (const [w, h] of [[1280, 720], [1920, 1080]]) {
  test(`the E prompt and the control tip stay off the skills row at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w!, height: h! });
    await page.goto('./?town&nostarter');
    await page.waitForFunction(() => window.__hub?.scene() === 'town');
    await page.keyboard.press('Enter'); // off the title card: the HUD row and the first tip show
    await page.evaluate(() => window.__hub!.townScene.teleportToPad('armory'));
    await expect(page.locator('[data-role=prompt]')).toBeVisible();
    await expect(page.locator('[data-role=tip]')).toBeVisible();
    await page.waitForTimeout(800); // the tip slides in over ~0.4 s: measure it at rest
    const boxes = await page.evaluate(() => {
      const r = (e: Element | null) => (e ? e.getBoundingClientRect() : null);
      const tiles = [...document.querySelectorAll('.hud-ab-tile, .hud-ab-pip')].map(r).filter((b) => b && b.height > 0); // pips that are hidden have no box
      return { tiles, prompt: r(document.querySelector('[data-role=prompt]')), tip: r(document.querySelector('[data-role=tip]')) };
    });
    expect(boxes.tiles.length).toBeGreaterThan(2);
    const top = Math.min(...boxes.tiles.map((t) => t!.top));
    const px = 1; // layout rounds at sub-pixel level on some runners (908.28 vs 908)
    expect(boxes.prompt!.bottom).toBeLessThanOrEqual(top + px);
    expect(boxes.tip!.bottom).toBeLessThanOrEqual(boxes.prompt!.top + px); // the tip stacks above the prompt
  });
}

test('the gate starts a run; dying returns to the town and the run count survives a reload', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(0);

  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page); // Lungs, its first site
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

test('the gate opens the body map: three body parts with different cards; Esc backs out; Go starts the picked site with its biome', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await expect(page.locator('[data-incursion]')).toHaveCount(3);

  // hover a body part: it lights up and a small popup tells about it (name, ore, boss); nothing needs a click first
  const cards: Record<string, { threat: string }> = {};
  for (const id of ['lungs', 'gut', 'brain']) {
    await hoverPart(page, id);
    const pop = page.locator(`[data-popup=${id}]`);
    await expect(pop).toBeVisible();
    await expect(pop.locator('[data-role=blurb]')).not.toHaveText('');
    expect(await pop.locator('[data-resource]').count()).toBeGreaterThanOrEqual(2);
    await expect(pop.locator('[data-role=boss]')).not.toHaveText('');
    cards[id] = { threat: (await pop.locator('[data-role=threat]').textContent())! };
  }
  expect(new Set(Object.values(cards).map((c) => c.threat)).size).toBe(3);
  await expect(page.locator('[data-action=zoom],[data-action=go]')).toHaveCount(0); // no click-then-button

  // click Lungs: straight into its picture. A biome panel tells about it, 4-6 sites sit on it, the first fights the Colony Colossus (the first Lungs visit)
  await enterRegion(page, 'lungs');
  const panel = page.locator('[data-panel=lungs]');
  await expect(panel).toBeVisible();
  await expect(panel.locator('[data-role=info]').first()).not.toHaveText('');
  expect(await panel.locator('[data-resource]').count()).toBeGreaterThanOrEqual(2);
  expect(await page.locator('[data-site]').count()).toBeGreaterThanOrEqual(4);
  expect(await page.locator('[data-site]').count()).toBeLessThanOrEqual(6);
  await page.locator('[data-site]').first().hover();
  await expect(page.locator('[data-popup-site] [data-role=boss]')).toHaveText('Colony Colossus');
  // Esc goes back to the body, a second Esc leaves the map
  await page.keyboard.press('Escape');
  await expect(page.locator('[data-site]')).toHaveCount(0);
  await expect(page.locator('[data-panel=lungs]')).toHaveCount(0);
  await expect(page.locator('[data-incursion=gut]')).toBeVisible();
  // right-click and the small arrow also go back to the body
  await enterRegion(page, 'lungs');
  await page.locator('[data-panel=lungs] [data-role=name]').click({ button: 'right' });
  await expect(page.locator('[data-site]')).toHaveCount(0);
  await enterRegion(page, 'lungs');
  await page.locator('[data-action=back-body]').click();
  await expect(page.locator('[data-site]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.__hub!.scene() === 'town');
  await expect(page.locator('#map')).toHaveCount(0);

  // Gut: Go starts a run with Gut's settings and tint
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page, 'gut');
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  const setup = await page.evaluate(() => window.__hub!.run()!);
  expect(setup.incursion).toBe('gut');
  expect(setup.site).toMatch(/^gut_/);
  expect(setup.resources.length).toBeGreaterThanOrEqual(2);
  expect(setup.level!.chambers[0]).toBeGreaterThanOrEqual(3); // Gut's 4-5, a site makes it a chamber smaller or bigger at most
  expect(setup.tint).not.toBeNull();
  await expect(page.locator('[data-role=run-tag]')).toContainText('Gut Outbreak');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('run sites: a card lists every resource from the start; the site is kept on reload and rerolled on return from a run; Go carries it into the run', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  const openMap = async () => {
    await standOnPad(page, 'gate');
    await page.keyboard.press('KeyE');
    await page.waitForFunction(() => window.__hub!.scene() === 'map');
  };
  const sitesOf = (id: string) => page.evaluate((id) => window.__hub!.town.sitesFor(id).map((s) => `${s.name}|${s.boss}|${s.resources.join(',')}`), id);

  await openMap();
  await enterRegion(page, 'gut');
  const nodes = page.locator('[data-site]');
  const before = await sitesOf('gut');
  expect(await nodes.count()).toBe(before.length);
  await nodes.nth(1).hover(); // the popup shows on hover; a click would start the run
  const card = page.locator('[data-popup-site]');
  const rows = card.locator('[data-resource]');
  expect(await rows.count()).toBe(before[1]!.split('|')[2]!.split(',').length); // all of the site's resources, no "?"
  expect(await rows.count()).toBeGreaterThanOrEqual(2);
  await expect(card).not.toContainText('?');
  await expect(card.locator('[data-role=boss]')).not.toHaveText('');

  // a reload keeps the same sites
  await page.reload();
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  expect(await sitesOf('gut')).toEqual(before);

  // the click carries the site into the run
  await openMap();
  await enterRegion(page, 'gut');
  await nodes.nth(1).click(); // clicking the site starts the run
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  const setup = await page.evaluate(() => window.__hub!.run()!);
  expect(setup.site).toBe(await page.evaluate(() => window.__hub!.town.sitesFor('gut')[1]!.id));
  expect(setup.resources.join(',')).toBe(before[1]!.split('|')[2]);
  expect(setup.boss).toBe(before[1]!.split('|')[1]);

  // back in town after the run: new sites
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await page.waitForTimeout(1000);
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });
  expect(await sitesOf('gut')).not.toEqual(before);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('phone: the region card and its map fit the screen without a scroll', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await page.evaluate(() => window.__hub!.town.debugReset());
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  // a wider, taller font than the dev machine's (CI is Linux): the map must give way, not the screen scroll
  await page.addStyleTag({ content: '#map *{letter-spacing:.12em !important;line-height:1.7 !important}' });
  await enterRegion(page, 'lungs');
  await expect(page.locator('[data-panel=lungs]')).toBeVisible();
  await page.waitForTimeout(700); // the map and the card finish sliding
  const fit = await page.evaluate(() => {
    const root = document.querySelector('#map')!;
    const card = document.querySelector('[data-panel=lungs]')!.getBoundingClientRect();
    return { scroll: root.scrollHeight, client: root.clientHeight, cardBottom: card.bottom, vh: innerHeight };
  });
  expect(fit.scroll).toBeLessThanOrEqual(fit.client);
  expect(fit.cardBottom).toBeLessThanOrEqual(fit.vh);
});
