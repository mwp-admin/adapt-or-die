import { expect, test } from '@playwright/test';

test('~ opens the debug panel; a data edit applies, a bad one shows its error', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (err) => errors.push(err.message));
  await page.goto('./?autostart');

  const panel = page.locator('#debug-panel');
  await expect(panel).toBeHidden();
  await page.locator('canvas').click();
  await page.keyboard.press('Backquote');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Adaptations');

  await panel.getByText('Data (JSON hot reload)').click();
  await panel.locator('select').selectOption({ label: 'data/skills/dash.json' });
  const editor = panel.locator('textarea');
  const dash = JSON.parse(await editor.inputValue());

  await editor.fill(JSON.stringify({ ...dash, cooldown: 2 }));
  await panel.getByRole('button', { name: /^apply/ }).click();
  await expect(panel.locator('.dbg-status')).toHaveClass(/dbg-ok/);
  await expect(panel.locator('select option:checked')).toHaveText('* data/skills/dash.json');

  await editor.fill(JSON.stringify({ ...dash, priority: 'high' }));
  await panel.getByRole('button', { name: /^apply/ }).click();
  await expect(panel.locator('.dbg-status')).toContainText('data/skills/dash.json › priority');

  await page.locator('canvas').click({ position: { x: 20, y: 20 } });
  await page.keyboard.press('Backquote');
  await expect(panel).toBeHidden();

  expect(errors, errors.join('\n')).toEqual([]);
});
