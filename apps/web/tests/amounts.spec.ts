import {expect, test} from '@playwright/test';
import {moneyRule, PERCENT, QUANTITY, readAmount} from '../src/lib/amount';
import {parseRequest} from '../src/features/chat/proposal';
import {editLine} from './helpers';
import {prepare} from './sessionFixture';

const SIGNED_IN = 'http://127.0.0.1:4174';
const CLIENT = 'cc000000-0000-4000-8000-000000000001', INVOICE = 'dd000000-0000-4000-8000-000000000001';
test.use({viewport: {width: 390, height: 844}});

test('an amount is read the way it was written, or not at all', () => {
  const read = (text: string, digits = 2) => { const answer = readAmount(text, moneyRule(digits)); return 'value' in answer ? answer.value : answer.problem; };
  for (const [text, value] of [
    ['1500', '1500'], ['1500.5', '1500.5'], ['1500,50', '1500.50'], ['1.500,50', '1500.50'], ['1,500.50', '1500.50'], ['1,500', '1500'],
    ['1,500,000', '1500000'], ['1.500.000', '1500000'], ['1,50,000.00', '150000.00'], ['₱1500', '1500'], ['PHP 1 500,50', '1500.50'],
    ['1500 €', '1500'], ["1'500.00", '1500.00'], ['1500.500', '1500.50'], ['0,5', '0.5'], ['007', '7'], ['999999999.99', '999999999.99'],
  ] as const) expect(read(text), text).toBe(value);
  expect(read('1.500')).toBe('Is this 1500 or 1.50? Write it that way.');
  expect(read('1000000000')).toBe('The highest number here is 999,999,999.');
  for (const text of ['', '1,2,3', '1.500.50', '1,500,50', '12a', '-5', '1500.505', '1.234,567,89']) expect(read(text), text).toBe('Write this like 1500 or 1500.50.');
  // Yen has no decimals, so every mark stands between thousands. Kuwaiti dinar have three.
  expect([read('1.500', 0), read('1,500', 0), read('1500.50', 0), read('1.500', 3)]).toEqual(['1500', '1500', 'Write this like 1500.', '1.500']);
  expect([readAmount('2,5', QUANTITY), readAmount('0', QUANTITY), readAmount('12,5', PERCENT), readAmount('101', PERCENT)])
    .toEqual([{value: '2.5'}, {problem: 'Write a number above 0.'}, {value: '12.5'}, {problem: 'The highest number here is 100.'}]);
});

test('Aries reads a price and a number of days with a comma', () => {
  expect(parseRequest('Invoice for Horizon Studio, 2 days x 1500,50', [])).toMatchObject({kind: 'draft', quantity: '2', unitPrice: '1500.50'});
  expect(parseRequest('Invoice for Horizon Studio, 2,5 hours x ₱1.500,50', [])).toMatchObject({kind: 'draft', quantity: '2.5', unitPrice: '1500.50'});
  expect(parseRequest('Invoice for Horizon Studio, 3 hours x 1,500.', [])).toMatchObject({kind: 'draft', quantity: '3', unitPrice: '1500'});
  expect(parseRequest('Invoice for Horizon Studio, 2 days x 1.500', [])).toEqual({kind: 'price', problem: 'I’m not sure about the price. Is this 1500 or 1.50? Write it that way.'});
});

test('an amount that could be two prices is asked about in the chat', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Ask AI or create an invoice').fill('Invoice for Horizon Studio, 2 days x 1.500');
  await page.getByRole('button', {name: 'Send'}).click();
  const dialog = page.getByRole('dialog', {name: 'Chat with Aries'});
  await expect(dialog).toContainText('I’m not sure about the price. Is this 1500 or 1.50?');
  await dialog.getByRole('textbox', {name: 'Message'}).fill('Invoice for Horizon Studio, 2 days x 1500,50');
  await dialog.getByRole('button', {name: 'Send'}).click();
  await expect(dialog.locator('.answer-card .amount')).toHaveText('₱3,001.00');
});

test('a price with a comma is the price they meant, and an unclear one says so beside its field', async ({page}) => {
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  const sheet = page.getByRole('dialog', {name: 'Line item 1'}), price = sheet.getByLabel('Unit price 1');
  await price.fill('1.500,50');
  await expect(sheet.locator('.line-total-row')).toContainText('₱1,500.50');
  await price.blur();
  await expect(price).toHaveValue('1500.50');
  await price.fill('1.500');
  await price.blur();
  await expect(price).toHaveAccessibleDescription('Is this 1500 or 1.50? Write it that way.');
  await expect(sheet.getByRole('alert')).toHaveText(['Is this 1500 or 1.50? Write it that way.']);
  await expect(sheet.locator('.line-total-row')).toContainText('—');
  await price.fill('₱1500');
  await expect(sheet.locator('.line-total-row')).toContainText('₱1,500.00');
  await sheet.getByRole('button', {name: 'Done'}).click();
  await editLine(page, 1, {quantity: '0'});
  await expect(page.locator('.editor-bar').getByRole('alert')).toHaveText('Check the quantity of item 1.');
});

test.describe('a payment', () => {
  test.use({baseURL: SIGNED_IN});
  test('is recorded as the amount the sheet shows, and never above the balance', async ({page}) => {
    const {login} = await prepare(page, true);
    const profile = {id: CLIENT, name: 'Amihan Studio', email: 'hello@amihan.example', design: null, estimate_count: 1,
      money: [{currency: 'PHP', collected: '0.00', due: '4000.00', overdue: '0.00'}], activity: [],
      estimates: [{id: INVOICE, root_id: INVOICE, number: 'INV-0007', issue_date: '2026-12-01', due_date: '2026-12-31', currency: 'PHP', total: '4000.00', balance: '4000.00', state: 'due'}]};
    const amounts: string[] = [];
    let reason = '';
    await page.route('**/api/v1/personal/clients/**', route => {
      if (route.request().method() === 'GET') return route.fulfill({json: profile});
      amounts.push(route.request().postDataJSON().amount);
      return route.fulfill(reason ? {status: 409, json: {detail: reason}} : {json: profile});
    });
    await login();
    await page.getByText('Skip for now').click();
    await page.goto('/#clients/' + CLIENT);
    await page.getByRole('button', {name: /Record a payment for INV-0007/}).click();
    const sheet = page.getByRole('dialog', {name: 'Record a payment'}), amount = sheet.getByLabel(/Amount received/);
    const record = sheet.getByRole('button', {name: 'Record payment'});
    await amount.fill('4500');
    await record.click();
    await expect(sheet.getByRole('alert')).toHaveText('That is more than the ₱4,000.00 left to pay.');
    await amount.fill('1.500');
    await record.click();
    await expect(sheet.getByRole('alert')).toHaveText('Is this 1500 or 1.50? Write it that way.');
    expect(amounts).toEqual([]);
    await amount.fill('1500,50');
    await expect(amount).toHaveAccessibleDescription('₱1,500.50 will be recorded.');
    reason = 'This invoice changed. Review the latest one first.';
    await record.click();
    await expect(sheet.getByRole('alert')).toContainText(reason);
    reason = '';
    await record.click();
    await expect(sheet).toBeHidden();
    expect(amounts).toEqual(['1500.50', '1500.50']);
  });
});
