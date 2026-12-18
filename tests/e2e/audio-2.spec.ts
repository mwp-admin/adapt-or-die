import { expect, test } from '@playwright/test';

/** Audio pass 2: germs rise and die with voices, the room bed follows the chamber, loud events duck the music, the mix stays under the ceiling. */
test('germ voices, room beds, ducking and the output ceiling', async ({ page }) => {
  test.setTimeout(process.env.CI ? 120_000 : 60_000);
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const music = () => page.evaluate(() => window.__game!.music());
  const playing = async () => Object.entries((await music()).beds).filter(([, g]) => g > 0).map(([n]) => n).sort();

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.click(200, 200); // unlocks the audio
  const notDecoded = () =>
    page.evaluate(() => {
      const sfx = window.__game!.sfx as any;
      const t = sfx.opts.tuning();
      return ([...new Set(Object.values(t.samples).flatMap((x: any) => x.files))] as string[]).filter((f) => !sfx.buffer(t.sampleBase + f));
    });
  await expect.poll(notDecoded, { timeout: 20_000 }).toEqual([]);

  // the start room has its own bed over its palette's
  await expect.poll(playing, { timeout: 15_000 }).toEqual(['bed_flesh', 'bed_start']);

  // germs rise with a voice and die in their own
  await page.evaluate(() => {
    window.__game!.spawnGerm('chaser');
    window.__game!.spawnGerm('brute');
  });
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.spawn ?? 0)).toBeGreaterThan(0);
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.spawn_big ?? 0)).toBeGreaterThan(0);
  await page.evaluate(() => window.__game!.killGerms());
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.played.die_chaser ?? 0)).toBeGreaterThan(0);

  // the boss chamber: its bed over the last palette's, the start room's gone
  await page.evaluate(() => {
    const g = window.__game!;
    const b = g.level().def.chambers.find((c) => c.kind === 'boss')!;
    g.teleport(b.cx, b.cz);
  });
  await expect.poll(playing, { timeout: 15_000 }).toContain('bed_boss');
  expect(await playing()).not.toContain('bed_start');

  // the roar ducks the music, then lets it back
  await page.evaluate(() => window.__game!.sfx.play('boss_roar'));
  await expect.poll(async () => (await music()).duck, { timeout: 3_000 }).toBeLessThan(0.5);
  await expect.poll(async () => (await music()).duck, { timeout: 8_000 }).toBe(1);

  // a crowd of the loudest sounds at once never reaches the ceiling
  const peak = await page.evaluate(async () => {
    const g = window.__game!;
    const names = ['hit_heavy', 'kill_big', 'slam', 'boss_roar', 'spear_finisher', 'bow_release', 'die_chaser', 'spawn', 'windup_boss', 'hit', 'kill', 'spin', 'harpoon', 'volley', 'land', 'boss_die'];
    let max = 0;
    for (let i = 0; i < 60; i++) {
      for (let k = 0; k < 6; k++) g.sfx.play(names[Math.floor(Math.random() * names.length)]!, { volume: 1 });
      await new Promise((r) => setTimeout(r, 30));
      max = Math.max(max, g.sfx.level());
    }
    return max;
  });
  expect(peak).toBeGreaterThan(0.05); // the meter is alive
  expect(peak).toBeLessThan(0.975);
  expect(errors).toEqual([]);
});
