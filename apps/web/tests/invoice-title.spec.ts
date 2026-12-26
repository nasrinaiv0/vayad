import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {answerSender, editLine, noHorizontalOverflow, reviewPage, setDetails} from './helpers';
import {invoices, keepBook, type Kept} from './invoiceBook';
import {identity, prepare} from './sessionFixture';

async function open(page: Page, {kept = invoices(4), paid = true}: {kept?: Kept[]; paid?: boolean} = {}) {
  const session = await prepare(page, paid, 'Dirk');
  const book = await keepBook(page, kept);
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toBeVisible();
  return {...session, ...book};
}
const titleRow = (page: Page) => page.getByRole('button', {name: /^Title/});
const sheet = (page: Page) => page.getByRole('dialog', {name: 'Title', exact: true});
const done = (page: Page) => sheet(page).getByRole('button', {name: 'Done'}).click();
async function save(page: Page) {
  await setDetails(page, {client: 'Haven Coffee'});
  await editLine(page, 1, {description: 'Website', unit_price: '900.00'});
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  await reviewPage(page).getByRole('button', {name: /^Save/}).click();
  await expect(reviewPage(page).getByRole('button', {name: 'Saved', exact: true})).toBeVisible();
}

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

test('an invoice carries the chosen title, and the next new one starts with it', async ({page}) => {
  const {saved} = await open(page);
  await expect(titleRow(page)).toContainText('Invoice');
  await titleRow(page).click();
  await expect(sheet(page).getByRole('button', {name: 'Invoice', exact: true})).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).getByText('Some countries require certain words on an invoice.')).toBeVisible();
  await sheet(page).getByRole('button', {name: 'Tax invoice'}).click();
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await done(page);
  await expect(titleRow(page)).toBeFocused();
  await expect(titleRow(page)).toContainText('Tax invoice');
  await save(page);
  await expect(reviewPage(page).getByText('Tax invoice', {exact: true}).first()).toBeVisible();
  expect(saved[0]!.document_title).toBe('Tax invoice');

  await page.goto('/#invoices');
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await expect(titleRow(page)).toContainText('Tax invoice');
  // An untouched new invoice is nothing to continue, whatever it is called.
  await page.goto('/#invoices');
  await expect(page.getByRole('button', {name: /Continue your invoice/})).toHaveCount(0);
});

test('own words are printed as they were typed, up to 40 characters', async ({page}) => {
  const {saved} = await open(page);
  await titleRow(page).click();
  await sheet(page).getByRole('button', {name: 'Your own words'}).click();
  const field = sheet(page).getByLabel('Your own words');
  await expect(field).toBeFocused();
  await field.pressSequentially('Statement of ');
  await expect(field).toHaveValue('Statement of ');
  await field.pressSequentially('account for services in December and more');
  await expect(field).toHaveValue('Statement of account for services in Dec');
  await done(page);
  await expect(titleRow(page)).toContainText('Statement of account for services in Dec');
  await titleRow(page).click();
  await expect(field).toHaveValue('Statement of account for services in Dec');
  await field.fill('Rechnung ');
  await done(page);
  await save(page);
  expect(saved[0]!.document_title).toBe('Rechnung');
});

test('no words of one’s own means the usual title', async ({page}) => {
  const {saved} = await open(page);
  await titleRow(page).click();
  await sheet(page).getByRole('button', {name: 'Billing statement'}).click();
  await sheet(page).getByRole('button', {name: 'Your own words'}).click();
  await done(page);
  await expect(titleRow(page)).toContainText('Invoice');
  await save(page);
  expect(saved[0]).not.toHaveProperty('document_title');
});

test('a saved invoice keeps its own title when the usual one changes', async ({page}) => {
  await open(page, {kept: invoices(1, () => ({title: 'Billing statement'}))});
  await page.goto('/#settings/invoice-defaults');
  const block = page.locator('#sec-title');
  await block.getByRole('button', {name: 'Tax invoice'}).click();
  await page.goto('/#invoices');
  await page.getByRole('button', {name: /^Haven Coffee INV-0101/}).click();
  await expect(titleRow(page)).toContainText('Billing statement');
  await page.goto('/#invoices');
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await expect(titleRow(page)).toContainText('Tax invoice');
});

test('Settings holds the same choice, for this account only', async ({page}) => {
  await open(page, {paid: false, kept: []});
  await page.goto('/#settings/invoice-defaults');
  const block = page.locator('#sec-title');
  await block.getByRole('button', {name: 'Your own words'}).click();
  await block.getByLabel('Your own words').fill('Factura');
  await page.goto('/#invoices/new');
  await expect(titleRow(page)).toContainText('Factura');
  expect(await page.evaluate(id => localStorage.getItem('vayad.invoice-title.' + id), identity(1))).toBe('Factura');
  await page.goto('/#settings/invoice-defaults');
  await expect(block.getByLabel('Your own words')).toHaveValue('Factura');
  await block.getByRole('button', {name: 'Invoice', exact: true}).click();
  await page.goto('/#invoices/new');
  await expect(titleRow(page)).toContainText('Invoice');
});

for (const [width, height] of [[320, 640], [1440, 900]] as const) test(`the title choices fit at ${width}`, async ({page}) => {
  await page.setViewportSize({width, height});
  await open(page);
  await titleRow(page).click();
  await sheet(page).getByRole('button', {name: 'Your own words'}).click();
  await sheet(page).getByLabel('Your own words').fill('WWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWWW');
  expect(await noHorizontalOverflow(page)).toBe(true);
  await done(page);
  expect(await noHorizontalOverflow(page)).toBe(true);
});
