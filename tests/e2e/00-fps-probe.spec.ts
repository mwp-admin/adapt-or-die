import { test } from '@playwright/test';

// Not an assertion: prints the headless frame rate so a slow CI runner (swiftshader) is visible in the log
// when the timing-sensitive e2e tests (waves, audio, death, adapt-play) time out.
test('fps probe (informational)', async ({ page }) => {
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.waitForTimeout(2000);
  const fps = await page.evaluate(
    () =>
      new Promise<number>((done) => {
        let n = 0;
        const t = performance.now();
        const tick = () => {
          n++;
          if (performance.now() - t > 3000) done(n / 3);
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
  );
  console.log(`FPS PROBE: ${fps.toFixed(1)} fps`);
});
