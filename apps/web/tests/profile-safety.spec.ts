import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/** The account's business details as the service keeps them, also when another device changes them. */
async function account(page: Page, profile: Record<string, unknown>) {
  const kept = {profile, failing: false};
  const {login} = await prepare(page, true);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => {
    if (kept.failing) return route.fulfill({status: 500, json: {message: 'Unavailable'}});
    if (route.request().method() === 'GET') return route.fulfill({json: [{profile: kept.profile}]});
    kept.profile = route.request().postDataJSON().profile;
    return route.fulfill({status: 201, json: []});
  });
  return {kept, login};
}

test('business details that don’t load are not asked for again, and nothing replaces them', async ({page}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', taxId: '000-111-222'});
  kept.failing = true;
  await login();
  await expect(page.getByLabel('Ask AI or create an invoice')).toBeVisible();
  await page.goto('/#settings/terms-policies');
  await expect(page.getByRole('alert')).toContainText('Your business details didn’t load.');
  await expect(page.getByLabel('Terms and policies on your invoices')).toHaveCount(0);
  await page.goto('/#welcome');
  await expect(page.getByRole('alert')).toContainText('Your business details didn’t load.');
  await expect(page.getByRole('heading', {name: 'How will you use Vayad?'})).toHaveCount(0);
  await page.goto('/#invoices/new');
  await expect(page.getByText('Your business details didn’t load, so they aren’t on this invoice yet.')).toBeVisible();
  kept.failing = false;
  await page.getByRole('button', {name: 'Load them again'}).click();
  await expect(page.getByText('Your business details didn’t load', {exact: false})).toHaveCount(0);
  await page.goto('/#welcome');
  await expect(page.getByLabel('Business name')).toHaveValue('Haven Coffee');
});

test('saving one thing keeps what another device changed meanwhile', async ({page}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', taxId: ''});
  await login();
  await page.goto('/#settings/terms-policies');
  await page.getByLabel('Terms and policies on your invoices').fill('Pay within 15 days.');
  kept.profile = {...kept.profile, taxId: '000-111-222', name: 'Haven Bakery'};
  await page.getByRole('button', {name: 'Save terms'}).click();
  await expect(page.getByText('Terms saved.')).toBeVisible();
  expect(kept.profile).toMatchObject({name: 'Haven Bakery', taxId: '000-111-222', policies: 'Pay within 15 days.'});
});

test('terms that couldn’t reach the account don’t pretend they did', async ({page}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', taxId: '000-111-222'});
  await login();
  await page.goto('/#settings/terms-policies');
  await page.getByLabel('Terms and policies on your invoices').fill('Pay within 15 days.');
  kept.failing = true;
  await page.getByRole('button', {name: 'Save terms'}).click();
  await expect(page.getByText('Saved on this device only.', {exact: false})).toBeVisible();
  kept.failing = false;
  await page.getByRole('button', {name: 'Save terms'}).click();
  await expect(page.getByText('Terms saved.')).toBeVisible();
  expect(kept.profile).toMatchObject({name: 'Haven Coffee', taxId: '000-111-222', policies: 'Pay within 15 days.'});
});

test('terms that only reached this device are still there after a reload, and reach the account then', async ({page}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', policies: 'Pay within 15 days.'});
  await login();
  await page.goto('/#settings/terms-policies');
  const terms = page.getByLabel('Terms and policies on your invoices');
  await terms.fill('Pay within 7 days.');
  kept.failing = true;
  await page.getByRole('button', {name: 'Save terms'}).click();
  await expect(page.getByText('Saved on this device only.', {exact: false})).toBeVisible();
  // Another device changes something else meanwhile.
  kept.profile = {...kept.profile, taxId: '000-111-222'};
  kept.failing = false;
  await page.reload();
  await expect(terms).toHaveValue('Pay within 7 days.');
  await expect.poll(() => kept.profile).toMatchObject({name: 'Haven Coffee', taxId: '000-111-222', policies: 'Pay within 7 days.'});
  // Once it is there, nothing waits anymore: a later change on another device is the newest.
  kept.profile = {...kept.profile, policies: 'Pay within 30 days.'};
  await page.reload();
  await expect(terms).toHaveValue('Pay within 30 days.');
});

test('a save that a reload cut off is sent the next time', async ({page}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', policies: 'Pay within 15 days.'});
  await login();
  await page.goto('/#settings/terms-policies');
  await page.getByLabel('Terms and policies on your invoices').fill('Pay within 7 days.');
  let cut = true;
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', async route => {
    if (!cut || route.request().method() !== 'POST') return route.fallback();
    await new Promise(done => setTimeout(done, 2000));
    return route.abort().catch(() => undefined);
  });
  const sending = page.waitForRequest(request => request.method() === 'POST' && request.url().includes('business_profiles'));
  await page.getByRole('button', {name: 'Save terms'}).click();
  await sending;
  cut = false;
  await page.reload();
  await expect.poll(() => kept.profile).toMatchObject({name: 'Haven Coffee', policies: 'Pay within 7 days.'});
});

test('a name saved in one tab is in the other one at once', async ({page, context}) => {
  const {kept, login} = await account(page, {use: 'business', name: 'Haven Coffee', taxId: ''});
  await login();
  await page.goto('/#invoices/new');
  await expect(page.locator('.editor-preview')).toBeAttached();
  const other = await context.newPage();
  await other.goto('/#settings/terms-policies');
  await other.getByLabel('Terms and policies on your invoices').fill('Pay within 15 days.');
  await other.getByRole('button', {name: 'Save terms'}).click();
  await expect(other.getByText('Terms saved.')).toBeVisible();
  await page.goto('/#settings/terms-policies');
  await expect(page.getByLabel('Terms and policies on your invoices')).toHaveValue('Pay within 15 days.');
  expect(kept.profile).toMatchObject({name: 'Haven Coffee', policies: 'Pay within 15 days.'});
});
