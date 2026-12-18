import { expect, type Page } from '@playwright/test';

/** On the open body map: pick a body part, zoom into it, pick a site (the first unless `site` says), press Go. */
export async function goFromMap(page: Page, region = 'lungs', site = 0): Promise<void> {
  await page.locator(`[data-incursion=${region}]`).click();
  await page.locator(`[data-card=${region}] [data-action=zoom]`).click();
  const nodes = page.locator('[data-site]');
  await expect(nodes.nth(site)).toBeVisible();
  await nodes.nth(site).click();
  await page.locator('[data-action=go]').click();
}
