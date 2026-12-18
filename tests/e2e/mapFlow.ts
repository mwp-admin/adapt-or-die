import { expect, type Page } from '@playwright/test';

/** Where a body part's hover shape (or a site) sits on the screen, in page pixels. */
async function pointOf(page: Page, selector: string, ax: string, ay: string): Promise<{ x: number; y: number }> {
  const stage = (await page.locator('#map img[alt="Body map"]').boundingBox())!;
  const f = await page.locator(selector).evaluate((el, [ax, ay]) => ({ x: Number(el.getAttribute(`data-${ax}`)), y: Number(el.getAttribute(`data-${ay}`)) }), [ax, ay] as const);
  return { x: stage.x + f.x * stage.width, y: stage.y + f.y * stage.height };
}

/** On the open body map: hover a body part (its popup shows). Returns the point so a test can click there. */
export async function hoverPart(page: Page, region: string): Promise<{ x: number; y: number }> {
  const at = await pointOf(page, `[data-incursion=${region}]`, 'hx', 'hy');
  await page.mouse.move(at.x, at.y);
  return at;
}

/** On the open body map: click a body part to go into its picture, and wait for its sites. */
export async function enterRegion(page: Page, region = 'lungs'): Promise<void> {
  // the map ignores clicks while a zoom runs (450 ms of wall time, but CI frames are slow): click again until the sites show
  await expect(async () => {
    if ((await page.locator('[data-site]').count()) === 0) {
      const at = await hoverPart(page, region);
      await page.mouse.click(at.x, at.y);
    }
    await expect(page.locator('[data-site]').first()).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });
  // the sites take clicks once the transition has settled
  await expect(page.locator('[data-site]').first()).toHaveCSS('pointer-events', 'auto');
}

/** On the open body map: enter a body part, click a site (the first unless `site` says). The click starts the run: no Go button. */
export async function goFromMap(page: Page, region = 'lungs', site = 0): Promise<void> {
  await enterRegion(page, region);
  await page.locator('[data-site]').nth(site).click();
}

/**
 * Stand on a town pad and wait until the town says it is the nearest spot. The teleport is repeated while it polls: a dash or
 * a step still running when the knight is moved carries it off the pad (CI renders ~2 fps, so that tail lasts seconds).
 */
export async function standOnPad(page: Page, id: string): Promise<void> {
  await expect
    .poll(
      async () => {
        await page.evaluate((pad) => window.__hub!.townScene.teleportToPad(pad), id);
        return page.evaluate(() => window.__hub!.townScene.near);
      },
      { timeout: 15_000 },
    )
    .toBe(id);
}
