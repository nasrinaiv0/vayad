import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

// Owner direction (24 December): chats open in a large sheet that fits itself above the keyboard, with a menu and Close
// at the top left and new chat and history at the top right. A large screen shows the list of chats beside the chat.
const sheet = (page: Page) => page.getByRole('dialog', {name: 'Chat with Aries'});
const history = (page: Page) => sheet(page).getByRole('region', {name: 'Chat history'});
const card = (page: Page) => sheet(page).getByRole('region', {name: 'Invoice', exact: true});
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

test('what is counted has its plural', async ({page}) => {
  await page.goto('/');
  await ask(page, 'Create an invoice for Horizon Studio, 2 days x 1500');
  await expect(card(page)).toContainText('2 days × ₱1,500.00');
  await reply(page, 'Create an invoice for Horizon Studio, 1 session x 1500');
  await expect(card(page).last()).toContainText('1 session × ₱1,500.00');
});

for (const width of [390, 1280]) test(`a conversation stays in the sheet and in history at ${width}`, async ({page}) => {
  await page.setViewportSize({width, height: 844});
  const open = async () => { if (width === 390) await sheet(page).getByRole('button', {name: 'Chat history'}).click(); };
  await page.goto('/');
  await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(card(page)).toContainText('₱4,500.00');
  await message(page).fill('Show overdue invoices');
  await message(page).press('Enter');
  await expect(message(page)).toHaveValue('Show overdue invoices\n'); // Enter only adds a line
  await sheet(page).getByRole('button', {name: 'Send'}).click();
  await expect(sheet(page).getByRole('button', {name: 'Show invoices'})).toBeVisible();

  await sheet(page).getByRole('button', {name: 'New chat'}).click();
  await expect(card(page)).toHaveCount(0);
  await reply(page, 'hello there');
  await open();
  await expect(history(page).getByRole('listitem')).toHaveCount(2);

  await page.reload();
  await page.getByLabel('Ask AI or create an invoice').fill('Another one');
  await page.getByRole('button', {name: 'Send'}).click();
  await open();
  await history(page).getByRole('button', {name: /^Create a consulting invoice/}).click();
  await expect(card(page)).toContainText('₱4,500.00');

  await open();
  await history(page).getByRole('button', {name: 'Delete all chats'}).click();
  await page.getByRole('dialog', {name: 'Delete all chats?'}).getByRole('button', {name: 'Delete all', exact: true}).click();
  await expect(history(page).getByText(/^No chats yet/)).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('vayad.chats.')))).toEqual([]);
});

test('chats can be searched, renamed and deleted one at a time', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await sheet(page).getByRole('button', {name: 'New chat'}).click();
  await reply(page, 'How do I print an invoice?');
  await sheet(page).getByRole('button', {name: 'Chat history'}).click();
  await expect(sheet(page).getByRole('button', {name: 'Back to chat'})).toBeVisible();

  // The search also reads what was said, not only the names.
  await history(page).getByRole('searchbox', {name: 'Search chats'}).fill('menu at the top');
  await expect(history(page).getByRole('listitem')).toHaveCount(1);
  await expect(history(page).getByRole('listitem')).toContainText('How do I print an invoice?');
  await history(page).getByRole('searchbox', {name: 'Search chats'}).fill('nothing like this');
  await expect(history(page).getByText('No chat has these words.')).toBeVisible();
  await history(page).getByRole('button', {name: 'Clear search chats'}).click();

  await history(page).getByRole('button', {name: 'More for How do I print an invoice?'}).click();
  await expect(sheet(page).getByRole('menuitem', {name: 'Rename'})).toBeFocused();
  await sheet(page).getByRole('menuitem', {name: 'Rename'}).click();
  const rename = page.getByRole('dialog', {name: 'Rename chat'});
  await rename.getByLabel('Name').fill('Printing');
  await rename.getByRole('button', {name: 'Save name'}).click();
  await expect(rename).toBeHidden();
  await expect(history(page).getByRole('listitem').first()).toContainText('Printing');

  await history(page).getByRole('button', {name: /^More for Create a consulting/}).click();
  await sheet(page).getByRole('menuitem', {name: 'Delete'}).click();
  const asked = page.getByRole('dialog', {name: 'Delete this chat?'});
  await expect(asked.getByRole('button', {name: 'Keep chat'})).toBeFocused();
  await asked.getByRole('button', {name: 'Delete chat'}).click();
  await expect(history(page).getByRole('listitem')).toHaveCount(1);
  await history(page).getByRole('button', {name: /^Printing/}).click();
  await expect(sheet(page).getByRole('heading', {name: 'Printing'})).toBeVisible();
  await expect(sheet(page).getByRole('log')).toContainText('Print is in the menu');
});

test('an unfinished message stays with its chat, also after closing', async ({page}) => {
  await page.goto('/');
  await ask(page, 'hello there');
  await message(page).fill('Half a thought');
  await sheet(page).getByRole('button', {name: 'Close chat'}).click();
  await expect(sheet(page)).toBeHidden();
  await ask(page, 'one more thing');
  await expect(message(page)).toHaveValue('Half a thought');
  await sheet(page).getByRole('button', {name: 'New chat'}).click();
  await expect(message(page)).toHaveValue('');
  await history(page).getByRole('button', {name: /^hello there/}).click();
  await expect(message(page)).toHaveValue('Half a thought');
});

test('an empty chat offers ways to start that work without the AI service', async ({page}) => {
  await page.goto('/');
  await ask(page, 'hello there');
  await sheet(page).getByRole('button', {name: 'New chat'}).click();
  await expect(sheet(page).getByRole('heading', {name: 'What are you working on?'})).toBeVisible();
  const starts = sheet(page).getByRole('list', {name: 'Ways to start'}).getByRole('button');
  await expect(starts).toHaveText(['Write an invoice', 'Write terms and policies', 'Plan reminders']);
  await starts.nth(2).click();
  const plan = sheet(page).getByRole('region', {name: 'Reminder plan'});
  await expect(plan.getByRole('listitem')).toHaveText(['3 days before the due date', 'On the due date', '7 days after the due date']);
  await reply(page, 'What terms should I use for a deposit?');
  await expect(sheet(page).getByText(/not legal advice/)).toBeVisible();
  await sheet(page).getByRole('button', {name: /^Use this/}).first().click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  await expect(sheet(page)).toBeHidden();
});

test('the menu opens at the top left, works by keyboard and closes before the sheet does', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'hello there');
  await settled(page);
  const box = async (name: string) => (await sheet(page).getByRole('button', {name}).boundingBox())!;
  const [menu, close, fresh, past] = [await box('Menu'), await box('Close chat'), await box('New chat'), await box('Chat history')];
  expect(menu.x).toBeLessThan(40);
  expect(close.x).toBeLessThan(100);
  expect(fresh.x).toBeGreaterThan(250);
  expect(past.x).toBeGreaterThan(fresh.x);
  await sheet(page).getByRole('button', {name: 'Menu'}).click();
  const items = sheet(page).getByRole('menuitem');
  await expect(items.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(items.nth(1)).toBeFocused();
  await page.keyboard.press('End');
  await expect(items.last()).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(sheet(page).getByRole('menu')).toHaveCount(0);
  await expect(sheet(page).getByRole('button', {name: 'Menu'})).toBeFocused();
  await expect(sheet(page)).toBeVisible();
  await sheet(page).getByRole('button', {name: 'Menu'}).click();
  await sheet(page).getByRole('menuitem', {name: 'Delete this chat'}).click();
  await page.getByRole('dialog', {name: 'Delete this chat?'}).getByRole('button', {name: 'Delete chat'}).click();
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
  await expect(sheet(page).getByText(/^On this device I can/)).toBeInViewport();
  await page.evaluate(() => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(0));
  await expect.poll(async () => Math.round((await sheet(page).boundingBox())!.height)).toBe(Math.round(full.height));
});

test('dragging the handle down closes the sheet, a short drag does not', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await ask(page, 'hello there');
  await settled(page);
  const drag = async (by: number) => {
    const handle = (await sheet(page).locator('.chat-handle').boundingBox())!;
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
      await expect(card(page)).toContainText('₱4,500.00');
      await settled(page);
      const box = (await sheet(page).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
      expect(box.y + box.height).toBeLessThanOrEqual(height + .5);
      const sound = async (name: string) => {
        expect(await noHorizontalOverflow(page), name).toBe(true);
        for (const button of await sheet(page).getByRole('button').all()) expect((await button.boundingBox())?.height, name).toBeGreaterThanOrEqual(43.5);
        expect((await new AxeBuilder({page}).include('.chat-sheet').analyze()).violations, name).toEqual([]);
        await page.screenshot({path: info.outputPath(name + '.png')});
      };
      await sound('draft');
      await reply(page, 'What terms should I use?');
      await expect(sheet(page).getByText(/not legal advice/)).toBeVisible();
      await sound('terms');
      await sheet(page).getByRole('button', {name: 'Menu'}).click();
      await sound('menu');
      await page.keyboard.press('Escape');
      if (width < 900) await sheet(page).getByRole('button', {name: 'Chat history'}).click();
      await sound('history');
      if (width < 900) await sheet(page).getByRole('button', {name: 'Back to chat'}).click();
      await sheet(page).getByRole('button', {name: 'New chat'}).click();
      await sound('welcome');
    });
  }
}
