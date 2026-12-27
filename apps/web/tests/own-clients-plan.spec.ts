import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});
const clients = [{id: identity(21), name: 'Dirk', email: 'dirk@example.test'}, {id: identity(22), name: 'Haven Coffee', email: ''}, {id: identity(23), name: 'River Lane', email: ''}];

async function openPlan(page: Page, own: readonly {id: string; name: string}[] = clients) {
  const asked: string[] = [];
  const session = await prepare(page, true);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => {
    const query = new URL(route.request().url()).searchParams;
    asked.push(query.toString());
    return route.fulfill({json: query.get('workspace_id') === 'is.null' ? own.map(({id, name}) => ({id, name})) : []});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  return asked;
}

test('someone without a business chooses from their own clients', async ({page}) => {
  const asked = await openPlan(page);
  await page.goto('/#automation');
  const map = page.getByRole('group', {name: 'Reminder plan'}), dialog = page.getByRole('dialog');
  await expect(map.getByRole('button', {name: 'Unpaid invoices'})).toBeVisible();
  // Groups and folders belong to a business.
  await expect(map.getByRole('button', {name: 'Groups'})).toHaveCount(0);
  await map.getByRole('button', {name: 'Choose clients'}).click();
  for (const {name} of clients) await expect(dialog.getByLabel(name, {exact: true})).toBeVisible();
  await expect(dialog).not.toContainText('No clients');
  await expect(dialog).not.toContainText('group');
  await dialog.getByLabel('Dirk', {exact: true}).check();
  await dialog.getByLabel('River Lane', {exact: true}).check();
  await dialog.getByRole('button', {name: 'Save changes'}).click();
  await expect(map.getByRole('button', {name: 'Dirk'})).toBeVisible();
  await expect(map.getByRole('button', {name: 'River Lane'})).toBeVisible();
  expect(asked.every(query => query.includes('workspace_id=is.null'))).toBe(true);
  // The plan and the names are still there after a look at another page.
  await page.goto('/#templates');
  await page.goto('/#automation');
  await expect(map.getByRole('button', {name: 'Dirk'})).toBeVisible();
  await map.getByRole('button', {name: 'Unpaid invoices'}).click();
  await expect(dialog).toContainText('every unpaid invoice of the clients you choose');
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(dialog).toHaveCount(0);
});

test('an empty client list says what to do, and all clients can be chosen', async ({page}) => {
  await openPlan(page, []);
  await page.goto('/#automation');
  const map = page.getByRole('group', {name: 'Reminder plan'}), dialog = page.getByRole('dialog');
  await map.getByRole('button', {name: 'All clients'}).click();
  await expect(dialog.getByLabel('All my clients', {exact: true})).toBeChecked();
  await dialog.getByLabel('All my clients', {exact: true}).uncheck();
  await expect(dialog).toContainText('You have no clients yet.');
  await dialog.getByRole('link', {name: 'Add your first client'}).click();
  await expect(page.getByRole('heading', {name: 'Clients', exact: true})).toBeVisible();
});

test('a visitor is told to sign in', async ({page}) => {
  await page.goto('http://127.0.0.1:4173/#automation');
  await page.getByRole('group', {name: 'Reminder plan'}).getByRole('button', {name: 'Choose clients'}).click();
  await expect(page.getByRole('dialog')).toContainText('Sign in to choose from your own clients.');
});

test('Start reminders with nobody chosen keeps asking for a client', async ({page}) => {
  await openPlan(page);
  await page.goto('/#automation');
  await page.locator('main').getByRole('button', {name: 'Start reminders', exact: true}).click();
  const sheet = page.getByRole('dialog', {name: 'Choose clients'});
  await sheet.getByRole('button', {name: 'Continue'}).click();
  // The sheet stays, so nobody can believe that reminders are running.
  await expect(sheet.getByRole('alert')).toHaveText('Choose at least one client.');
  await sheet.getByLabel('Dirk', {exact: true}).check();
  await expect(sheet.getByRole('alert')).toHaveCount(0);
  await sheet.getByRole('button', {name: 'Continue'}).click();
  await expect(sheet).toHaveCount(0);
  // The next sheet shows the invoices before anything starts.
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('group', {name: 'Reminder plan'}).getByRole('button', {name: 'Dirk'})).toBeVisible();
});
