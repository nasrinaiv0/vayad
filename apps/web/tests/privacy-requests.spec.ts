import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/* The database decides the dates and who may ask or cancel (supabase/tests/privacy-cases.sql).
   These check that the pages show only that, and what a person reads before they decide. */

interface Row {id: string; kind: string; status: string; created_at: string; due_on: string; on_hold: boolean}
const row = (n: number, kind: string, status: string, more: Partial<Row> = {}): Row =>
  ({id: identity(n), kind, status, created_at: '2026-12-25T06:00:00Z', due_on: '2099-01-24', on_hold: false, ...more});

async function open(page: Page, section: 'delete' | 'privacy', rows: Row[] = [], available = true) {
  const store = {rows: [...rows], available, sent: [] as unknown[], lose: false, refuse: ''};
  const session = await prepare(page);
  await page.route('https://vayad-fixture.supabase.co/rest/v1/rpc/privacy_intake_available', route => route.fulfill({json: store.available}));
  await page.route('https://vayad-fixture.supabase.co/rest/v1/rpc/read_privacy_requests', route => route.fulfill({json: store.rows}));
  await page.route('https://vayad-fixture.supabase.co/rest/v1/privacy_requests*', route => {
    const body = route.request().postDataJSON() as {kind?: string; status?: string};
    if (store.refuse) return route.fulfill({status: 400, json: {code: store.refuse, message: 'private database detail'}});
    if (route.request().method() === 'POST') {
      store.sent.push(body);
      store.rows.unshift(row(90 + store.sent.length, body.kind ?? '', 'received'));
      return store.lose ? route.abort() : route.fulfill({status: 201, body: ''});
    }
    const id = new URL(route.request().url()).searchParams.get('id')?.replace('eq.', '');
    const found = store.rows.find(item => item.id === id && item.status === 'received');
    store.sent.push(body);
    if (found) found.status = 'cancelled';
    return route.fulfill({json: found ? [{id}] : []});
  });
  await session.login();
  await page.getByText('Skip for now').click();
  await page.evaluate(hash => { location.hash = hash; }, '#settings/' + section);
  await expect(page.locator('.privacy-requests')).toBeVisible();
  return store;
}

test('asking for deletion says what happens first, and the safe choice comes first', async ({page}) => {
  const store = await open(page, 'delete');
  for (const heading of ['What we delete', 'What stays, and why', 'Before you ask']) await expect(page.getByRole('heading', {name: heading})).toBeVisible();
  await page.getByRole('button', {name: 'Request account deletion'}).click();
  const dialog = page.getByRole('dialog', {name: 'Delete your account?'});
  await expect(dialog.getByRole('button', {name: 'Keep my account'})).toBeFocused();
  await expect(dialog).toContainText('within 30 days');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  expect(store.sent).toEqual([]);

  await page.getByRole('button', {name: 'Request account deletion'}).click();
  await dialog.getByRole('button', {name: 'Request deletion'}).click();
  await expect(page.getByRole('heading', {name: 'Your request'})).toBeFocused();
  await expect(page.getByRole('status').filter({hasText: 'We have your request.'})).toBeAttached();
  await expect(page.getByText('We received it on Dec 25, 2026. We aim to finish by Jan 24, 2099. We will email person1@example.test when it is done.')).toBeVisible();
  await expect(page.getByText('Reminders and recurring invoices are paused.', {exact: false})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Request account deletion'})).toHaveCount(0);

  await page.getByRole('button', {name: 'Cancel request'}).click();
  await expect(page.getByRole('button', {name: 'Request account deletion'})).toBeFocused();
  await expect(page.getByText('Your request is cancelled.')).toBeVisible();
  expect(store.sent).toEqual([{kind: 'account_deletion'}, {status: 'cancelled'}]);
});

test('a request someone works on, on hold or late says so and can’t be cancelled here', async ({page}) => {
  const store = await open(page, 'delete', [row(1, 'account_deletion', 'in_review', {on_hold: true, due_on: '2020-01-24', created_at: '2019-12-25T06:00:00Z'})]);
  await expect(page.getByText('On hold', {exact: true})).toBeVisible();
  await expect(page.getByText('We wanted to finish by Jan 24, 2020, and it is taking longer.', {exact: false})).toBeVisible();
  await expect(page.getByText('We will email you the reason.', {exact: false})).toBeVisible();
  await expect(page.getByRole('link', {name: 'email us'})).toHaveAttribute('href', /^mailto:dpo@nasrinai\.com\?subject=/);
  await expect(page.getByRole('button', {name: 'Cancel request'})).toHaveCount(0);
  expect(store.sent).toEqual([]);
});

test('a cancellation that comes too late is explained', async ({page}) => {
  const store = await open(page, 'delete', [row(1, 'account_deletion', 'received')]);
  store.rows = [row(1, 'account_deletion', 'in_review')];
  await page.getByRole('button', {name: 'Cancel request'}).click();
  await expect(page.getByText('It can’t be cancelled any more. A person has started on it.')).toBeVisible();
  await expect(page.getByText('A person is working on it.', {exact: false})).toBeVisible();
});

test('each kind of request is one row that shows how far it is', async ({page}) => {
  const store = await open(page, 'privacy', [row(1, 'account_deletion', 'received'), row(2, 'access', 'completed')]);
  await expect(page.getByRole('button', {name: /Delete my account.*Received/})).toBeVisible();
  await page.getByText('Earlier requests').click();
  await expect(page.getByText('Access my data, Dec 25, 2026')).toBeVisible();
  const correct = page.getByRole('button', {name: /Correct my data/});
  await correct.click();
  await page.getByRole('dialog', {name: 'Correct my data'}).getByRole('button', {name: 'Send this request'}).click();
  await expect(correct).toContainText('We aim to finish by Jan 24, 2099');
  await expect(correct).toContainText('Received');
  await expect(correct).toBeFocused();
  await correct.click();
  await page.getByRole('dialog').getByRole('button', {name: 'Cancel this request'}).click();
  await expect(correct).toContainText('Ask us to change something');
  expect(store.sent).toEqual([{kind: 'rectification'}, {status: 'cancelled'}]);
});

test('a lost answer is not called sent, and the stored request appears', async ({page}) => {
  const store = await open(page, 'privacy');
  store.lose = true;
  await page.getByRole('button', {name: /Access my data/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Send this request'}).click();
  await expect(page.getByText('We couldn’t reach Vayad. Check the status here before you try again.')).toBeVisible();
  await expect(page.getByRole('button', {name: /Access my data.*Received/})).toBeVisible();
  store.lose = false;
  store.refuse = '42501';
  await page.getByRole('button', {name: /Correct my data/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Send this request'}).click();
  await expect(page.getByText('Your request wasn’t sent. Sign in again, then try once more.')).toBeVisible();
  await expect(page.getByText('private database detail')).toHaveCount(0);
});

test('when the requests can’t be read, the page still explains deletion and says nothing has changed', async ({page}) => {
  const session = await prepare(page);
  await page.route('https://vayad-fixture.supabase.co/rest/v1/rpc/*privacy*', route => route.fulfill({status: 500, json: {message: 'private database detail'}}));
  await session.login();
  await page.getByText('Skip for now').click();
  await page.evaluate(() => { location.hash = '#settings/delete'; });
  await expect(page.getByRole('alert')).toContainText('We couldn’t check your requests. Nothing has changed.');
  for (const heading of ['What we delete', 'What stays, and why', 'Before you ask']) await expect(page.getByRole('heading', {name: heading})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
  await expect(page.getByText('private database detail')).toHaveCount(0);
});

test('while requests are closed, email is offered and nothing can be sent', async ({page}) => {
  await open(page, 'privacy', [], false);
  await expect(page.getByRole('link', {name: 'Email us'})).toHaveAttribute('href', /^mailto:dpo@nasrinai\.com/);
  await expect(page.getByRole('button', {name: /my data/})).toHaveCount(0);
  await page.evaluate(() => { location.hash = '#settings/delete'; });
  await expect(page.getByText('Requests are closed in the app right now.', {exact: false})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Request account deletion'})).toHaveCount(0);
});

for (const [width, height, scheme] of [[320, 640, 'light'], [1440, 900, 'dark']] as const) {
  test(`the request pages fit ${width} in ${scheme}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({colorScheme: scheme, reducedMotion: 'reduce'});
    await open(page, 'delete', [row(1, 'account_deletion', 'received'), row(2, 'access', 'in_review', {on_hold: true})]);
    for (const section of ['delete', 'privacy']) {
      await page.evaluate(hash => { location.hash = hash; }, '#settings/' + section);
      await expect(page.locator('.privacy-requests')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('.privacy-requests *')].every(node => node.getBoundingClientRect().right <= innerWidth + 1))).toBe(true);
    }
  });
}

/* This file plays Apple's own page. The server checks the code (services/api/tests/test_apple_deletion.py). */
const APPLE = 'https://appleid.apple.com/auth/authorize';

async function openWithApple(page: Page, setUp = true) {
  const apple = {sent: [] as unknown[], status: 200};
  const user = {id: identity(1), email: 'person1@example.test', role: 'authenticated', aud: 'authenticated', app_metadata: {provider: 'apple', providers: ['apple']}, user_metadata: {}};
  await page.route('**/auth/v1/user', route => route.fulfill({json: user}));
  await page.route('**/api/v1/account/deletion/apple', route => {
    if (route.request().method() === 'GET') return setUp ? route.fulfill({json: {url: APPLE + '?client_id=com.nasrinai.vayad.web'}}) : route.fulfill({status: 503, json: {detail: 'off'}});
    apple.sent.push(route.request().postDataJSON());
    return route.fulfill({status: apple.status, json: apple.status === 200 ? {status: 'confirmed'} : {detail: 'private detail'}});
  });
  await open(page, 'delete', [row(1, 'account_deletion', 'received')]);
  return apple;
}
/** Apple's page sends the browser back, through the API, with this answer. */
const appleAnswers = (page: Page, answer: (state: string) => string) => page.route(APPLE + '*', route => {
  const state = new URL(route.request().url()).searchParams.get('state') ?? '';
  return route.fulfill({status: 303, headers: {location: `http://127.0.0.1:4174/?${answer(state)}#settings/delete`}});
});

test('someone who signs in with Apple confirms there, and the code leaves the address', async ({page}) => {
  const apple = await openWithApple(page);
  await appleAnswers(page, state => `apple_code=c0de.value&apple_state=${state}`);
  await page.getByRole('button', {name: 'Confirm with Apple'}).click();
  await expect(page.getByText('Apple confirmed. We will remove Vayad from your Apple Account when we delete your account.')).toBeVisible();
  expect(apple.sent).toEqual([{request_id: identity(1), code: 'c0de.value', client: 'web'}]);
  expect(page.url()).toBe('http://127.0.0.1:4174/#settings/delete');
  await expect(page.getByRole('button', {name: 'Confirm with Apple'})).toHaveCount(0);
  await page.goBack();
  expect(page.url()).not.toContain('apple_code');
});

for (const [name, answer, status, says] of [
  ['an answer this tab didn’t ask for is not used', () => 'apple_code=c0de.value&apple_state=' + 'x'.repeat(43), 200, 'Apple didn’t confirm. Try again.'],
  ['stopping at Apple is fine', () => 'apple_result=denied', 200, 'You stopped before Apple confirmed.'],
  ['another Apple Account is refused', (state: string) => `apple_code=c0de.value&apple_state=${state}`, 409, 'That is another Apple Account.'],
  ['a failure is told without details', (state: string) => `apple_code=c0de.value&apple_state=${state}`, 502, 'Apple didn’t confirm. Try again.'],
] as const) test(name, async ({page}) => {
  const apple = await openWithApple(page);
  apple.status = status;
  await appleAnswers(page, answer);
  await page.getByRole('button', {name: 'Confirm with Apple'}).click();
  await expect(page.getByText(says, {exact: false})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Confirm with Apple'})).toBeEnabled();
  expect(apple.sent).toHaveLength(status === 200 ? 0 : 1);
  expect(page.url()).toBe('http://127.0.0.1:4174/#settings/delete');
});

test('while Vayad can’t disconnect Apple, the page says how to do it by hand', async ({page}) => {
  await openWithApple(page, false);
  await expect(page.getByRole('link', {name: 'your Apple Account'})).toHaveAttribute('href', 'https://account.apple.com');
  await expect(page.getByRole('button', {name: 'Confirm with Apple'})).toHaveCount(0);
});
