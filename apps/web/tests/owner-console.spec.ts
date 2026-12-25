import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/* The database is the authority and has its own tests (supabase/tests/owner-console.sql). These check
   who is asked, what is sent, and that the page shows only stored results. */

type Call = {name: string; body: Record<string, unknown>};
const customer = {id: identity(7), email: 'studio.with.a.long.address@example.test', joined: '2026-12-20T00:00:00Z', last_seen: null as string | null, until: null as string | null, owner: false};
const request = {id: identity(8), kind: 'account_deletion', status: 'received', received: '2026-12-21T00:00:00Z', changed: '2026-12-21T00:00:00Z', email: customer.email, open: true};

async function signIn(page: Page, access: 'none' | 'verify' | 'open', aal = 'aal2') {
  const calls: Call[] = [];
  const store = {
    accounts: {total: 2, rows: [{...customer}, {...customer, id: identity(1), email: 'person1@example.test', owner: true, until: '2099-12-23T00:00:00Z', last_seen: '2026-12-23T00:00:00Z'}]},
    requests: [{...request}], ai: {designs: true, help: true, backgrounds: false, daily_limit: null, used: 4}, history: [] as object[],
  };
  const fail = {code: ''};
  const reports = [{id: 2, at: '2026-12-24T08:00:00Z', feature: 'chat', reason: 'unsafe', note: 'This is not legal here', answer: 'Send the client a threat.\nThen wait.'},
    {id: 1, at: '2026-12-23T08:00:00Z', feature: 'terms', reason: 'wrong', note: '', answer: 'Deposit first'}];
  const session = await prepare(page);
  const user = {id: identity(1), email: 'person1@example.test', role: 'authenticated', aud: 'authenticated', app_metadata: {}, user_metadata: {}};
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: user.id, aal, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  await page.route('https://vayad-fixture.supabase.co/auth/v1/verify', route => route.fulfill({json: {user, access_token: token, refresh_token: 'test', token_type: 'bearer', expires_in: 3600}}));
  await page.route('https://vayad-fixture.supabase.co/rest/v1/rpc/console_*', async route => {
    expect(route.request().headers().authorization).toBe('Bearer ' + token);
    const name = new URL(route.request().url()).pathname.split('/').at(-1) ?? '';
    const body = route.request().postDataJSON() as Record<string, unknown>;
    calls.push({name, body});
    if (name === 'console_access') return route.fulfill({json: access});
    if (name === 'console_read') {
      const term = String(body.p_search);
      return route.fulfill({json: {...store, accounts: {...store.accounts, rows: store.accounts.rows.filter(row => row.email.includes(term))}}});
    }
    if (name === 'console_ai_reports') return route.fulfill({json: reports});
    if (fail.code) return route.fulfill({status: 400, json: {code: fail.code, message: 'private database detail'}});
    if (name === 'console_set_access') {
      const row = store.accounts.rows.find(item => item.id === body.p_account);
      if (row) row.until = body.p_term === 'end' ? null : '2099-01-23T00:00:00Z';
      store.history = [{id: 1, at: '2026-12-23T04:00:00Z', action: 'access_given', detail: '2099-01-23', email: customer.email}];
    }
    if (name === 'console_set_ai') store.ai = {...store.ai, [String(body.p_feature)]: body.p_on};
    if (name === 'console_move_request') store.requests = store.requests.map(item => ({...item, status: String(body.p_to), open: body.p_to === 'in_review'}));
    return route.fulfill({json: null});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  return {calls, fail};
}
const open = (page: Page) => page.evaluate(() => { location.hash = '#settings/console'; });

test('ordinary accounts are never asked and see no entry', async ({page}) => {
  const {calls} = await signIn(page, 'none', 'aal1');
  await page.evaluate(() => { location.hash = '#settings'; });
  await expect(page.getByRole('heading', {name: 'Settings', level: 1})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Data & storage'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Owner console'})).toHaveCount(0);
  expect(calls).toEqual([]);
  await open(page);
  await expect(page.getByRole('heading', {name: 'This page isn’t available'})).toBeVisible();
  expect(calls.map(call => call.name)).toEqual(['console_access']);
});

test('the owner without two-factor is sent to set it up', async ({page}) => {
  const {calls} = await signIn(page, 'verify', 'aal1');
  await open(page);
  await page.getByRole('button', {name: 'Set it up'}).click();
  await expect(page.getByRole('heading', {name: 'Two-factor authentication', level: 1})).toBeAttached();
  expect(calls.some(call => call.name === 'console_read')).toBe(false);
});

test('the owner gives access, and a stale change is explained without database details', async ({page}) => {
  const {calls, fail} = await signIn(page, 'open');
  await page.evaluate(() => { location.hash = '#settings'; });
  await page.getByRole('button', {name: 'Owner console'}).click();
  await page.getByLabel('Search accounts').fill('studio');
  await expect(page.getByRole('button', {name: /person1/})).toHaveCount(0);
  await page.getByRole('button', {name: /studio\.with/}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('radio', {name: 'End access'})).toHaveCount(0);
  await dialog.getByRole('radio', {name: 'Add a year'}).click();
  await dialog.getByRole('button', {name: 'Add access'}).click();
  await expect(page.getByRole('status').filter({hasText: 'Premium access added for ' + customer.email})).toBeVisible();
  await expect(page.getByRole('button', {name: /studio\.with.*Premium until Jan 23, 2099/})).toBeVisible();
  expect(calls.find(call => call.name === 'console_set_access')?.body).toEqual({p_account: customer.id, p_term: 'year', p_seen: null});

  fail.code = '40001';
  await page.getByRole('button', {name: /studio\.with/}).click();
  await dialog.getByRole('radio', {name: 'End access'}).click();
  await dialog.getByRole('button', {name: 'End access'}).click();
  await expect(page.getByText('This changed since the page loaded.', {exact: false})).toBeVisible();
  await expect(page.getByText('private database detail')).toHaveCount(0);
  await page.getByRole('radio', {name: 'History'}).click();
  await expect(page.getByText('Premium added, until Jan 23, 2099')).toBeVisible();
  await expect(page.getByText('This changed since the page loaded.', {exact: false})).toHaveCount(0);
});

test('paid backgrounds need a confirmation, and Vayad adds no limit of its own', async ({page}) => {
  const {calls} = await signIn(page, 'open');
  await open(page);
  await page.getByRole('radio', {name: 'AI', exact: true}).click();
  await page.getByRole('switch', {name: 'AI page backgrounds'}).click();
  expect(calls.some(call => call.name === 'console_set_ai')).toBe(false);
  await page.getByRole('dialog').getByRole('button', {name: 'Turn on'}).click();
  await expect(page.getByRole('switch', {name: 'AI page backgrounds'})).toBeChecked();
  await expect(page.getByText('On, but not set up on the server yet').first()).toBeVisible();
  await expect(page.getByText('4 AI requests in the last 24 hours. Your OpenRouter credit and key limits apply. Vayad adds none.')).toBeVisible();
  await expect(page.getByLabel('AI requests allowed in 24 hours')).toHaveCount(0);
  expect(calls.filter(call => call.name.startsWith('console_set')).map(call => call.body)).toEqual([
    {p_feature: 'backgrounds', p_on: true}]);
});

test('a privacy request moves one step at a time', async ({page}) => {
  const {calls} = await signIn(page, 'open');
  await open(page);
  await page.getByRole('radio', {name: 'Privacy (1)'}).click();
  await page.getByRole('button', {name: /Delete account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Start review'}).click();
  await page.getByRole('button', {name: /Delete account.*In review/}).click();
  await expect(page.getByText('Only after the data is deleted.', {exact: false})).toBeVisible();
  await page.getByRole('dialog').getByRole('button', {name: 'Mark as completed'}).click();
  await expect(page.getByRole('radio', {name: 'Privacy', exact: true})).toBeVisible();
  expect(calls.filter(call => call.name === 'console_move_request').map(call => [call.body.p_from, call.body.p_to])).toEqual([
    ['received', 'in_review'], ['in_review', 'completed']]);
});

for (const [name, width, height, theme] of [['phone', 320, 640, 'light'], ['desktop', 1440, 900, 'dark']] as const) {
  test(`the console fits a ${name} in ${theme}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
    await signIn(page, 'open');
    await open(page);
    for (const tab of ['Accounts', 'AI', 'Privacy (1)', 'History']) {
      await page.getByRole('radio', {name: tab, exact: true}).click();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.console, .console *')].every(node => node.getBoundingClientRect().right <= innerWidth + 1))).toBe(true);
      await page.screenshot({path: test.info().outputPath(`${name}-${tab.replace(/\W/g, '')}.png`)});
    }
  });
}

test('the owner reads what people reported about AI, and never who did', async ({page}) => {
  await signIn(page, 'open');
  await open(page);
  await page.getByRole('radio', {name: 'AI'}).click();
  const reports = page.getByRole('region', {name: 'Reported answers'});
  await expect(reports.getByRole('listitem')).toHaveText([/^Harmful or unsafe\s*Chat answer/, /^Wrong or misleading\s*Terms/]);
  await reports.getByRole('button', {name: /^Harmful/}).click();
  const dialog = page.getByRole('dialog', {name: 'Harmful or unsafe'});
  await expect(dialog).toContainText('Send the client a threat.');
  await expect(dialog).toContainText('This is not legal here');
  await expect(dialog).not.toContainText('@');
});
