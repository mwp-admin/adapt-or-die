import { expect, test } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const SLOW = process.env.CI ? 45_000 : 15_000;

/** where a world point is on screen, through the town's camera */
const screenOf = (page: import('@playwright/test').Page, x: number, z: number) =>
  page.evaluate(
    ([x, z]) => {
      const cam = window.__hub!.townScene.cameraRig.camera;
      const v = cam.position.clone().set(x, 0.8, z);
      v.project(cam);
      return { x: ((v.x + 1) / 2) * innerWidth, y: ((1 - v.y) / 2) * innerHeight };
    },
    [x, z] as [number, number],
  );

test('the town has a training dummy that takes hits, dash works, and pads still work', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect.poll(() => page.evaluate(() => window.__game!.dummy()?.hp)).toBe(50000);

  // stand by the dummy and swing at it
  await page.evaluate(() => window.__hub!.townScene.teleport(0, 10.3));
  await page.waitForTimeout(500);
  const d0 = (await page.evaluate(() => window.__game!.dummy()))!;
  const at = await screenOf(page, d0.x, d0.z);
  await page.mouse.move(at.x, at.y);
  await expect
    .poll(
      async () => {
        await page.mouse.down();
        await page.mouse.up();
        await page.waitForTimeout(500);
        return page.evaluate(() => window.__game!.dummy()!.hp);
      },
      { timeout: SLOW },
    )
    .toBeLessThan(50000);
  // the dummy is a target like a germ: its name and health bar show at the top
  await expect(page.locator('.hud-target')).toContainText(/training dummy/i);
  // the dummy never dies and is not shoved, and it is not an XP / loot source
  expect(await page.evaluate(() => window.__hub!.town.state.runs)).toBe(0);

  // dash (Space) while walking carries the knight a good way
  const before = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  // Prove it is the dash and not just walking: watch the speed of every fixed sim step (not wall time, CI renders ~2 fps).
  // Walking tops out at moveSpeed 8 m/s, the dash is 19 m/s, so a peak well above walk speed can only be the dash.
  await page.evaluate(() => {
    const ts = window.__hub!.townScene as unknown as { update(dt: number): void };
    const w = window as unknown as { __peakStep: number };
    w.__peakStep = 0;
    const orig = ts.update.bind(ts);
    ts.update = (dt: number) => {
      const a = { ...window.__hub!.townScene.position };
      orig(dt);
      const b = window.__hub!.townScene.position;
      if (dt > 0) w.__peakStep = Math.max(w.__peakStep, Math.hypot(b.x - a.x, b.z - a.z) / dt);
    };
  });
  // Hold S until the sim has actually stepped: a fixed wait is wrong on a slow runner (CI renders ~2 fps, so 0.3 s can hold no frame at all).
  await page.keyboard.down('KeyS');
  await page.keyboard.press('Space');
  await expect
    .poll(
      () =>
        page.evaluate(
          (b) => {
            const p = window.__hub!.townScene.position;
            return Math.hypot(p.x - b.x, p.z - b.z);
          },
          before,
        ),
      { timeout: SLOW },
    )
    .toBeGreaterThan(1.5);
  await page.keyboard.up('KeyS');
  const peak = await page.evaluate(() => (window as unknown as { __peakStep: number }).__peakStep);
  expect(peak, 'the knight never moved faster than walking: no dash').toBeGreaterThan(8 * 1.5);

  // the digits do nothing in town: the weapon is the Armory's pick
  for (const k of ['Digit2', 'Digit3', 'Digit1']) await page.keyboard.press(k);
  expect(await page.evaluate(() => window.__game!.weapon())).toBe('sword');

  // left alone it is back to full
  await expect.poll(() => page.evaluate(() => window.__game!.dummy()?.hp), { timeout: SLOW }).toBe(50000);

  // swinging on a pad does not open it; E does
  await standOnPad(page, 'armory');
  await page.mouse.move(400, 300);
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForTimeout(400);
  const panel = page.locator('[data-panel=armory]');
  await expect(panel).toBeHidden();
  await page.keyboard.press('KeyE');
  await expect(panel).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();

  // the knight stays inside the town
  await page.evaluate(() => window.__hub!.townScene.teleport(0, 13));
  await page.keyboard.down('KeyS');
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(1500);
  await page.keyboard.up('KeyS');
  await page.keyboard.up('KeyD');
  const edge = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  expect(Math.abs(edge.x)).toBeLessThan(19);
  expect(Math.abs(edge.z)).toBeLessThan(14.5);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('after a run the sandbox is back: the knight is alive and the dummy stands again', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  expect(await page.evaluate(() => window.__game!.dummy())).toBeNull(); // not on the map
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  expect(await page.evaluate(() => window.__game!.dummy())).toBeNull();
  await page.evaluate(() => window.__game!.killPlayer());
  await expect(page.getByText('DIED', { exact: true })).toBeVisible({ timeout: SLOW });
  await page.waitForTimeout(1000);
  await page.keyboard.press('KeyT');
  await page.waitForFunction(() => window.__hub!.scene() === 'town', undefined, { timeout: SLOW });

  await expect.poll(() => page.evaluate(() => window.__game!.dummy()?.hp)).toBe(50000);
  expect(await page.evaluate(() => window.__game!.hp())).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__game!.actors.length)).toBe(2); // the knight and the dummy: no germs left over
  const p = await page.evaluate(() => ({ ...window.__hub!.townScene.position }));
  expect(Math.hypot(p.x - 0, p.z - 8)).toBeLessThan(1);

  // and a run after the town still starts a fresh level with the town's solids gone
  await page.evaluate(() => window.__hub!.townScene.teleportToPad('gate'));
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  expect(await page.evaluate(() => window.__game!.run.state)).toBe('playing');
  expect(await page.evaluate(() => window.__game!.actors.length)).toBe(1);
  const start = await page.evaluate(() => ({ ...window.__game!.player }));
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(500);
  await page.keyboard.up('KeyD');
  const moved = await page.evaluate(() => ({ ...window.__game!.player }));
  expect(Math.hypot(moved.x - start.x, moved.z - start.z)).toBeGreaterThan(0.5);

  expect(errors, errors.join('\n')).toEqual([]);
});

test('the town shows the ability bar with live cooldowns; the run HUD stays off', async ({ page }) => {
  await page.goto('./?town&nostarter');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await expect(page.locator('.hud-ab')).toBeVisible();
  await expect(page.locator('.hud-hp')).toBeHidden();
  // back from hidden, the skills are still one horizontal row (display must come back as flex, not block)
  const ys = await page.evaluate(() => [...document.querySelectorAll('.hud-ab-tile')].filter((t) => (t as HTMLElement).style.display !== 'none').map((t) => Math.round(t.getBoundingClientRect().y)));
  expect(ys.length).toBeGreaterThanOrEqual(3);
  expect(new Set(ys).size).toBe(1);
  await expect(page.locator('.hud-ab-cool')).toHaveCount(0, { timeout: SLOW }); // the first dash's 3 s cooldown runs out first

  // a dash starts the dash cooldown, and the bar shows it
  await page.keyboard.down('KeyS');
  await page.keyboard.press('Space');
  await expect(page.locator('.hud-ab-cool')).toHaveCount(1, { timeout: SLOW });
  await page.keyboard.up('KeyS');

  // the body map is not the town: the combat HUD is off there
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await expect.poll(() => page.evaluate(() => window.__hub!.scene())).toBe('map');
  await expect(page.locator('.hud-ab')).toBeHidden();
});
