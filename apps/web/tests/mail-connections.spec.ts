import {test, expect, type Page, type Route} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {completeEmailSignIn} from './helpers';

const owner = '11111111-1111-4111-8111-111111111111';
const workspace = '22222222-2222-4222-8222-222222222222';
const mailbox = '66666666-6666-4666-8666-666666666666';
const state = 'S'.repeat(43);
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: owner, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
const box = {id: mailbox, provider: 'gmail', sender: 'owner@example.test', status: 'connected', ready: true, connected_at: '2026-12-13T08:00:00+00:00'};

async function signedIn(page: Page, {available = true, items = [] as unknown[]} = {}) {
  await page.route('**/api/v1/settings/status', async route => {
    const r = await route.fetch();
    const body = await r.json();
    await route.fulfill({response: r, json: {...body, providers: body.providers.map((p: {id: string}) =>
      ({...p, connection_available: available && p.id === 'gmail'}))}});
  });
  await page.route('**/api/v1/mail/connections', route => {
    expect(route.request().headers()['x-vayad-workspace']).toBe(workspace);
    expect(route.request().headers().authorization).toBe('Bearer ' + token);
    return route.fulfill({json: {providers: [{id: 'gmail', available}, {id: 'outlook', available: false}], items}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const {pathname} = new URL(route.request().url());
    if (pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (pathname === '/auth/v1/verify') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', refresh_token: 'fixture', expires_in: 3600, user: {
        id: owner, aud: 'authenticated', role: 'authenticated', email: 'owner@example.test', created_at: '2026-01-01T00:00:00Z', user_metadata: {}, app_metadata: {}}}});
    if (pathname.endsWith('/workspaces')) return route.fulfill({json: [{id: workspace, name: 'Haven Studio', workspace_members: [{role: 'owner'}]}]});
    return route.fulfill({json: []});
  });
  await page.goto('/#home');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('owner@example.test');
  await completeEmailSignIn(page);
}

test('signed out, Connected Accounts explains why to sign in and keeps payments pending', async ({page}) => {
  await page.goto('/#settings/connected');
  await expect(page.getByRole('heading', {name: 'Connect your email'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'Payments'})).toBeVisible();
  await expect(page.getByText('Pending').first()).toBeVisible();
});

test('providers without deployment credentials say so instead of offering a dead button', async ({page}) => {
  await signedIn(page, {available: false});
  await page.goto('/#settings/connected');
  const email = page.getByRole('region', {name: 'Email'});
  await expect(email.getByText('Not set up yet')).toHaveCount(2);
  await expect(email.getByRole('button', {name: /Connect/})).toHaveCount(0);
});

test('connect explains the permission, then hands over to the provider and finishes on return', async ({page}) => {
  await signedIn(page);
  await page.route('**/api/v1/mail/connections/gmail/authorize', route => {
    expect(route.request().method()).toBe('POST');
    return route.fulfill({json: {authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?state=' + state}});
  });
  await page.route('https://accounts.google.com/**', route => route.fulfill({contentType: 'text/html', body: '<title>Google</title>Consent'}));
  let completed: Record<string, unknown> | null = null;
  await page.route('**/api/v1/mail/connections/gmail/complete', route => {
    completed = route.request().postDataJSON();
    expect(route.request().headers()['x-vayad-workspace']).toBe(workspace);
    return route.fulfill({json: box});
  });

  await page.goto('/#settings/connected');
  await page.getByRole('button', {name: 'Connect', exact: true}).click();
  const dialog = page.getByRole('dialog', {name: 'Connect Gmail'});
  await expect(dialog).toContainText('Never reads, searches or stores your inbox.');
  await expect(dialog).toContainText('Live sending stays off');
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await dialog.getByRole('button', {name: 'Continue to Google'}).click();
  await page.waitForURL(/accounts\.google\.com/);

  await page.goto('/?mail_provider=gmail&mail_code=4%2F0Abc&mail_state=' + state + '#settings/connected');
  await expect(page.getByRole('status').filter({hasText: 'Gmail connected · owner@example.test'})).toBeVisible();
  expect(completed).toEqual({code: '4/0Abc', state});
  expect(page.url()).not.toContain('mail_code');
  await expect(page.getByRole('button', {name: 'Open Automation'})).toBeVisible();
});

test('a cancelled or stale return explains itself and calls nothing', async ({page}) => {
  await signedIn(page);
  let calls = 0;
  await page.route('**/api/v1/mail/connections/*/complete', route => { calls++; return route.fulfill({json: box}); });
  await page.goto('/?mail_provider=gmail&mail_result=denied#settings/connected');
  await expect(page.getByRole('alert')).toContainText('cancelled on the provider’s page');
  await page.goto('/?mail_provider=gmail&mail_code=abc&mail_state=' + state + '#settings/connected');
  await expect(page.getByRole('alert')).toContainText('expired or was opened in another tab');
  expect(calls).toBe(0);
});

test('disconnect asks first, then removes the mailbox', async ({page}) => {
  await signedIn(page, {items: [box]});
  await page.route('**/api/v1/mail/connections/' + mailbox + '/disconnect', (route: Route) =>
    route.fulfill({json: {...box, status: 'revoked', ready: false}}));
  await page.goto('/#settings/connected');
  await expect(page.getByText('owner@example.test')).toBeVisible();
  await page.getByRole('button', {name: 'Disconnect owner@example.test'}).click();
  const dialog = page.getByRole('dialog', {name: 'Disconnect owner@example.test?'});
  await expect(dialog).toContainText('deletes its stored access');
  await dialog.getByRole('button', {name: 'Disconnect', exact: true}).click();
  await expect(page.getByRole('status').filter({hasText: 'owner@example.test disconnected.'})).toBeVisible();
});

test('automation prompts a workspace manager to connect a sender', async ({page}) => {
  await signedIn(page);
  await page.goto('/#automation');
  await page.getByLabel('Business workspace', {exact: true}).selectOption(workspace);
  const prompt = page.getByRole('region', {name: 'Connect an email account to send reminders'});
  await expect(prompt).toBeVisible();
  await prompt.getByRole('button', {name: 'Connect Gmail'}).click();
  await expect(page.getByRole('dialog', {name: 'Connect Gmail'})).toBeVisible();
});
