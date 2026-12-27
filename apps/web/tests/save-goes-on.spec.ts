import {expect, test, type Page} from '@playwright/test';
import {answerSender, backToEditor, editLine, reviewPage, setDetails} from './helpers';
import {invoices, keepBook} from './invoiceBook';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/** An invoice whose save is on its way. The service has it already, and `answer` lets it say so. */
async function saving(page: Page, fails = false) {
  const session = await prepare(page, true, 'Dirk'), book = await keepBook(page, invoices(1));
  await session.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await setDetails(page, {client: 'Haven Coffee'});
  await editLine(page, 1, {description: 'Website', unit_price: '900.00'});
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  await expect(reviewPage(page)).toBeVisible();
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  book.wait(held);
  book.fail(fails);
  await save(page).click();
  await expect.poll(() => fails ? book.saved.length : book.book.length - 1).toBe(1);
  return {...book, answer: () => { book.wait(null); answer(); }};
}
const save = (page: Page) => reviewPage(page).getByRole('button', {name: 'Save', exact: true});
const title = (page: Page, name: string) => page.getByRole('heading', {name, level: 1});

test('a save goes on after Back, and the invoice is then the saved one', async ({page}) => {
  const {answer, saved} = await saving(page);
  await backToEditor(page);
  await expect(title(page, 'New invoice')).toBeVisible();
  answer();
  await expect(page.getByRole('status').filter({hasText: 'Invoice saved'})).toBeVisible();
  await expect(title(page, 'Saved invoice')).toBeVisible();
  await page.goto('/#home');
  await expect(page.getByRole('button', {name: /New invoice/}).first()).toBeVisible();
  await expect(page.getByText('Continue your invoice')).toHaveCount(0);
  expect(saved).toHaveLength(1);
});

test('what is typed while a save is on its way becomes a change to that invoice', async ({page}) => {
  const {answer, saved, book} = await saving(page);
  await backToEditor(page);
  await editLine(page, 1, {unit_price: '950.00'});
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  // The next save waits for this one.
  await expect(reviewPage(page).getByText('Saving…')).toBeVisible();
  await expect(save(page)).toBeDisabled();
  answer();
  await save(page).click();
  await expect(reviewPage(page).getByText('Invoice saved.')).toBeVisible();
  expect(saved).toHaveLength(2);
  expect(saved[1]!.previous_draft_id).toBeTruthy();
  expect(saved[1]!.draft_number).toBe(saved[0]!.draft_number);
  expect(book.map(kept => kept.total)).toEqual(['950.00', '100.00']);
});

test('a save that ends late leaves another invoice alone', async ({page}) => {
  const {answer} = await saving(page);
  await page.goto('/#invoices');
  await page.locator('main').getByRole('button', {name: 'New invoice'}).click();
  await page.getByRole('button', {name: 'Start new invoice'}).click();
  await expect(page.locator('.bill-to')).toContainText('Choose a client');
  answer();
  await expect(page.getByRole('status').filter({hasText: 'Invoice saved'})).toBeVisible();
  await expect(title(page, 'New invoice')).toBeVisible();
  await expect(page.locator('.bill-to')).toContainText('Choose a client');
});

test('a save that fails after Back says so, and the invoice stays to be continued', async ({page}) => {
  const {answer} = await saving(page, true);
  await page.goto('/#home');
  answer();
  await expect(page.getByRole('alert').filter({hasText: 'Your invoices can’t be reached right now.'})).toBeVisible();
  await page.goto('/#invoices');
  await expect(page.getByText('Continue your invoice')).toBeVisible();
});

test('an invoice whose save was cut off by a reload opens as the saved one', async ({page}) => {
  const {answer, saved} = await saving(page);
  await page.reload();
  answer();
  await expect(reviewPage(page)).toBeVisible();
  await backToEditor(page);
  await expect(title(page, 'Saved invoice')).toBeVisible();
  await page.goto('/#home');
  await expect(page.getByText('Continue your invoice')).toHaveCount(0);
  expect(saved).toHaveLength(1);
});

test('a late answer about a save that was cut off leaves a newer save alone', async ({page}) => {
  const {answer, saved, book, wait} = await saving(page);
  const ask = page.waitForRequest(request => request.method() === 'GET' && request.url().includes('/personal/drafts/'));
  let late = () => {};
  wait(new Promise<void>(done => { late = done; }));
  await page.reload();
  await ask;
  answer();
  await expect(reviewPage(page)).toBeVisible();
  await backToEditor(page);
  const change = async (unit_price: string) => {
    await editLine(page, 1, {unit_price});
    await page.getByRole('button', {name: 'Review', exact: true}).click();
    await save(page).click();
    await expect(reviewPage(page).getByText('Invoice saved.')).toBeVisible();
  };
  await change('950.00');
  const newer = book[0]!.id;
  late();
  await backToEditor(page);
  await change('975.00');
  expect(saved.at(-1)!.previous_draft_id).toBe(newer);
  expect(book.map(kept => kept.total)).toEqual(['975.00', '100.00']);
});
