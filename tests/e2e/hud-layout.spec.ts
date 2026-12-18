import { expect, test, type Page } from '@playwright/test';

// HUD layout: the skills are one horizontal row right above the DNA bar, the cell's health is bottom-left, and the last germ
// the cell hit has a bar at the top middle (below the boss bar while a boss is alive).
const SLOW = process.env.CI ? 45_000 : 15_000;
type Box = { x: number; y: number; w: number; h: number };

const box = (page: Page, sel: string): Promise<Box> =>
  page.evaluate((s) => {
    const r = document.querySelector(s)!.getBoundingClientRect();
    return { x: r.x, y: r.y, w: r.width, h: r.height };
  }, sel);
const overlaps = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

async function start(page: Page): Promise<void> {
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.evaluate(() => window.__game!.holdPlayerTag('god'));
  await page.waitForTimeout(300);
}

/** hit the first germ that is not the boss */
async function hitGerm(page: Page): Promise<void> {
  await page.evaluate(() => {
    const g = window.__game!;
    const i = g.actors.findIndex((a) => a.ch.tags.has('germ') && !a.ch.tags.has('boss'));
    g.hurtGerm(i, 5);
  });
}

for (const [name, size] of [['desktop', { width: 1920, height: 1080 }], ['phone', { width: 390, height: 844 }]] as const) {
  test(`hud layout (${name}): skills in one row above the DNA bar, health bottom-left, nothing overlaps`, async ({ page }) => {
    await page.setViewportSize(size);
    await start(page);

    const tiles = await page.evaluate(() => [...document.querySelectorAll('.hud-ab-tile')].filter((t) => (t as HTMLElement).style.display !== 'none').map((t) => { const r = t.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width }; }));
    expect(tiles.length).toBeGreaterThanOrEqual(3);
    for (const t of tiles) expect(Math.abs(t.y - tiles[0]!.y)).toBeLessThan(1); // one row
    for (let i = 1; i < tiles.length; i++) expect(tiles[i]!.x).toBeGreaterThan(tiles[i - 1]!.x + tiles[i - 1]!.w - 1); // left to right

    const ab = await box(page, '.hud-ab');
    const meter = await box(page, '.hud-meter');
    const hp = await box(page, '.hud-hp');
    const ws = await box(page, '.hud-ws');
    expect(ab.y + ab.h).toBeLessThanOrEqual(meter.y + 1); // above the DNA bar
    expect(meter.y - (ab.y + ab.h)).toBeLessThan(40); // directly above it
    expect(Math.abs(ab.x + ab.w / 2 - (meter.x + meter.w / 2))).toBeLessThan(2); // centred on it
    expect(hp.x).toBeLessThan(size.width * 0.1); // bottom-left
    expect(hp.y).toBeGreaterThan(size.height * 0.75);
    for (const [a, b] of [[hp, ab], [hp, meter], [ws, ab], [ws, meter], [ws, hp]] as const) expect(overlaps(a, b)).toBe(false);
  });
}

test('last-hit enemy bar: top middle, names the germ, goes after ~3 s; below the boss bar while a boss is alive', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.setViewportSize({ width: 1280, height: 720 });
  await start(page);
  const target = page.locator('.hud-target');
  await expect(target).toBeHidden();

  await page.evaluate(() => window.__game!.spawnGerm('brute'));
  await hitGerm(page);
  await expect(target).toBeVisible();
  await expect(target).toContainText(/brute/i);
  const t = await box(page, '.hud-target');
  expect(t.y).toBeLessThan(40);
  expect(Math.abs(t.x + t.w / 2 - 640)).toBeLessThan(2);
  await expect(target).toBeHidden({ timeout: SLOW }); // ~3 s after the last hit

  // a boss alive: the bar hangs below the boss bar, and hitting the boss itself adds no second boss bar
  await page.evaluate(() => {
    const x = window.__game!;
    const c = x.level().def.chambers.find((q) => /boss/.test((q as { kind?: string }).kind ?? q.id))!;
    x.teleport(c.cx, c.cz + 7);
  });
  await page.waitForFunction(() => window.__game!.boss() !== null, null, { timeout: SLOW });
  await page.evaluate(() => window.__game!.spawnGerm('chaser'));
  await expect(page.locator('#boss-bar')).toBeVisible({ timeout: SLOW });
  await page.evaluate(() => window.__game!.hurtBoss(5));
  await hitGerm(page);
  await expect(target).toBeVisible();
  const boss = await box(page, '#boss-bar');
  const t2 = await box(page, '.hud-target');
  expect(t2.y).toBeGreaterThanOrEqual(boss.y + boss.h - 1);
  expect(overlaps(boss, t2)).toBe(false);
  await expect(target).not.toContainText(/colossus/i);
  expect(errors).toEqual([]);
});
