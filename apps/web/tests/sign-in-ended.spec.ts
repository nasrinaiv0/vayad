import {expect, test, type Page} from '@playwright/test';
import {setDetails} from './helpers';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const COOKIE = 'sb-vayad-fixture-auth-token';
const kept = (page: Page) => page.evaluate(id => Object.keys(localStorage).filter(key => key.endsWith(id)).length, identity(1));
const form = (page: Page) => page.getByLabel('Email address');

async function write(page: Page) {
  const session = await prepare(page);
  await session.login();
  await page.getByText('Skip for now').click();
  // Skipping setup may traverse browser history. Follow the visible Home action once that finishes.
  await page.getByRole('button', {name: 'New invoice', exact: true}).click();
  await setDetails(page, {client: 'Haven Coffee'});
  await expect.poll(() => page.evaluate(id => localStorage.getItem('vayad.draft.' + id), identity(1))).toContain('Haven Coffee');
  return session;
}
/** The saved sign-in as it is after an hour away, with a service that no longer renews it. */
async function endIt(page: Page) {
  await page.context().route('**/auth/v1/token*', route => route.fulfill({status: 400, json: {code: 'refresh_token_not_found', message: 'Invalid Refresh Token'}}));
  const context = page.context(), parts = (await context.cookies()).filter(({name}) => name === COOKIE || name.startsWith(COOKIE + '.')).sort((a, b) => a.name.localeCompare(b.name));
  const session = JSON.parse(Buffer.from(decodeURIComponent(parts.map(part => part.value).join('')).replace('base64-', ''), 'base64url').toString());
  await context.clearCookies({name: new RegExp('^' + COOKIE)});
  await context.addCookies([{name: COOKIE, url: 'http://127.0.0.1:4174', value: 'base64-' + Buffer.from(JSON.stringify({...session, expires_at: 1, expires_in: 0})).toString('base64url')}]);
}

test('a sign-in that ends by itself locks the invoice and gives it back to the same person', async ({page}) => {
  const session = await write(page);
  await endIt(page);
  await page.reload();
  await expect(form(page)).toBeEditable();
  await expect(page.getByRole('alert')).toHaveText('Your sign-in ended. Sign in again to go on with your invoice.');
  await expect(page.locator('.bill-to,.app-header')).toHaveCount(0);
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to,.app-header')).toHaveCount(0);
  await expect(form(page)).toBeEditable();
  await session.login();
  await expect(page.locator('.app-header')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
});

test('a Premium sign-in cannot replace locked work while the page stays open', async ({page}) => {
  const session = await write(page);
  await endIt(page);
  await page.evaluate(async client => { const {workspace} = await import(client); await workspace.auth.refreshSession(); }, '/apps/web/src/utils/supabase/client.ts');
  await expect(page.getByRole('alert')).toHaveText('Your sign-in ended. Sign in again to go on with your invoice.');
  expect(await kept(page)).toBeGreaterThan(0);
  session.setPaid(true);
  await session.login(2);
  await expect(page.getByRole('heading', {name:'Work locked'})).toBeVisible();
  await expect(page.locator('.bill-to,.app-header')).toHaveCount(0);
  expect(await kept(page)).toBeGreaterThan(0);
  await page.getByRole('button', {name:'Use another account'}).click();
  await session.login(1);
  await expect(page.locator('.app-header')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
});

test('signing in with the wrong address doesn’t cost the invoice when this device has no place for that account', async ({page}) => {
  const session = await write(page);
  await endIt(page);
  await page.reload();
  await expect(form(page)).toBeEditable();
  await page.context().unroute('**/auth/v1/token*');
  await session.login(2);
  await expect(page.getByRole('heading', {name: 'Device limit reached'})).toBeVisible();
  expect(await kept(page)).toBeGreaterThan(0);
  // That account left nothing here, so going back asks nothing and takes nothing.
  await page.getByRole('button', {name: 'Use another account'}).click();
  await expect(form(page)).toBeEditable();
  await expect(page.getByRole('alert')).toHaveText('Your sign-in ended. Sign in again to go on with your invoice.');
  await session.login(1);
  await expect(page.locator('.app-header')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
});

async function deny(page: Page) {
  await page.route('**/api/v1/draft/invoice-totals', route => route.fulfill({status: 401, json: {detail: 'Sign in again'}}));
  await page.getByRole('button', {name: 'Add line item'}).click();
  await expect(page.getByRole('alert')).toContainText('Sign in again to go on.');
  await expect(page.locator('.bill-to,.app-header,[role=dialog]')).toHaveCount(0);
  await page.unroute('**/api/v1/draft/invoice-totals');
}

for (const problem of ['plan unavailable', 'session_not_found', 'user_not_found']) {
  test('a second account leaves the locked invoice and its spot intact after ' + problem, async ({page}) => {
    const session = await write(page);
    const slots = () => page.evaluate(() => localStorage.getItem('vayad.accountSlots.v1'));
    const before = await slots();
    await endIt(page);
    await page.reload();
    await expect(form(page)).toBeEditable();
    const plan = problem === 'plan unavailable';
    const path = plan ? '**/api/v1/capabilities' : '**/auth/v1/user';
    await page.route(path, route => route.fulfill({status: plan ? 503 : 403, json: {error_code: problem, msg: problem}}));
    await session.login(2);
    if (plan) {
      await page.getByRole('button', {name: 'Log out', exact: true}).click();
      await page.getByRole('button', {name: 'Log out and clear'}).click();
    }
    await expect(form(page)).toBeEditable();
    expect(await slots()).toBe(before);
    expect(await kept(page)).toBeGreaterThan(0);
    await page.unroute(path);
    await session.login(1);
    await expect(page.locator('.app-header')).toBeVisible();
    await page.goto('/#invoices/new');
    await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
  });
}

test('a sign-in the service refuses is renewed without losing the invoice', async ({page}) => {
  const session = await write(page);
  await deny(page);
  await page.getByRole('button', {name: 'Sign in again'}).click();
  await expect(form(page)).toBeEditable();
  await session.login();
  await expect(page.locator('.app-header')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.locator('.bill-to')).toContainText('Haven Coffee');
});

test('the change that was being typed when the service refused is kept too', async ({page}) => {
  const session = await write(page);
  await page.route('**/api/v1/draft/invoice-totals', route => route.fulfill({status: 401, json: {detail: 'Sign in again'}}));
  await page.getByRole('button', {name: /^Edit line 1:/}).click();
  await page.getByRole('dialog', {name: 'Line item 1'}).getByLabel('Description 1').fill('Website');
  await expect(page.getByRole('alert')).toContainText('Sign in again to go on.');
  expect(await page.evaluate(id => localStorage.getItem('vayad.draft.' + id), identity(1))).toContain('Website');
  await page.unroute('**/api/v1/draft/invoice-totals');
  await page.getByRole('button', {name: 'Sign in again'}).click();
  await session.login();
  await expect(page.locator('.app-header')).toBeVisible();
  await page.goto('/#invoices/new');
  await expect(page.getByRole('button', {name: /^Edit line 1:/})).toContainText('Website');
});

test('logging out there says what goes, and it goes', async ({page}) => {
  await write(page);
  await deny(page);
  await expect(page.getByText('Logging out clears this account’s invoice, contacts, logo and profile on this device.')).toBeVisible();
  await page.getByRole('button', {name: 'Log out'}).click();
  await expect(form(page)).toBeEditable();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await kept(page)).toBe(0);
});

test('a plan that can’t be checked doesn’t cost the invoice', async ({page}) => {
  await write(page);
  await page.context().unroute('**/api/v1/capabilities');
  await page.context().route('**/api/v1/capabilities', route => route.fulfill({status: 503, json: {detail: 'Unavailable'}}));
  await page.reload();
  // Trying again is the way on. Leaving is a question first, because only this device has the invoice.
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
  await page.getByRole('button', {name: 'Log out'}).click();
  await page.getByRole('dialog', {name: 'Log out and clear device data?'}).getByRole('button', {name: 'Cancel'}).click();
  expect(await kept(page)).toBeGreaterThan(0);
});
