import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

/** What the Android app asks when someone presses Back or swipes from the edge. */
const back = (page: Page) => page.evaluate(() => window.vayadBack!());

test.use({viewport: {width: 390, height: 844}});

test('the phone Back closes a menu, then a sheet, then the page, and only then leaves the app', async ({page}) => {
  await page.goto('/#home');
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients', exact: true}).click();
  await page.getByRole('listitem').filter({hasText: 'River Lane'}).or(page.locator('.row-item')).first().getByRole('button').first().click();
  await expect(page.getByRole('banner').getByRole('button', {name: 'Back to clients'})).toBeVisible();

  const plus = page.getByRole('button', {name: 'Create', exact: true});
  await plus.click();
  await expect(page.getByRole('menu', {name: 'Create'})).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page.getByRole('menu', {name: 'Create'})).toBeHidden();
  await expect(plus).toBeFocused();
  await expect(page).toHaveURL(/#clients\/.+/);

  expect(await back(page)).toBe(true);
  await expect(page).toHaveURL(/#clients$/);

  await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
  const search = page.getByRole('dialog', {name: 'Search'});
  await expect(search).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(search).toBeHidden();
  await expect(page).toHaveURL(/#clients$/);

  expect(await back(page)).toBe(true);
  await expect(page).toHaveURL(/#home$/);
  expect(await back(page)).toBe(false);
  await expect(page.getByRole('heading', {level: 1, name: 'Home'})).toBeVisible();
});

test('two quick presses of Back close the search and then leave the page', async ({page}) => {
  await page.goto('/#clients');
  await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
  await expect(page.getByRole('dialog', {name: 'Search'})).toBeVisible();
  expect(await page.evaluate(() => [window.vayadBack!(), window.vayadBack!()])).toEqual([true, true]);
  await expect(page.getByRole('dialog', {name: 'Search'})).toBeHidden();
  await expect(page).toHaveURL(/#home$/);
});

test('the phone Back leaves a panel, then Settings, and closes the assistant', async ({page}) => {
  await page.goto('/#invoices');
  await page.getByRole('banner').getByRole('button', {name: 'Settings', exact: true}).click();
  await expect(page).toHaveURL(/#settings$/);
  await page.evaluate(() => { location.hash = '#settings/appearance'; });
  await expect(page.getByRole('heading', {name: 'Appearance'}).first()).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page).toHaveURL(/#settings$/);
  expect(await back(page)).toBe(true);
  await expect(page).toHaveURL(/#invoices$/);
  await page.getByLabel('Ask AI or create an invoice').fill('Hello');
  await page.getByRole('button', {name: 'Send', exact: true}).click();
  const chat = page.locator('dialog[open]');
  await expect(chat).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(chat).toBeHidden();
  await expect(page).toHaveURL(/#invoices$/);
});

test('the phone Back never closes a sheet that is saving', async ({browser}) => {
  const page = await browser.newPage({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
  const session = await prepare(page, true);
  let answer = () => {};
  const held = new Promise<void>(done => { answer = done; });
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', async route => {
    if (route.request().method() === 'POST') { await held; await route.fulfill({status: 500, json: {message: 'refused'}}); return; }
    await route.fulfill({json: []});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  await page.getByRole('button', {name: 'Create', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Add client'}).click();
  const form = page.getByRole('dialog', {name: 'Add client'});
  await form.getByLabel('Client name').fill('River Lane Studio');
  await form.getByRole('button', {name: 'Save client'}).click();
  await expect(form.getByRole('button', {name: 'Saving…'})).toBeDisabled();
  expect(await back(page)).toBe(true);
  await expect(form).toBeVisible();
  answer();
  await expect(form.getByRole('alert')).toBeVisible();
  await expect(form.getByLabel('Client name')).toHaveValue('River Lane Studio');
  expect(await back(page)).toBe(true);
  await expect(form).toBeHidden();
  await page.close();
});

test('before sign-in the phone Back returns to the start page, then leaves the app', async ({browser}) => {
  const page = await browser.newPage({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});
  await prepare(page);
  await expect(page.getByLabel('Email address')).toBeVisible();
  expect(await back(page)).toBe(true);
  await expect(page).toHaveURL(/#start$/);
  expect(await back(page)).toBe(false);
  await page.close();
});
