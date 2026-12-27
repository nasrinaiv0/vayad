import {expect, test, type Page} from '@playwright/test';
import {setDetails} from './helpers';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const key = 'vayad.draft.' + identity(1);
const kept = (page: Page) => page.evaluate(name => localStorage.getItem(name) ?? '', key);
const billTo = (page: Page) => page.locator('.bill-to');

async function editor(page: Page) {
  const {login} = await prepare(page, false);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await setDetails(page, {client: 'Haven Coffee'});
  await expect.poll(() => kept(page)).toContain('Haven Coffee');
}

test('an invoice that is open in two tabs is the same in both, and neither overwrites the other', async ({page, context}) => {
  await editor(page);
  const other = await context.newPage();
  await other.goto('/#home');
  await other.getByText('Skip for now').click();
  await other.goto('/#invoices/new');
  await setDetails(other, {client: 'Northline Supply'});
  await expect(billTo(page)).toContainText('Northline Supply');
  await setDetails(page, {currency: 'USD'});
  await expect.poll(() => kept(page)).toContain('USD');
  expect(await kept(page)).toContain('Northline Supply');
  await expect(other.getByRole('button', {name: /^Dates and currency/})).toContainText('USD');
});

test('when both tabs changed the invoice, the person says which one stays', async ({page}) => {
  await editor(page);
  /** The other tab's change arrives while this one still has words that aren't stored. */
  const both = async (theirs: string, mine: string) => {
    await page.evaluate(([name, client]) => {
      const now = JSON.parse(localStorage.getItem(name!)!);
      localStorage.setItem(name!, JSON.stringify({...now, clientName: client, snapshot: {...now.snapshot, customer: {...now.snapshot?.customer, name: client}}}));
    }, [key, theirs]);
    await setDetails(page, {client: mine});
  };
  const ask = page.getByRole('dialog', {name: 'Changed in another tab'});
  await both('Northline Supply', 'Horizon Studio');
  await expect(ask).toBeVisible();
  expect(await kept(page)).toContain('Northline Supply');
  await ask.getByRole('button', {name: 'Use the other one'}).click();
  await expect(billTo(page)).toContainText('Northline Supply');
  await both('Haven Bakery', 'River Lane');
  await ask.getByRole('button', {name: 'Keep this one'}).click();
  await expect(billTo(page)).toContainText('River Lane');
  await expect.poll(() => kept(page)).toContain('River Lane');
});
