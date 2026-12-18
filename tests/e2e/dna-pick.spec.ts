import { expect, test, type Page } from '@playwright/test';
import { goFromMap, standOnPad } from './mapFlow';

const watch = (page: Page) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  return errors;
};
const g = <T>(page: Page, f: (game: any) => T) => page.evaluate((src) => new Function('game', `return (${src})(game)`)((window as any).__game), f.toString());

test('DNA is a currency: orbs fill the pouch and nothing pauses or opens by itself', async ({ page }) => {
  const errors = watch(page);
  await page.goto('./?autostart');
  await page.locator('canvas').click();

  // A drop next to the player is magnetised and picked up into the pouch.
  await g(page, (game) => game.dna.drop({ x: game.player.x + 1, y: 0.5, z: game.player.z }, 2));
  await expect.poll(() => g(page, (game) => game.dna.balance)).toBe(2);

  // A lot of DNA: no level-up, no card screen, the game keeps running.
  await g(page, (game) => game.dna.add(60));
  await page.waitForTimeout(400);
  await expect(page.locator('.hud-offer')).toBeHidden();
  const x0 = await g(page, (game) => game.player.x);
  await page.keyboard.down('KeyD');
  await expect.poll(() => g(page, (game) => game.player.x)).not.toBe(x0); // a slow runner needs more than a fixed hold
  await page.keyboard.up('KeyD');
  await expect(page.locator('.hud-meter')).toContainText('DNA 62');
  expect(errors, errors.join('\n')).toEqual([]);
});

test('the free starter pick: three cards, no price, take exactly one, then play', async ({ page }) => {
  const errors = watch(page);
  await page.goto('./?autostart&starter&seed=7');
  await expect(page.getByText('ADAPT', { exact: true })).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.hud-card')).toHaveCount(3);
  await expect(page.locator('[data-role=price]')).toHaveCount(0); // free
  const x0 = await g(page, (game) => game.player.x);
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(300);
  await page.keyboard.up('KeyD');
  expect(await g(page, (game) => game.player.x)).toBe(x0); // the game waits while it is open

  await page.keyboard.press('Digit1');
  await expect(page.getByText('ADAPT', { exact: true })).toBeHidden();
  expect(await g(page, (game) => game.owned().length)).toBe(1);
  expect(await g(page, (game) => game.dna.balance)).toBe(0); // it cost nothing
  // The adapt moment: a hit right after the pick does nothing (the cell can't be hurt during it).
  const hp0 = await g(page, (game) => game.hp());
  await g(page, (game) => game.hurtPlayer(1));
  expect(await g(page, (game) => game.hp())).toBe(hp0);
  await page.keyboard.press('F2');
  await expect(page.getByText('SYSTEMS (F2)')).toBeVisible();
  await expect(page.getByText('none yet: kill germs, eat DNA')).toBeHidden();
  expect(errors, errors.join('\n')).toEqual([]);
});

test('Gene Shaper: E beside the machine opens the shop; buy, short of DNA, reroll, sold stays, leave', async ({ page }) => {
  const errors = watch(page);
  await page.goto('./?autostart&seed=7');
  await page.locator('canvas').click();
  const level = await g(page, (game) => ({ shop: game.level().def.shop, kinds: game.level().def.chambers.map((c: any) => c.kind) }));
  expect(level.kinds.filter((k: string) => k === 'shop')).toHaveLength(1);

  // Far from the machine E does nothing; beside it the prompt shows and E opens the Gene Shaper.
  await page.keyboard.press('KeyE');
  await expect(page.locator('.hud-offer')).toBeHidden();
  // A slow runner (~2 fps) may still be showing the chamber banner, which covers the prompt, or have moved the cell after the
  // first teleport: stand beside the machine again on every poll until the prompt shows.
  await expect
    .poll(
      async () => {
        await g(page, (game) => game.teleport(game.level().def.shop.x, game.level().def.shop.z + 1.8));
        return page.locator('.hud-prompt').innerText();
      },
      { timeout: 20_000 },
    )
    .toContain('Gene Shaper');
  await page.keyboard.press('KeyE');
  await expect(page.getByText('GENE SHAPER', { exact: true })).toBeVisible();
  await expect(page.locator('.hud-card')).toHaveCount(3);

  // Empty pouch: an upgrade cannot be bought. Each card shows its rarity and its chance.
  const prices = await page.locator('[data-role=price]').allInnerTexts();
  expect(prices.every((t) => /\d+ DNA/.test(t))).toBe(true);
  const price0 = Number(/(\d+) DNA/.exec(prices[0]!)![1]);
  expect(await page.locator('[data-role=rarity]').count()).toBe(3);
  // a fresh save has the Lab in ruins: only Common upgrades are sold
  for (const t of await page.locator('[data-role=rarity]').allInnerTexts()) expect(t).toMatch(/^COMMON/);
  await page.keyboard.press('Digit1');
  expect(await g(page, (game) => game.owned().length)).toBe(0);

  // price0 + 15 DNA: buy card 1, then a reroll (3). The sold card stays, the other two change.
  await page.evaluate((n) => (window as any).__game.dna.add(n), 15 + price0);
  const before = await page.locator('.hud-card').allInnerTexts();
  await page.keyboard.press('Digit1');
  await expect.poll(() => g(page, (game) => game.dna.balance)).toBe(15);
  expect(await g(page, (game) => game.owned().length)).toBe(1);
  await expect(page.locator('.hud-card[data-sold=true]')).toHaveCount(1);
  await page.keyboard.press('KeyR');
  await expect.poll(() => g(page, (game) => game.dna.balance)).toBe(12);
  await expect(page.locator('.hud-card[data-sold=true]')).toHaveCount(1);
  const name0 = before[0]!.split('\n').find((l) => l.length > 3 && !/PROC|MOD|REWRITE|DNA|NEW|LEVEL|CHAIN|COMMON|UNCOMMON|RARE|LEGENDARY|CHANCE|COSTS/.test(l))!;
  await expect.poll(async () => (await page.locator('.hud-card').allInnerTexts())[0]).toContain(name0); // the sold card is the same card
  await expect(page.locator('[data-role=reroll]')).toContainText('6 DNA'); // +3 each time

  // Leave: E again; the pouch stays, nothing opens by itself, the game runs.
  await page.keyboard.press('KeyE');
  await expect(page.getByText('GENE SHAPER', { exact: true })).toBeHidden();
  expect(await g(page, (game) => game.dna.balance)).toBe(12);
  expect(errors, errors.join('\n')).toEqual([]);
});

test('from the town: the free pick opens at the start of a run, and the pouch is empty', async ({ page }) => {
  const errors = watch(page);
  await page.goto('./?town');
  await page.waitForFunction(() => window.__hub?.scene() === 'town');
  await standOnPad(page, 'gate');
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__hub!.scene() === 'map');
  await goFromMap(page);
  await page.waitForFunction(() => window.__hub!.scene() === 'run');
  await expect(page.getByText('ADAPT', { exact: true })).toBeVisible({ timeout: 60_000 });
  await page.keyboard.press('Digit2');
  await expect(page.getByText('ADAPT', { exact: true })).toBeHidden();
  expect(await g(page, (game) => game.owned().length)).toBe(1);
  expect(await g(page, (game) => game.dna.balance)).toBe(0);
  expect(errors, errors.join('\n')).toEqual([]);
});
