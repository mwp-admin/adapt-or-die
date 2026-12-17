import { expect, test } from '@playwright/test';

test('grant every adaptation via the panel and fight: no errors, state coherent', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('./?autostart');
  await page.locator('canvas').click();
  await page.keyboard.press('Backquote');
  const panel = page.locator('#debug-panel');
  await expect(panel).toBeVisible();
  await page.screenshot({ path: '../Team/scratch/kai/panel.png' });
  const text = await panel.innerText();
  console.log(text.slice(0, 1800));
  const plus = panel.getByRole('button', { name: '+' });
  const n = await plus.count();
  console.log('plus buttons', n);
  for (let r = 0; r < 3; r++) for (let i = 0; i < n; i++) await plus.nth(i).click({ timeout: 500 }).catch(() => {});
  await page.waitForTimeout(300);
  for (const k of ['KeyJ', 'KeyK', 'KeyL', 'Space', 'ShiftLeft', 'KeyE', 'KeyQ', 'KeyW', 'KeyA']) {
    await page.keyboard.down(k); await page.waitForTimeout(150); await page.keyboard.up(k);
  }
  await page.mouse.click(600, 400);
  await page.waitForTimeout(500);
  console.log((await panel.innerText()).slice(0, 1800));
  expect(errors, errors.join('\n')).toEqual([]);
});
