import { expect, test } from '@playwright/test';
import { goFromMap } from './mapFlow';

/** The recorded music follows the game: town theme, run loop, boss track with a phase-2 layer, then a sting. */
test('music crossfades town -> run -> boss (phase 2 lift) -> win sting', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const music = () => page.evaluate(() => window.__game!.music());
  const running = async () => Object.entries((await music()).tracks).filter(([, g]) => g > 0).map(([n]) => n).sort();

  await page.goto('./?nostarter');
  await expect(page.locator('.hud-logo')).toBeVisible({ timeout: 30_000 });
  await page.mouse.click(200, 200); // title card -> town (this also unlocks the audio)
  await expect(page.locator('.hud-logo')).toBeHidden();
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect.poll(running, { timeout: 15_000 }).toEqual(['town']);
  expect((await music()).scene).toBe('town');

  await page.evaluate(() => window.__hub!.townScene.teleport(0, -12.5));
  await expect.poll(() => page.evaluate(() => window.__hub!.townScene.near)).toBe('gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub?.scene() === 'map');
  expect((await music()).scene).toBe('town'); // the map keeps the town theme
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub?.scene() === 'run');
  await expect.poll(async () => (await music()).scene).toBe('run');
  await expect.poll(running, { timeout: 15_000 }).toEqual(['run']); // the town is faded out, the run starts at its first bar

  // into the boss chamber: its track plays, the run's stops
  await page.evaluate(() => {
    const g = window.__game!;
    g.killGerms();
    const b = g.level().def.chambers.find((c) => c.kind === 'boss')!;
    g.teleport(b.cx, b.cz);
  });
  await expect.poll(async () => (await music()).scene, { timeout: 30_000 }).toBe('boss');
  await expect.poll(running, { timeout: 15_000 }).toEqual(['boss']);
  // phase 2: the boss takes damage past its threshold and the second layer enters
  await page.evaluate(() => window.__game!.hurtBoss(window.__game!.boss()!.max * 0.7));
  await expect.poll(running, { timeout: 15_000 }).toEqual(['boss', 'boss_p2']);
  // the kill: the win sting plays and the loops fade out
  // (the phase change is an invulnerable roar: keep hitting until it is over)
  await expect.poll(() => page.evaluate(() => (window.__game!.hurtBoss(1e6), window.__game!.boss()!.alive)), { timeout: 30_000 }).toBe(false);
  await expect.poll(async () => (await music()).scene).toBe('won');
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.sting_win ?? 0)).toBe(1);
  await expect.poll(async () => Object.values((await music()).tracks).every((g) => g === 0)).toBe(true);
  expect(errors).toEqual([]);
});
