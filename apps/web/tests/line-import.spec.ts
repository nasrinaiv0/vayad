import {expect, test, type Page} from '@playwright/test';
import {editLine} from './helpers';
import AxeBuilder from '@axe-core/playwright';
import {decimal, guessMapping, looksLikeHeader, parseDelimited, toLines} from '../src/features/invoices/lineImport/table';
import {analyzeSheet, findTableStart, isoDate, sameAmount} from '../src/features/invoices/lineImport/analyze';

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
  // A dot before three digits follows the person's own format. A word that is no currency makes it no number.
  expect([decimal('15.000', 'id-ID'), decimal('15.000', 'en-US'), decimal('1.500.000', 'en-US'), decimal('15.000,50', 'en-US'), decimal('0.125', 'de-DE'), decimal('2.1250', 'de-DE')])
    .toEqual(['15000', '15', '1500000', '15000.5', '0.125', '2.125']);
  expect([decimal('5 mil'), decimal('2 mio'), decimal('99.90 EUR'), decimal('php 500')]).toEqual([null, null, '99.9', '500']);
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
  await review.getByText('Columns').click();
  await expect(review.getByRole('combobox', {name: 'Unit price', exact: true})).toHaveValue('3');
  // The table shows every row in sheet order, including why a row was left out.
  const table = review.getByRole('region', {name: 'Imported rows'});
  await expect(table.getByRole('row')).toHaveCount(4);
  await expect(table.getByRole('row').nth(3)).toContainText('summary row (total or tax)');
  await expect(table.getByRole('row').nth(1)).toContainText('₱12,000.00');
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
  await dialog.getByRole('button', {name: /Paste cells/}).click();
  const paste = page.getByRole('dialog', {name: 'Paste from a spreadsheet'});
  await paste.getByLabel('Cells').fill('Item\tHours\tRate\nResearch\t6\t1.250,00');
  await paste.getByRole('button', {name: 'Preview'}).click();
  const review = page.getByRole('dialog', {name: 'Review import'});
  await expect(review.getByRole('status')).toHaveText('1 item ready');
  await expect(review.getByRole('region', {name: 'Imported rows'})).toContainText('Research');
  await expect(review.getByRole('region', {name: 'Imported rows'})).toContainText('₱1,250.00');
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
  const table = review.getByRole('region', {name: 'Imported rows'});
  await expect(table.getByRole('row').filter({hasText: 'Website build'})).toContainText('₱0.30');
  await expect(table.getByRole('row').filter({hasText: 'Website build'})).toContainText('12%');
});

for (const theme of ['light','dark'] as const) {
  test('compact import actions stay clear of touch focus rims and work with a keyboard in '+theme, async ({page})=>{
    await page.emulateMedia({colorScheme:theme,reducedMotion:'reduce'});
    await page.setViewportSize({width:320,height:568});
    const dialog=await openImport(page);
    const file=dialog.getByRole('button',{name:/Choose file/});
    const paste=dialog.getByRole('button',{name:/Paste cells/});
    await expect(file).toBeVisible();
    await expect(paste).toBeVisible();
    await expect(dialog.locator('[aria-disabled=true]')).toHaveCount(0);
    await expect(dialog.getByText(/Needs setup/)).toHaveCount(0);
    expect(await dialog.evaluate(el=>{
      const buttons=Array.from(el.querySelectorAll('button'));
      return el.scrollWidth===el.clientWidth && el.scrollHeight<=el.clientHeight+1 &&
        buttons.every(button=>button.getBoundingClientRect().height>=44 && getComputedStyle(button).outlineStyle==='none');
    })).toBe(true);
    await page.keyboard.press('Tab');
    await expect(file).toBeFocused();
    await expect(file).toHaveCSS('outline-style','solid');
    const chooser=page.waitForEvent('filechooser');
    await file.press('Enter');
    await (await chooser).setFiles([]);
    await expect(file).toBeEnabled();
    await expect(dialog.getByText('Column guide')).toBeVisible();
    await dialog.getByText('Column guide').click();
    await expect(dialog).toContainText('Unit price is required');
    await expect(dialog).toContainText('Live sync');
    const audit=await new AxeBuilder({page}).include('dialog[open]').withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze();
    expect(audit.violations).toEqual([]);
    const event=page.waitForEvent('download');
    await dialog.getByRole('link',{name:'Download blank CSV'}).click();
    const csv=await event;
    const bytes=[];
    for await (const chunk of await csv.createReadStream()) bytes.push(chunk);
    expect(Buffer.concat(bytes).toString('utf8')).toBe('Description,Quantity,Unit,Unit price,Discount %,Tax %\n');
  });
}

test('Back from a phone import preview keeps pasted cells editable without horizontal scroll', async ({page})=>{
  await page.setViewportSize({width:320,height:568});
  const dialog=await openImport(page);
  await dialog.getByRole('button',{name:/Paste cells/}).click();
  const original='Item\tQty\tUnit\tPrice\tTax %\nDesign\t2\thour\t1234.5\t12\nTotal\t\t\t2469\t';
  const cells=page.getByRole('textbox',{name:'Cells',exact:true});
  await cells.fill(original);
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  const review=page.getByRole('dialog',{name:'Review import'});
  const rows=review.getByRole('region',{name:'Imported rows'});
  await expect(rows).toContainText('₱1,234.50');
  await expect(rows).toContainText('12%');
  await expect(rows).toContainText('summary row');
  expect(await rows.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  await review.getByRole('button',{name:'Back'}).click();
  await expect(cells).toHaveValue(original);
  await cells.fill(original.replace('Design','Consulting'));
  await page.getByRole('button',{name:'Preview',exact:true}).click();
  await review.getByRole('button',{name:'Add 1 item'}).click();
  await expect(page.locator('.lines .row-item')).toContainText('Consulting');
});

test('bad files are explained and the empty spreadsheet template remains available', async ({page}) => {
  const dialog = await openImport(page);
  await dialog.locator('input[type=file]').setInputFiles({name: 'old.xls', mimeType: 'application/vnd.ms-excel', buffer: Buffer.from('x')});
  await expect(dialog.getByRole('alert')).toContainText('save it as .xlsx or CSV');
  await dialog.locator('input[type=file]').setInputFiles({name: 'fake.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('not a zip')});
  await expect(dialog.getByRole('alert')).toContainText('not an Excel workbook');
  await expect(dialog.getByRole('link', {name: 'Download blank CSV'})).toHaveAttribute('download', 'vayad-line-items.csv');
});

// ---- NasrinAI analysis (runs on the device) ----------------------------------------------------
const QUOTE = [
  'Invoice for,Haven Coffee', 'Invoice date,14 Dec 2026', 'Due date,13 Jan 2027', '',
  'Description,Qty,Unit,Unit price,Tax %',
  'Brand identity,1,project,"₱12,000.00",12', 'Menu design,2,page,"₱1,750.00",12',
  'Subtotal,,,"₱15,500.00",', 'VAT (12%),,,"₱1,860.00",', 'Total,,,"₱17,360.00",', 'Notes,Thank you for your business',
].join('\n');

test('analysis finds the table, client, dates, currency and the sheet total without guessing', () => {
  const rows = parseDelimited(QUOTE);
  const start = findTableStart(rows);
  expect(rows[start]?.[0]).toBe('Description');
  const table = rows.slice(start);
  const result = toLines(table, guessMapping(table, true), true, 50, start + 1);
  expect(result.lines).toHaveLength(2);
  expect(result.skipped.map(s => s.reason)).toEqual(['summary row (total or tax)', 'summary row (total or tax)', 'summary row (total or tax)', 'invoice detail, not an item']);
  const facts = analyzeSheet(rows, start, result.lines, 3, code => ['PHP', 'USD', 'EUR'].includes(code));
  expect(facts).toMatchObject({client: 'Haven Coffee', currency: 'PHP', issueDate: '2026-12-14', termsDays: 30, notes: 'Thank you for your business',
    sheetSubtotal: '15500', sheetTotal: '17360', duplicates: []});
  const repeated = [...result.lines, result.lines[1]!];
  expect(analyzeSheet(rows, start, repeated, 3, () => true).duplicates).toEqual(['menu design']);
  expect(isoDate('03/04/2026')).toBe('');
  expect(isoDate('13/04/2026')).toBe('2026-04-13');
  expect(isoDate('46005')).toBe('2025-12-14');
  expect(sameAmount('17,360.00', '17360')).toBe(true);
  expect(sameAmount('17,360.01', '17360')).toBe(false);
});

test('summary rows: every total wording is skipped, and only a true total sets the sheet total', () => {
  const sheet = (tail: string) => parseDelimited('Description,Qty,Unit price\nLogo,1,500\n' + tail);
  const read = (tail: string) => {
    const rows = sheet(tail);
    const result = toLines(rows, guessMapping(rows, true), true, 50, 1);
    return {lines: result.lines.map(l => l.description), facts: analyzeSheet(rows, 0, result.lines, 2, () => true)};
  };
  for (const label of ['Total Amount Due', 'Total due:', 'Grand Total (incl. VAT)', 'Amount payable', 'Total USD', 'Net total', 'Balance'])
    expect(read(`${label},,560`).lines, label).toEqual(['Logo']);
  expect(read('Total,,560\nVAT (12%),,60').facts.sheetTotal).toBe('560');      // a tax row after the total is not the total
  expect(read('Total,,560\nBalance due,,0').facts.sheetTotal).toBe('560');     // nor is a balance net of payments
  expect(read('Total,,560\nTotal,,').facts.sheetTotal).toBe('560');            // an empty total cell keeps the value found
  expect(read('Subtotal,,500\nGrand total,,560').facts).toMatchObject({sheetSubtotal: '500', sheetTotal: '560'});
});

test('dollar prefixes are read whole: US$ is US dollars, CA$ Canadian, S$ Singapore', () => {
  const currency = (price: string) => {
    const rows = parseDelimited(`Description,Qty,Unit price\nLogo,1,${price}`);
    const result = toLines(rows, guessMapping(rows, true), true, 50, 1);
    return analyzeSheet(rows, 0, result.lines, 2, () => true).currency;
  };
  expect(currency('US$500')).toBe('USD');
  expect(currency('CA$500')).toBe('CAD');
  expect(currency('C$500')).toBe('CAD');
  expect(currency('AU$500')).toBe('AUD');
  expect(currency('A$500')).toBe('AUD');
  expect(currency('S$500')).toBe('SGD');
  expect(currency('SG$500')).toBe('SGD');
});

async function analyze(page: Page, csv: string) {
  const dialog = await openImport(page);
  await dialog.locator('input[type=file]').setInputFiles({name: 'quote.csv', mimeType: 'text/csv', buffer: Buffer.from(csv)});
  await page.getByRole('dialog', {name: 'Review import'}).getByRole('button', {name: /Analyze with NasrinAI/}).click();
  return page.getByRole('dialog', {name: 'NasrinAI analysis'});
}

test('NasrinAI drafts the whole invoice from a quote sheet after review', async ({page}) => {
  const analysis = await analyze(page, QUOTE.replace('Invoice for,Haven Coffee', 'Bill to,Haven Coffee'));
  await expect(analysis.getByText('Read on this device. Only the line items go to Vayad, to calculate totals; the rest of the sheet stays here.')).toBeVisible();
  const findings = analysis.getByRole('list', {name: 'What NasrinAI found'});
  await expect(findings).toContainText('2 line items ready');
  await expect(findings).toContainText('Client found: Haven Coffee');
  await expect(findings).toContainText('Prices are in PHP');
  // The sheet's own total is compared with the service's calculation, not with browser arithmetic.
  await expect(findings).toContainText('The sheet’s total, ₱17,360.00, matches Vayad’s calculation.');
  await expect(analysis.getByLabel('Bill to')).toHaveValue('Haven Coffee');
  await expect(analysis.getByLabel('Invoice date')).toHaveValue('2026-12-14');
  await expect(analysis.getByLabel('Payment terms')).toHaveValue('30');
  await analysis.getByLabel('Bill to').fill('Haven Coffee Co.');
  await analysis.getByRole('button', {name: 'Create invoice'}).click();
  await expect(page.getByText('Your invoice has 2 items')).toBeVisible();
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee Co.');
  await expect(page.locator('.lines .row-item')).toHaveCount(2);
  await expect(page.getByTestId('quote-total')).toHaveText('₱17,360.00');
});

test('a sheet-created invoice starts fresh: no earlier client, number, reference or saved-draft identity', async ({page}) => {
  await page.goto('/#invoices/new');
  await editLine(page, 1, {description: 'Old work'}); // the draft is stored on its first edit
  const key = await expect.poll(() => page.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('vayad.draft.')) ?? '')).not.toBe('')
    .then(() => page.evaluate(() => Object.keys(localStorage).find(k => k.startsWith('vayad.draft.'))!));
  const party = {name: 'Old Client', address: '1 Old Street', email: 'old@example.test', phone: '', tax_id: '', website: ''};
  await page.evaluate(([storage, customer]) => {
    const draft = JSON.parse(localStorage.getItem(storage as string)!);
    draft.clientName = 'Old Client';
    draft.cloud = {id: '11111111-1111-4111-8111-111111111111', savedContent: 'a'.repeat(64)};
    draft.snapshot = {sender: null, customer, draft_number: 'Q-0042', reference: 'PO-7', payment_instructions: 'Bank transfer', presentation: null, custom_fields: null};
    localStorage.setItem(storage as string, JSON.stringify(draft));
  }, [key, party] as const);
  await page.reload();
  await expect(page.locator('.bill-to')).toContainText('Old Client');
  await page.getByRole('button', {name: 'Import line items from a spreadsheet'}).click();
  await page.getByRole('dialog', {name: 'Import line items'}).locator('input[type=file]').setInputFiles({name: 'quote.csv', mimeType: 'text/csv', buffer: Buffer.from(QUOTE)});
  await page.getByRole('dialog', {name: 'Review import'}).getByRole('button', {name: /Analyze with NasrinAI/}).click();
  await page.getByRole('dialog', {name: 'NasrinAI analysis'}).getByRole('button', {name: 'Create invoice'}).click();
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
  await expect.poll(() => page.evaluate(storage => JSON.parse(localStorage.getItem(storage)!), key)).toMatchObject({
    clientName: 'Haven Coffee', snapshot: {customer: null, draft_number: null, reference: null, payment_instructions: 'Bank transfer'}});
  expect(await page.evaluate(storage => JSON.parse(localStorage.getItem(storage)!).cloud, key)).toBeUndefined();
});

test('NasrinAI flags a sheet total that does not match the lines', async ({page}) => {
  const analysis = await analyze(page, 'Description,Qty,Unit price\nLogo,1,500\nTotal,,900');
  const findings = analysis.getByRole('list', {name: 'What NasrinAI found'});
  await expect(findings).toContainText('The sheet says ₱900.00, but these lines total ₱500.00');
  await expect(findings).toContainText('doesn’t name a client');
});

test('NasrinAI points out repeated rows that make the totals disagree', async ({page}) => {
  const analysis = await analyze(page, 'Description,Qty,Unit price\nMenu design,2,1750\nMenu design,2,1750\nTotal,,3500');
  const findings = analysis.getByRole('list', {name: 'What NasrinAI found'});
  await expect(findings).toContainText('“menu design” appears more than once at the same price');
  await expect(findings).toContainText('The sheet says ₱3,500.00, but these lines total ₱7,000.00');
});

for (const width of [390, 1280]) test(`Import ends where the invoice card ends at ${width}px`, async ({page}) => {
  await page.setViewportSize({width, height: 844});
  await page.goto('/#invoices/new');
  const button = await page.getByRole('button', {name: 'Import line items from a spreadsheet'}).boundingBox();
  const card = await page.locator('.lines-block .lines').boundingBox();
  expect(button!.x + button!.width).toBeCloseTo(card!.x + card!.width, 0);
});
