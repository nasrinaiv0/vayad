import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {answerSender, editLine, noHorizontalOverflow, reviewPage, setDetails} from './helpers';
import {invoices, keepBook, nextNumber, type Kept} from './invoiceBook';
import {prepare} from './sessionFixture';

/** A signed-in account in the editor of a new invoice. `kept` are the invoices it saved before. */
async function open(page: Page, {kept = invoices(4), paid = true}: {kept?: Kept[]; paid?: boolean} = {}) {
  const session = await prepare(page, paid, 'Dirk');
  const book = await keepBook(page, kept);
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  return {...session, ...book};
}
const numberRow = (page: Page) => page.getByRole('button', {name: /^Invoice number/});
const field = (page: Page) => page.getByRole('dialog', {name: 'Invoice number'}).getByLabel('Invoice number');
const done = (page: Page) => page.getByRole('dialog', {name: 'Invoice number'}).getByRole('button', {name: 'Done'}).click();
const write = async (page: Page, client = 'Haven Coffee') => { await setDetails(page, {client}); await editLine(page, 1, {description: 'Website', unit_price: '900.00'}); };
async function review(page: Page) {
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  await expect(reviewPage(page)).toBeVisible();
}
const save = (page: Page) => reviewPage(page).getByRole('button', {name: /^Save/}).click();

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('a new invoice has the next number at once, on the page and in what is saved', async ({page}) => {
  const {saved, book} = await open(page);
  await expect(numberRow(page)).toContainText('INV-0105');
  // Showing the number is no edit, so an untouched invoice is still nothing to continue.
  await page.getByRole('banner').getByRole('button', {name: 'Back to invoices'}).click();
  await expect(page.getByRole('button', {name: /Continue your invoice/})).toHaveCount(0);
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await write(page);
  await review(page);
  await expect(reviewPage(page)).toContainText('INV-0105');
  await save(page);
  await expect(reviewPage(page).getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
  expect(saved.map(content => content.draft_number)).toEqual(['INV-0105']);
  expect(nextNumber(book)).toBe('INV-0106');
});

test('the next number keeps the way of writing, and any other one can be typed', async ({page}) => {
  const {saved} = await open(page, {kept: invoices(1, () => ({number: '2026/099-A'}))});
  await expect(numberRow(page)).toContainText('2026/100-A');
  await write(page);
  await numberRow(page).click();
  await field(page).fill('A-7');
  await done(page);
  await expect(numberRow(page)).toContainText('A-7');
  await review(page);
  await save(page);
  await expect.poll(() => saved.map(content => content.draft_number)).toEqual(['A-7']);
});

test('without a connection the field is empty and the number comes with the save', async ({page}) => {
  const {fail, saved} = await open(page);
  fail(true);
  await page.goto('/#invoices');
  await page.goto('/#invoices/new');
  await expect(numberRow(page)).toContainText('Added when you save');
  await numberRow(page).click();
  await expect(field(page)).toHaveValue('');
  await expect(page.getByText('The number is added when you save.')).toBeVisible();
  await done(page);
  await write(page);
  await review(page);
  fail(false);
  await save(page);
  await expect(reviewPage(page).getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
  await expect(reviewPage(page)).toContainText('INV-0105');
  expect(saved.at(-1)!.draft_number).toBe('INV-0105');
});

test('a used number opens the field and offers the next free one with one tap', async ({page}) => {
  const {saved, book} = await open(page);
  await write(page);
  await expect(numberRow(page)).toContainText('INV-0105');
  await review(page);
  // Another device saves an invoice with the number that this page shows.
  book.unshift({...invoices(1)[0]!, id: 'dd000000-0000-4000-8000-000000000900', root: 'dd000000-0000-4000-8000-000000000900', number: 'INV-0105'});
  await save(page);
  const sheet = page.getByRole('dialog', {name: 'Invoice number'});
  await expect(sheet.getByRole('alert')).toHaveText('INV-0105 is already used. Choose another number.');
  await expect(field(page)).toHaveValue('INV-0105');
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await sheet.getByRole('button', {name: 'Use INV-0106'}).click();
  await expect(field(page)).toHaveValue('INV-0106');
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await done(page);
  await save(page);
  await expect(reviewPage(page).getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
  expect(saved.map(content => content.draft_number)).toEqual(['INV-0105', 'INV-0106']);
});

test('an invoice that goes out is saved first, so its number is taken', async ({page}) => {
  const {saved} = await open(page);
  await write(page);
  await review(page);
  await reviewPage(page).getByRole('button', {name: 'Send', exact: true}).click();
  await expect(page.getByRole('dialog', {name: /Send/})).toBeVisible();
  expect(saved.map(content => content.draft_number)).toEqual(['INV-0105']);
  await page.keyboard.press('Escape');
  // Nothing changed since, so it isn't saved again.
  await reviewPage(page).getByRole('button', {name: 'Send', exact: true}).click();
  await expect(page.getByRole('dialog', {name: /Send/})).toBeVisible();
  expect(saved).toHaveLength(1);
});

test('a copy gets a number of its own', async ({page}) => {
  await open(page);
  await page.goto('/#invoices');
  await page.getByRole('button', {name: 'More for invoice INV-0102'}).click();
  await page.getByRole('menuitem', {name: 'Duplicate'}).click();
  await expect(page.locator('.bill-to')).toContainText('Amihan Studio');
  await expect(numberRow(page)).toContainText('INV-0105');
});

test('an older invoice without a number gets one only when the person says so', async ({page}) => {
  const {saved} = await open(page, {kept: invoices(3, n => n === 2 ? {number: null} : {})});
  await page.goto('/#invoices');
  await page.getByRole('button', {name: /^Amihan Studio No number/}).click();
  await expect(numberRow(page)).toContainText('No number');
  await editLine(page, 1, {description: 'Website and shop'});
  await review(page);
  await save(page);
  await expect(reviewPage(page).getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
  expect(saved.at(-1)!.draft_number ?? null).toBeNull();
  await page.getByRole('banner').getByRole('button', {name: /^Back/}).click();
  await numberRow(page).click();
  await page.getByRole('button', {name: 'Add number INV-0104'}).click();
  await expect(field(page)).toHaveValue('INV-0104');
  await done(page);
  await expect(numberRow(page)).toContainText('INV-0104');
});

test('a Free account counts on this device, from one downloaded invoice to the next', async ({page}) => {
  await open(page, {paid: false, kept: []});
  await expect(numberRow(page)).toContainText('INV-0001');
  await write(page);
  await numberRow(page).click();
  await field(page).fill('NAI-019');
  await done(page);
  await review(page);
  await page.route('**/draft.pdf*', route => route.fulfill({contentType: 'application/pdf', body: '%PDF-1.7\n%%EOF'}));
  const file = page.waitForEvent('download');
  await reviewPage(page).getByRole('button', {name: 'Download PDF'}).click();
  await file;
  await page.keyboard.press('Escape');
  await page.goto('/#invoices');
  await expect(page.getByRole('button', {name: /^Haven Coffee NAI-019/})).toBeVisible();
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await page.getByRole('button', {name: 'Start new invoice'}).click();
  await expect(numberRow(page)).toContainText('NAI-020');
});

for (const [width, height] of [[320, 640], [1440, 900]] as const) test(`the number fits at ${width}`, async ({page}) => {
  await page.setViewportSize({width, height});
  await open(page);
  await numberRow(page).click();
  await field(page).fill('INVOICE-2026-DEPARTMENT-OF-DESIGN-000000105');
  expect(await noHorizontalOverflow(page)).toBe(true);
  await done(page);
  await expect(numberRow(page)).toContainText('INVOICE-2026');
  expect(await noHorizontalOverflow(page)).toBe(true);
});
