import {expect, test} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('a year with five digits is refused beside the field, and the invoice keeps its date', async ({page}) => {
  const {login} = await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  const row = page.getByRole('button', {name: /^Dates and currency/}), before = await row.textContent();
  await row.click();
  const sheet = page.getByRole('dialog', {name: 'Dates and currency'}), day = sheet.getByLabel('Invoice date');
  await day.fill('26202-01-15');
  await expect(sheet.getByText('Choose a year between 1900 and 2100.')).toBeVisible();
  await expect(day).toHaveAttribute('aria-invalid', 'true');
  await day.fill('0202-01-15');
  await day.blur();
  await expect(sheet.getByRole('alert')).toHaveText('Choose a year between 1900 and 2100.');
  await sheet.getByRole('button', {name: 'Done'}).click();
  expect(await row.textContent()).toBe(before);
  await row.click();
  await day.fill('2026-01-15');
  await expect(sheet.getByRole('status')).toContainText('2026');
  await expect(sheet.getByText('Choose a year between 1900 and 2100.')).toHaveCount(0);
});
