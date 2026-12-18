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
  const at = await hoverPart(page, region);
  await page.mouse.click(at.x, at.y);
  await expect(page.locator('[data-site]').first()).toBeVisible();
  // the sites take clicks once the transition has settled
  await expect(page.locator('[data-site]').first()).toHaveCSS('pointer-events', 'auto');
}

/** On the open body map: enter a body part, click a site (the first unless `site` says). The click starts the run: no Go button. */
export async function goFromMap(page: Page, region = 'lungs', site = 0): Promise<void> {
  await enterRegion(page, region);
  await page.locator('[data-site]').nth(site).click();
}
