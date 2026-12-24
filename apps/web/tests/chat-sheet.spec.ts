import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

// Owner direction (24 December): chats open in a large sheet that fits itself above the keyboard, with a menu at the
// top left and new chat and history at the top right.
const sheet = (page: Page) => page.getByRole('dialog', {name: 'Chat with Aries'});
const message = (page: Page) => sheet(page).getByRole('textbox', {name: 'Message'});
async function ask(page: Page, text: string) {
  await page.getByLabel('Ask AI or create an invoice').fill(text);
  await page.getByRole('button', {name: 'Send'}).click();
  await expect(sheet(page)).toBeVisible();
}
async function reply(page: Page, text: string) {
  await message(page).fill(text);
  await sheet(page).getByRole('button', {name: 'Send'}).click();
}
const settled = (page: Page) => sheet(page).evaluate(el => Promise.all(el.getAnimations({subtree: true})
  .filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => undefined))));

test.beforeEach(({page}) => page.addInitScript(() => {
  const fake = new EventTarget() as EventTarget & {height: number; offsetTop: number; width: number; scale: number};
  Object.assign(fake, {height: innerHeight, offsetTop: 0, width: innerWidth, scale: 1});
  Object.defineProperty(window, 'visualViewport', {configurable: true, get: () => fake});
  (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard = px => { fake.height = innerHeight - px; fake.dispatchEvent(new Event('resize')); };
}));

test('a conversation stays in the sheet and in history', async ({page}) => {
  await page.goto('/');
  await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(sheet(page).locator('.proposal')).toContainText('₱4,500.00');
  await message(page).fill('Show overdue invoices');
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('Show overdue invoices\n'); // Enter only adds a line
  await sheet(page).getByRole('button', {name: 'Send'}).click();
  await expect(sheet(page).getByRole('button', {name: 'Show invoices'})).toBeVisible();

  await sheet(page).getByRole('button', {name: 'New chat'}).click();
  await expect(sheet(page).locator('.proposal')).toHaveCount(0);
  await reply(page, 'hello there');
  await sheet(page).getByRole('button', {name: 'Chat history'}).click();
  await expect(sheet(page).getByRole('listitem')).toHaveCount(2);

  await page.reload();
  await page.getByLabel('Ask AI or create an invoice').fill('Another one');
  await page.getByRole('button', {name: 'Send'}).click();
  await sheet(page).getByRole('button', {name: 'Chat history'}).click();
  await sheet(page).getByRole('button', {name: /^Create a consulting invoice/}).click();
  await expect(sheet(page).locator('.proposal')).toContainText('₱4,500.00');

  await sheet(page).getByRole('button', {name: 'Chat history'}).click();
  await sheet(page).getByRole('button', {name: 'Delete all chats'}).click();
  await sheet(page).getByRole('button', {name: 'Delete all', exact: true}).click();
  await expect(sheet(page).getByText('No chats yet')).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('vayad.chats.')))).toEqual([]);
});

test('the menu opens at the top left, works by keyboard and closes before the sheet does', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'hello there');
  await settled(page);
  const box = async (name: string) => (await sheet(page).getByRole('button', {name}).boundingBox())!;
  const [menu, fresh, history] = [await box('Menu'), await box('New chat'), await box('Chat history')];
  expect(menu.x).toBeLessThan(40);
  expect(fresh.x).toBeGreaterThan(250);
  expect(history.x).toBeGreaterThan(fresh.x);
  await sheet(page).getByRole('button', {name: 'Menu'}).click();
  const items = sheet(page).getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet(page).getByRole('menu')).toHaveCount(0);
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('button', {name: 'Menu'}).click();
  await sheet(page).getByRole('menuitem', {name: 'Delete this chat'}).click();
  await expect(sheet(page).getByText('hello there')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(sheet(page)).toBeHidden();
});

test('the sheet is large and shrinks to fit above the keyboard', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'hello there');
  await settled(page);
  const full = (await sheet(page).boundingBox())!;
  expect(full.width).toBe(390);
  expect(full.height).toBeGreaterThan(780);
  expect(Math.round(full.y + full.height)).toBe(844);

  await message(page).click();
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(336));
  await expect.poll(async () => { const b = (await sheet(page).boundingBox())!; return Math.round(b.y + b.height); }).toBe(844 - 336);
  const send = (await message(page).boundingBox())!;
  expect(send.y + send.height).toBeLessThanOrEqual(844 - 336);
  expect((await sheet(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await expect(sheet(page).getByText(/can’t answer that offline/)).toBeInViewport();
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(0));
  await expect.poll(async () => Math.round((await sheet(page).boundingBox())!.height)).toBe(Math.round(full.height));
});

test('dragging the handle down closes the sheet, a short drag does not', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'hello there');
  await settled(page);
  const drag = async (by: number) => {
    const handle = (await sheet(page).getByRole('button', {name: 'Close chat'}).boundingBox())!;
    const x = handle.x + handle.width / 2, y = handle.y + handle.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(x, y + by * i / 8); await page.waitForTimeout(20); }
    await page.mouse.up();
  };
  await drag(16);
  await settled(page);
  await expect(sheet(page)).toBeVisible();
  await drag(220);
  await expect(sheet(page)).toBeHidden();
});

for (const [width, height] of [[320, 568], [390, 844], [844, 390], [834, 1112], [1440, 900]] as const) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`the sheet fits and is accessible at ${width}x${height} ${colorScheme}`, async ({page}, info) => {
      await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
      await page.setViewportSize({width, height});
      await page.goto('/');
      await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
      await expect(sheet(page).locator('.proposal')).toContainText('₱4,500.00');
      await settled(page);
      const box = (await sheet(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height + .5);
      expect(await noHorizontalOverflow(page)).toBe(true);
      for (const button of await sheet(page).getByRole('button').all()) expect((await button.boundingBox())?.height).toBeGreaterThanOrEqual(43.5);
      expect((await new AxeBuilder({page}).include('.chat-sheet').analyze()).violations).toEqual([]);
      await page.screenshot({path: info.outputPath('chat.png')});
    });
  }
}
