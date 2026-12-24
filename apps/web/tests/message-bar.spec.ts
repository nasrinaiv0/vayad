import {expect, test, type Page} from '@playwright/test';
import {drawn, graphicsChip} from './helpers';

// Owner direction (24 December): no strokes on the message bar, Enter writes a new line, only Send sends.
const field = (page: Page) => page.getByLabel('Ask AI or create an invoice');
const chat = (page: Page) => page.getByRole('dialog', {name: 'Chat with Aries'});

test('Enter writes another line and only the Send button sends', async ({page}) => {
  await page.goto('/');
  await field(page).click();
  await page.keyboard.type('Hello');
  await page.keyboard.press('Enter');
  await page.keyboard.type('second line');
  await page.keyboard.press('Control+Enter');
  await expect(field(page)).toHaveValue(/^Hello\nsecond line/);
  await expect(chat(page)).toHaveCount(0);
  await expect(field(page)).toHaveAttribute('enterkeyhint', 'enter');
  await page.getByRole('button', {name: 'Send'}).click();
  await expect(chat(page).getByRole('log').getByText('Hello second line')).toBeVisible();
  await expect(field(page)).toHaveValue('');
});

test('the bar grows with each line and then scrolls', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await field(page).click();
  const height = () => field(page).evaluate(el => el.clientHeight);
  const one = await height();
  await page.keyboard.type('one');
  for (const word of ['two', 'three']) { await page.keyboard.press('Enter'); await page.keyboard.type(word); }
  const three = await height();
  expect(three).toBeGreaterThan(one * 2);
  for (let i = 0; i < 12; i++) await page.keyboard.press('Enter');
  expect(await height()).toBeLessThanOrEqual(134);
  expect(await field(page).evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true);
});

test('the message bar has no border, line or outline, focused or not', async ({page}) => {
  test.slow();
  await graphicsChip(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  await drawn(page, '.composer');
  const look = () => page.locator('.composer').evaluate(el => {
    const own = getComputedStyle(el), input = getComputedStyle(el.querySelector('textarea')!), canvas = getComputedStyle(el.querySelector('canvas')!);
    return {border: own.borderTopWidth, outline: own.outlineStyle, inset: own.boxShadow.includes('inset'), field: [input.borderTopWidth, input.outlineStyle], clip: canvas.clipPath.startsWith('inset(')};
  });
  const plain = {border: '0px', outline: 'none', inset: false, field: ['0px', 'none'], clip: true};
  expect(await look()).toEqual(plain);
  await page.keyboard.press('Tab');
  await field(page).focus();
  expect(await look()).toEqual(plain);
});
