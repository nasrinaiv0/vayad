import {expect, test, type Page} from '@playwright/test';
import {noHorizontalOverflow, setClient} from './helpers';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

async function editor(page: Page, profile: Record<string, unknown>) {
  const {login} = await prepare(page, true);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => route.fulfill({json: [{profile}]}));
  await login();
  await expect(page.getByRole('banner')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.getByRole('heading', {name: 'New invoice', level: 1})).toBeVisible();
}
const review = (page: Page) => page.getByRole('button', {name: /^Review/}).click();

test('Review says what is missing, goes there, and sends nothing that was never written', async ({page}) => {
  await editor(page, {use: 'business', name: 'Haven Coffee'});
  await review(page);
  const missing = page.getByRole('region', {name: 'Still missing'}), send = page.getByRole('button', {name: 'Send', exact: true});
  await expect(missing.getByRole('listitem')).toHaveCount(2);
  await expect(send).toBeDisabled();
  await page.getByRole('button', {name: 'More for this invoice'}).click();
  await expect(page.getByRole('menuitem', {name: 'Print'})).toHaveCount(0);
  await expect(page.getByRole('menuitem', {name: 'Save or share the PDF'})).toHaveCount(0);
  await page.keyboard.press('Escape');

  await missing.getByRole('button', {name: /^Choose a client/}).click();
  const billTo = page.getByRole('dialog', {name: 'Bill to'});
  await billTo.getByRole('searchbox').fill('Northline Supply');
  await billTo.getByRole('searchbox').press('Enter');
  await billTo.getByRole('button', {name: 'Done'}).click();
  await review(page);
  await expect(missing.getByRole('listitem')).toHaveCount(1);
  await missing.getByRole('button', {name: /^Add an item/}).click();
  const item = page.getByRole('dialog', {name: 'Line item 1'});
  await item.getByLabel('Description 1').fill('Website');
  await item.getByRole('button', {name: 'Done', exact: true}).click();
  await review(page);
  // Something for nothing can go out, and the missing price is still said.
  await expect(send).toBeEnabled();
  expect(await noHorizontalOverflow(page)).toBe(true);
  await missing.getByRole('button', {name: /^Add a price/}).click();
  await item.getByLabel('Unit price 1').fill('1500');
  await item.getByRole('button', {name: 'Done', exact: true}).click();
  await review(page);
  await expect(send).toBeEnabled();
  await expect(missing).toHaveCount(0);
});

test('the page says who it is from before a client is chosen', async ({page}) => {
  await editor(page, {use: 'business', name: 'Haven Coffee'});
  await page.setViewportSize({width: 1280, height: 900});
  const paper = page.getByRole('complementary', {name: 'Live preview'}).locator('article');
  await expect(paper).toContainText('Haven Coffee');
  await expect(paper).not.toContainText('Your business');
  await setClient(page, 'Northline Supply');
  await expect(paper).toContainText('Haven Coffee');
});

test('on a narrow phone the line that says what is missing is read whole', async ({page}) => {
  await page.setViewportSize({width: 320, height: 568});
  await editor(page, {use: 'business', name: 'Haven Coffee'});
  await review(page);
  const hints = page.getByRole('region', {name: 'Still missing'}).locator('small');
  await expect(hints).toHaveCount(2);
  for (const hint of await hints.all()) expect(await hint.evaluate(node => node.scrollWidth <= node.clientWidth), await hint.innerText()).toBe(true);
  expect(await noHorizontalOverflow(page)).toBe(true);
});
