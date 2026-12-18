import { expect, test } from '@playwright/test';

// The real browser context: when it is suspended behind the game's back, the game resumes it by itself and sounds play again.
test('a suspended audio context comes back by itself, and the debug read-out shows it', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart&debug');
  await page.waitForFunction(() => window.__game?.sfx);
  await page.mouse.click(300, 300); // a gesture unlocks the audio
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.unlocked)).toBe(true);
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.diag().state)).toBe('running');

  // the context is suspended behind the game's back (what a device change or power saving does)
  // (the game resumes it faster than a poll can catch "suspended", so assert on the resume count instead)
  const resumesBefore = await page.evaluate(() => window.__game!.sfx.diag().resumes);
  await page.evaluate(() => (window.__game!.sfx as unknown as { backend: { ctx: AudioContext } }).backend.ctx.suspend());
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.diag().state), { timeout: 10_000 }).toBe('running');
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.diag().resumes)).toBeGreaterThan(resumesBefore);

  // and a sound plays again
  const before = await page.evaluate(() => window.__game!.sfx.played.ui_click ?? 0);
  await page.evaluate(() => window.__game!.sfx.play('ui_click'));
  expect(await page.evaluate(() => window.__game!.sfx.played.ui_click ?? 0)).toBe(before + 1);

  // a device-change event while the clock moves (macOS and Bluetooth fire them at will) replaces nothing
  await page.evaluate(() => navigator.mediaDevices.dispatchEvent(new Event('devicechange')));
  await page.waitForTimeout(2500);
  const quiet = await page.evaluate(() => ({ ...window.__game!.sfx.diag(), gen: window.__game!.sfx.generation }));
  expect(quiet.deviceEvents).toBe(1);
  expect(quiet.rebuilds).toBe(0);
  expect(quiet.gen).toBe(0);

  // a stalled context is replaced by a new one: it runs, and the music and sounds go on
  await page.evaluate(() => window.__game!.sfx.rebuild());
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.diag().state)).toBe('running');
  expect(await page.evaluate(() => window.__game!.sfx.generation)).toBe(1);
  await expect.poll(() => page.evaluate(() => window.__game!.sfx.time)).toBeGreaterThan(0.2);
  expect(await page.evaluate(() => window.__game!.sfx.play('ui_click'))).toBe(true);
  await expect.poll(() => page.evaluate(() => Object.keys(window.__game!.music().tracks).length), { timeout: 15_000 }).toBeGreaterThan(0);

  // the debug panel carries the audio rows
  await expect(page.locator('#debug-panel')).toContainText('audio');
  await expect(page.locator('#debug-panel')).toContainText('last sfx');
  await expect(page.locator('#debug-panel')).toContainText('voices');
  await expect(page.locator('#debug-panel')).toContainText('limiter');
  await expect(page.locator('#debug-panel')).toContainText('quiet log');
  // the rebuild above is in the quiet log, with its reason
  await expect(page.locator('#debug-panel')).toContainText('new audio context: asked for');
  expect(errors).toEqual([]);
});
