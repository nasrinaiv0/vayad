import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const RIVER = 'cc000000-0000-4000-8000-000000000001';
const KAPE = 'cc000000-0000-4000-8000-000000000003';
const people = [{id: RIVER, name: 'River Lane Studio', email: 'accounts@riverlane.example'}, {id: KAPE, name: 'Kape Norte', email: 'hello@kapenorte.example'}];

async function openSearch(page: Page) {
  await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
  return page.getByRole('dialog', {name: 'Search'});
}

test('a Free account finds its own clients by name or email, before anything else', async ({page}) => {
  const {login, requests} = await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), ['vayad.contacts.' + identity(1), JSON.stringify(people)]);
  const asked = requests.length;
  const search = await openSearch(page);
  const field = search.getByRole('searchbox', {name: 'Search Vayad'});
  await expect(field).toHaveAttribute('placeholder', 'Search clients and settings…');
  await field.fill('kapenorte.ex');
  await expect(search.getByRole('region', {name: 'Clients'}).getByRole('button')).toHaveText(/Kape Norte/);
  await field.fill('river');
  await expect(search.getByRole('button', {name: /River Lane Studio/})).toBeVisible();
  await expect(search.getByRole('region').first()).toHaveAccessibleName('Clients');
  expect(requests.length).toBe(asked);
  await field.press('Enter');
  await expect(page).toHaveURL(new RegExp('#clients/' + RIVER));
  await expect(page.getByRole('heading', {level: 1, name: 'River Lane Studio'})).toBeVisible();
});

test('a Premium account searches its saved clients, and a failed search can be tried again', async ({page}) => {
  const {login} = await prepare(page, true);
  const asked: string[] = [];
  let fail = true;
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', async route => {
    const params = new URL(route.request().url()).searchParams;
    const name = params.get('name'), email = params.get('email');
    if (!name && !email) return route.fulfill({json: people});
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    asked.push((name ?? email)!);
    if (fail) return route.fulfill({status: 500, json: {message: 'Unavailable'}});
    return route.fulfill({json: name ? [people[0]] : []});
  });
  await login();
  await page.getByText('Skip for now').click();
  const search = await openSearch(page);
  const field = search.getByRole('searchbox', {name: 'Search Vayad'});
  await field.pressSequentially('100%_river');
  await expect(search.getByRole('alert')).toContainText('couldn’t be searched');
  // One search once the typing stops, with the special characters taken as plain text.
  expect(asked).toEqual(['ilike.%100\\%\\_river%', 'ilike.%100\\%\\_river%']);
  fail = false;
  await search.getByRole('button', {name: 'Try again'}).click();
  await expect(search.getByRole('region', {name: 'Clients'}).getByRole('button')).toHaveText(/River Lane Studio/);
  await search.getByRole('button', {name: 'Clear search vayad'}).click();
  await expect(field).toHaveValue('');
  await expect(search.getByRole('region', {name: 'Clients'})).toHaveCount(0);
});
