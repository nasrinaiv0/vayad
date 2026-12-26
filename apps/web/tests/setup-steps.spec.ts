import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const next = (page: Page) => page.getByRole('button', {name: 'Continue', exact: true}).click();
const step = (page: Page, name: string) => expect(page.locator('.onboarding')).toHaveAttribute('data-step', name);

async function newcomer(page: Page, premium: boolean) {
  const saved: Record<string, unknown>[] = [];
  const {login} = await prepare(page, premium);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: saved.length ? [{profile: saved.at(-1)}] : []});
    saved.push(route.request().postDataJSON().profile);
    return route.fulfill({status: 201, json: []});
  });
  await login();
  await expect(page.locator('.onboarding')).toBeVisible();
  return saved;
}

test('the setup of a business goes back one step at a time, survives a reload and ends in a new invoice', async ({page}) => {
  const saved = await newcomer(page, true);
  await page.getByRole('radio', {name: /For a business/}).click();
  await next(page);
  await page.getByLabel('Business name').fill('Haven Coffee');
  await page.getByRole('button', {name: 'Use name'}).click();
  await next(page);
  await page.getByLabel('Contact number').fill('000 000');
  await next(page);
  await step(page, 'payment');
  await page.goBack();
  await step(page, 'contact');
  await page.goBack();
  await step(page, 'identity');
  await expect(page.getByLabel('Business name')).toHaveValue('Haven Coffee');
  await page.goForward();
  await step(page, 'contact');
  await page.reload();
  await step(page, 'contact');
  await expect(page.getByLabel('Contact number')).toHaveValue('000 000');
  await page.getByRole('button', {name: 'Back', exact: true}).click();
  await expect(page.getByLabel('Business name')).toHaveValue('Haven Coffee');
  await next(page);
  await next(page);
  await next(page);
  await page.getByRole('button', {name: 'Use this design'}).click();
  await step(page, 'done');
  expect(saved.at(-1)).toMatchObject({name: 'Haven Coffee', phone: '000 000'});
  await page.getByRole('button', {name: 'Start invoicing'}).click();
  await expect(page.getByRole('heading', {name: 'New invoice', level: 1})).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage).filter(key => key.startsWith('vayad.unsaved.')))).toEqual([]);
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
});

test('the setup without a plan keeps its steps and answers too', async ({page}) => {
  await newcomer(page, false);
  await page.getByLabel('Your name').fill('River Lane');
  await next(page);
  await page.getByRole('combobox', {name: 'Currency', exact: true}).selectOption('JPY');
  await page.reload();
  await step(page, 'invoice');
  await expect(page.getByRole('combobox', {name: 'Currency', exact: true})).toHaveValue('JPY');
  await page.goBack();
  await expect(page.getByLabel('Your name')).toHaveValue('River Lane');
  await next(page);
  await page.getByRole('button', {name: 'Finish setup'}).click();
  await page.getByRole('button', {name: 'Start invoicing'}).click();
  await expect(page.getByRole('button', {name: /^Dates and currency/})).toContainText('JPY');
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
});

test('changing the details later ends where it was opened, not in a new invoice', async ({page}) => {
  const saved = await newcomer(page, true);
  saved.push({use: 'business', name: 'Haven Coffee'});
  await page.goto('/#home');
  await page.reload();
  await page.getByRole('button', {name: 'Settings', exact: true}).click();
  await page.getByRole('button', {name: /Business details & invoice design/}).click();
  await page.getByLabel('Business name').fill('Haven Bakery');
  await next(page);
  await next(page);
  await next(page);
  await page.getByRole('button', {name: 'Use this design'}).click();
  await page.getByRole('button', {name: 'Done', exact: true}).click();
  await expect(page).toHaveURL(/#settings$/);
  expect(saved.at(-1)).toMatchObject({name: 'Haven Bakery'});
});
