import { expect, test } from '@playwright/test';

const cursor = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.querySelector('canvas')!).cursor);

test('the cursor is hidden while playing and comes back with the pause menu', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (msg) => msg.type() === 'error' && errors.push(msg.text()));
  page.on('pageerror', (err) => errors.push(err.message));

  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.mouse.move(300, 200);
  await expect.poll(() => cursor(page)).toBe('none');

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect.poll(() => cursor(page)).not.toBe('none');

  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  await expect.poll(() => cursor(page)).toBe('none');
  expect(errors).toEqual([]);
});

test('the title card shows the cursor', async ({ page }) => {
  await page.goto('./');
  await page.waitForFunction(() => window.__game !== undefined);
  await expect.poll(() => cursor(page)).not.toBe('none');
});

test('holding the bow shows the aim line, which grows with the charge and goes on release', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  await page.keyboard.press('Digit3'); // the bow
  const vp = page.viewportSize()!; // CI renders small: a fixed point can fall off the page, and the click then never reaches the canvas
  await page.mouse.move(vp.width * 0.7, vp.height * 0.4);
  await page.mouse.down(); // the first click after load is swallowed (it may be the one that focused the page); this one is a tap
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__aim!.ring.visible)).toBe(true);
  expect(await page.evaluate(() => window.__aim!.preview.visible)).toBe(false);
  await page.mouse.down();
  await expect.poll(() => page.evaluate(() => window.__aim!.preview.visible), { timeout: 20_000 }).toBe(true);
  const len = () => page.evaluate(() => window.__aim!.preview.children.find((c) => c.visible)!.scale.x);
  const early = await len();
  await expect.poll(len, { timeout: 20_000 }).toBeGreaterThan(early);
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.__aim!.preview.visible), { timeout: 20_000 }).toBe(false);
  expect(errors).toEqual([]);
});

test('the pointer is locked while playing and given back with the pause open; a move swings the aim at once', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  // Headless Chromium refuses a real pointer lock, so the browser's lock is stood in for: the game must ask, read the motion, and give it back.
  await page.addInitScript(() => {
    const w = window as unknown as { __lock: { requests: number; exits: number } };
    w.__lock = { requests: 0, exits: 0 };
    let locked: Element | null = null;
    Object.defineProperty(Document.prototype, 'pointerLockElement', { get: () => locked, configurable: true });
    HTMLElement.prototype.requestPointerLock = async function () {
      w.__lock.requests++;
      locked = this;
      document.dispatchEvent(new Event('pointerlockchange'));
    };
    Document.prototype.exitPointerLock = function () {
      w.__lock.exits++;
      locked = null;
      document.dispatchEvent(new Event('pointerlockchange'));
    };
  });
  await page.goto('./?autostart');
  await page.waitForFunction(() => window.__game !== undefined);
  const lock = () => page.evaluate(() => (window as unknown as { __lock: { requests: number; exits: number } }).__lock);
  await page.mouse.move(640, 360);
  await page.mouse.down(); // swallowed as an attack (it may be the click that focused the page), but it is the click that takes the lock
  await page.mouse.up();
  await expect.poll(async () => (await lock()).requests).toBe(1);
  expect(await page.evaluate(() => document.pointerLockElement?.tagName)).toBe('CANVAS');

  // the mouse moves, the aim follows the move: down first, then one small push up swings it up (no cursor to cross first)
  const move = (dy: number) => page.evaluate((m) => document.querySelector('canvas')!.dispatchEvent(new MouseEvent('mousemove', { movementX: 0, movementY: m })), dy);
  const dot = () =>
    page.evaluate(() => {
      const away = { x: -window.__game!.iso.towardCamera.x, z: -window.__game!.iso.towardCamera.z };
      const a = window.__aim!.ring.pointing;
      return Math.cos(a) * away.x + Math.sin(a) * away.z;
    });
  await move(300);
  await expect.poll(dot).toBeLessThan(-0.99);
  await move(-15);
  await expect.poll(dot).toBeGreaterThan(0.99);

  const before = (await lock()).exits;
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeVisible();
  await expect.poll(async () => (await lock()).exits).toBeGreaterThan(before);
  expect(await page.evaluate(() => document.pointerLockElement)).toBeNull();

  // closing the menu and clicking again takes the lock back
  await page.keyboard.press('Escape');
  await expect(page.locator('.hud-menu-title', { hasText: 'PAUSED' })).toBeHidden();
  await expect.poll(() => cursor(page)).toBe('none'); // the rule has seen the menu close
  await page.mouse.down();
  await page.mouse.up();
  await expect.poll(async () => (await lock()).requests).toBe(2);
  expect(errors).toEqual([]);
});
