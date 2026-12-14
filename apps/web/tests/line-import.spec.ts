import {expect, test, type Page} from '@playwright/test';
import {decimal, guessMapping, looksLikeHeader, parseDelimited, toLines} from '../src/features/invoices/lineImport/table';

// Spreadsheet numbers become exact decimal strings; nothing is rounded or converted to money here.
test('spreadsheet numbers are read exactly, in either thousands style', () => {
  expect(decimal('₱12,000.00')).toBe('12000');
  expect(decimal('1.234,50')).toBe('1234.5');
  expect(decimal('1 234,5')).toBe('1234.5');
  expect(decimal('USD 99.90')).toBe('99.9');
  expect(decimal('12%')).toBe('12');
  expect(decimal('0.10')).toBe('0.1');
  expect(decimal('-5')).toBeNull();
  expect(decimal('(5.00)')).toBeNull();
  expect(decimal('abc')).toBeNull();
});

test('CSV parsing handles quotes, embedded commas and newlines, and guesses headers', () => {
  const rows = parseDelimited('﻿Item,Quantity,Price\r\n"Design, logo",2,"1,500.00"\r\n"Two\nlines",1,10\r\n');
  expect(rows).toEqual([['Item', 'Quantity', 'Price'], ['Design, logo', '2', '1,500.00'], ['Two\nlines', '1', '10']]);
  expect(looksLikeHeader(rows[0]!)).toBe(true);
  const result = toLines(rows, guessMapping(rows, true), true, 50);
  expect(result.lines.map(l => [l.description, l.quantity, l.unit_price])).toEqual([['Design, logo', '2', '1500'], ['Two\nlines', '1', '10']]);
});

test('rows without headers map text and numbers, and invalid or total rows are explained', () => {
  const rows = parseDelimited('Logo\t1\t500\nSubtotal\t\t500\nBroken\t1\tlots\nNegative\t-1\t5');
  expect(looksLikeHeader(rows[0]!)).toBe(false);
  const result = toLines(rows, guessMapping(rows, false), false, 50);
  expect(result.lines).toHaveLength(1);
  expect(result.skipped.map(s => s.row)).toEqual([2, 3, 4]);
  expect(toLines(rows, guessMapping(rows, false), false, 0).truncated).toBe(1);
});

async function openImport(page: Page) {
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Import line items from a spreadsheet'}).click();
  return page.getByRole('dialog', {name: 'Import line items'});
}

test('a CSV file replaces the blank starter line after review', async ({page}) => {
  const dialog = await openImport(page);
  await dialog.locator('input[type=file]').setInputFiles({name: 'quote.csv', mimeType: 'text/csv', buffer: Buffer.from(
    'Description,Qty,Unit,Unit price,Discount %,Tax %\nBrand identity,1,project,"12,000.00",0,12\nMenu design,2,page,1750,10,12\nTotal,,,15500,,\n')});
  const review = page.getByRole('dialog', {name: 'Review import'});
  await expect(review.getByRole('status')).toHaveText('2 items ready · 1 row skipped');
  await expect(review.getByRole('combobox', {name: 'Unit price', exact: true})).toHaveValue('3');
  await review.getByText('Why rows were skipped').click();
  await expect(review.getByText('Row 4: looks like a total row')).toBeVisible();
  await review.getByRole('button', {name: 'Add 2 items'}).click();
  await expect(page.getByText('Added 2 line items')).toBeVisible();
  const lines = page.locator('.lines .row-item');
  await expect(lines).toHaveCount(2);
  await expect(lines.first()).toContainText('Brand identity');
  await expect(lines.nth(1)).toContainText('2 page');
  await expect(page.getByTestId('quote-total')).not.toHaveText('Not calculated');
});

test('cells pasted from Google Sheets or Excel are previewed before they are added', async ({page}) => {
  const dialog = await openImport(page);
  await dialog.getByRole('button', {name: /Paste from a spreadsheet/}).click();
  const paste = page.getByRole('dialog', {name: 'Paste from a spreadsheet'});
  await paste.getByLabel('Cells').fill('Item\tHours\tRate\nResearch\t6\t1.250,00');
  await paste.getByRole('button', {name: 'Preview'}).click();
  const review = page.getByRole('dialog', {name: 'Review import'});
  await expect(review.getByRole('status')).toHaveText('1 item ready');
  await expect(review.getByRole('list', {name: 'Preview'})).toContainText('Research');
  await review.getByRole('button', {name: 'Add 1 item'}).click();
  await expect(page.locator('.lines .row-item')).toHaveCount(1);
  await expect(page.locator('.lines .row-item').first()).toContainText('Research');
});

test('an Excel workbook is read from its first sheet, skipping the total row', async ({page}) => {
  const dialog = await openImport(page);
  await dialog.locator('input[type=file]').setInputFiles('apps/web/tests/fixtures/line-items.xlsx');
  const review = page.getByRole('dialog', {name: 'Review import'});
  await expect(review).toContainText('line-items.xlsx · Quote');
  await expect(review.getByRole('status')).toHaveText('2 items ready · 1 row skipped');
  // Excel's binary float 0.30000000000000004 is shown the way Excel shows it.
  await expect(review.getByRole('list', {name: 'Preview'})).toContainText('3 × ₱0.30');
  await expect(review.getByRole('list', {name: 'Preview'})).toContainText('tax 12%');
});

test('live spreadsheet connections are shown as not yet available, and bad files are explained', async ({page}) => {
  const dialog = await openImport(page);
  for (const name of ['Google Sheets', 'Microsoft Excel (OneDrive)']) {
    const row = dialog.locator('.import-connect li').filter({hasText: name});
    await expect(row).toHaveAttribute('aria-disabled', 'true');
    await expect(row).toContainText('Needs setup');
    await expect(row.getByRole('button')).toHaveCount(0);
  }
  await dialog.locator('input[type=file]').setInputFiles({name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x')});
  await expect(dialog.getByRole('alert')).toContainText('save it as .xlsx or CSV');
  await dialog.locator('input[type=file]').setInputFiles({name: 'fake.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a zip')});
  await expect(dialog.getByRole('alert')).toContainText('not an Excel workbook');
  await expect(dialog.getByRole('link', {name: 'Download a sample CSV'})).toHaveAttribute('download', 'vayad-line-items-sample.csv');
});
