import {expect, test} from '@playwright/test';
import {amountToType, moneyRule, PERCENT, QUANTITY, readAmount} from '../src/lib/amount';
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

test('an amount is read and shown with the marks of the person’s own format', () => {
  const read = (text: string, locale: string, digits = 2) => { const answer = readAmount(text, moneyRule(digits), locale); return 'value' in answer ? answer.value : answer.problem; };
  for (const [typed, locale, value] of [
    ['100,50', 'de-DE', '100.50'], ['1.234,50', 'de-DE', '1234.50'], ['1.234', 'de-DE', '1234'], ['1 000,75', 'fr-FR', '1000.75'], ['1,00,000.5', 'en-IN', '100000.5'],
    ['1’000.75', 'de-CH', '1000.75'], ['٣٠٠٫٥', 'ar-EG', '300.5'], ['100.50', 'de-DE', '100.50'], ['1,234', 'de-DE', 'Is this 1234 or 1,23? Write it that way.'],
    ['12a', 'de-DE', 'Write this like 1500 or 1500,50.'],
  ] as const) expect(read(typed, locale), `${typed} in ${locale}`).toBe(value);
  expect(read('1,500', 'de-DE', 3)).toBe('1.500');
  expect(amountToType('8250.50', 'de-DE')).toBe('8250,50');
  for (const locale of ['de-DE', 'en-US', 'ar-EG', 'fr-FR']) expect(read(amountToType('8250.50', locale), locale)).toBe('8250.50');
});

test('words and marks beside an amount never make it another amount', () => {
  const read = (text: string, locale = 'en-US', digits = 2) => { const answer = readAmount(text, moneyRule(digits), locale); return 'value' in answer ? answer.value : answer.problem; };
  // The dot of a short word is not a decimal mark.
  for (const [typed, locale, value] of [['Rs.500', 'en-IN', '500'], ['Rs. 1,50,000', 'en-IN', '150000'], ['Rp.1500', 'id-ID', '1500'], ['Rp. 15.000', 'id-ID', '15000'], ['kr. 500', 'da-DK', '500'],
    ['1500 kr.', 'da-DK', '1500'], ['php 1500', 'en-US', '1500'], ['P1,500.50', 'en-US', '1500.50'], ['US$ 1,500', 'en-US', '1500'], ['$.50', 'en-US', '0.50'], ['.5', 'en-US', '0.5'],
  ] as const) expect(read(typed, locale), typed).toBe(value);
  // A word for thousands or millions, or any other word, is asked about. So are digits that a space splits in another way than thousands.
  for (const typed of ['5 mil', '1,5 jt', '15rb', '5 bin', '2 mio', '2 mln', '3 cr', '2 lac', '5k', '5K', '1500abc', 'No1', 'x2', '1500 1500', '5 00', '1 5']) expect(read(typed), typed).toBe('Write this like 1500 or 1500.50.');
  // Three decimals: the dot between thousands is still the person's own, in Latin and in Arabic digits.
  expect([read('1.500', 'de-DE', 3), read('1,500', 'de-DE', 3), read('1.500', 'en-US', 3), read('1,500', 'en-US', 3), read('1.500', 'de-DE', 4)]).toEqual(['1500', '1.500', '1.500', '1500', '1500']);
  expect([read('١٬٢٣٤', 'ar-EG', 3), read('١٬٢٣٤', 'ar-EG'), read('1,234', 'ar-EG'), read('١٫٢٣٤', 'ar-EG', 3), read('۱٬۲۳۴', 'fa-IR', 3)]).toEqual(['1234', '1234', '1234', '1.234', '1234']);
});

test('every amount in the formats of many countries comes back as itself, or is asked about', () => {
  const locales = ['en-US', 'de-DE', 'fr-FR', 'id-ID', 'vi-VN', 'es-ES', 'es-MX', 'it-IT', 'tr-TR', 'pt-BR', 'de-CH', 'en-IN', 'ar-EG', 'fa-IR', 'hi-IN', 'th-TH', 'en-ZA', 'nl-NL', 'pl-PL', 'ru-RU', 'sv-SE', 'en-GB'];
  const money: Record<number, string> = {0: 'VND', 2: 'IDR', 3: 'KWD'};
  let seed = 7;
  const next = (below: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor(seed / 2147483648 * below); };
  const same = (value: string) => value.replace(/^0+(?=\d)/, '').replace(/\.0*$|(\.\d*?)0+$/, '$1');
  const wrong: string[] = [];
  let readable = 0;
  for (const locale of locales) for (const digits of [0, 2, 3]) for (let turn = 0; turn < 150; turn++) {
    const whole = String(next(10 ** (1 + next(9)))), places = next(digits + 1);
    const meant = places ? `${whole}.${String(next(10 ** places)).padStart(places, '0')}` : whole;
    const shape = {minimumFractionDigits: places, maximumFractionDigits: places}, number = Number(meant);
    const written = [new Intl.NumberFormat(locale, shape).format(number), new Intl.NumberFormat(locale, {...shape, useGrouping: false}).format(number),
      new Intl.NumberFormat(locale, {...shape, minimumFractionDigits: digits, maximumFractionDigits: digits}).format(number),
      new Intl.NumberFormat(locale, {...shape, style: 'currency', currency: money[digits] ?? 'PHP'}).format(number),
      new Intl.NumberFormat(locale, {...shape, style: 'currency', currency: money[digits] ?? 'PHP', currencyDisplay: 'code'}).format(number), amountToType(meant, locale)];
    for (const typed of written) {
      const answer = readAmount(typed, moneyRule(digits), locale);
      if ('problem' in answer) continue;
      readable++;
      if (same(answer.value) !== same(meant)) wrong.push(`${typed} in ${locale} with ${digits} decimals: ${answer.value}, not ${meant}`);
    }
  }
  expect(wrong.slice(0, 10)).toEqual([]);
  // Most of them are understood at once. The rest are numbers such as 1.234, which the person is asked about.
  expect(readable).toBeGreaterThan(50_000);
});

test('Aries reads a price and a number of days with a comma', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Ask AI or create an invoice').fill('Invoice for Horizon Studio, 2,5 days x 1500,50');
  await page.getByRole('button', {name: 'Send'}).click();
  await expect(page.getByRole('dialog', {name: 'Chat with Aries'}).locator('.answer-card .amount')).toHaveText('₱3,751.25');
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

  test('of an invoice above a billion can be recorded in full', async ({page}) => {
    const {login} = await prepare(page, true);
    const profile = {id: CLIENT, name: 'Amihan Studio', email: 'hello@amihan.example', design: null, estimate_count: 1,
      money: [{currency: 'IDR', collected: '0.00', due: '5000000000.00', overdue: '0.00'}], activity: [],
      estimates: [{id: INVOICE, root_id: INVOICE, number: 'INV-0008', issue_date: '2026-12-01', due_date: '2026-12-31', currency: 'IDR', total: '5000000000.00', balance: '5000000000.00', state: 'due'}]};
    const amounts: string[] = [];
    await page.route('**/api/v1/personal/clients/**', route => {
      if (route.request().method() === 'GET') return route.fulfill({json: profile});
      amounts.push(route.request().postDataJSON().amount);
      return route.fulfill({json: profile});
    });
    await login();
    await page.getByText('Skip for now').click();
    await page.goto('/#clients/' + CLIENT);
    await page.getByRole('button', {name: /Record a payment for INV-0008/}).click();
    const sheet = page.getByRole('dialog', {name: 'Record a payment'}), amount = sheet.getByLabel(/Amount received/);
    await expect(amount).toHaveAccessibleDescription('IDR 5,000,000,000.00 will be recorded.');
    await amount.fill('5,000,000,000.01');
    await expect(amount).toHaveAccessibleDescription('That is more than the IDR 5,000,000,000.00 left to pay.');
    await amount.fill('5.000.000.000');
    await sheet.getByRole('button', {name: 'Record payment'}).click();
    await expect(sheet).toBeHidden();
    expect(amounts).toEqual(['5000000000']);
  });
});
