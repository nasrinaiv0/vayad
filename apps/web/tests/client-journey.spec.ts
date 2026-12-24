import {expect, test} from '@playwright/test';
import {completeEmailSignIn, noHorizontalOverflow, setDetails} from './helpers';

test('on a phone, a client opens a prefilled draft without losing existing work', async ({page}) => {
  await page.setViewportSize({width: 320, height: 700});
  await page.goto('/#invoices/new');
  await setDetails(page, {client: 'Prior client'});
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
  await page.getByRole('button', {name: /Atlas Hotel/}).click();
  await page.getByRole('button', {name: 'Back to clients'}).click();
  await expect(page).toHaveURL(/#clients$/);
  await page.getByRole('button', {name: /Atlas Hotel/}).click();
  const invoice = page.getByRole('button', {name: 'New invoice for Atlas Hotel'});
  await expect(invoice).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeTruthy();
  await invoice.click();
  await page.getByRole('button', {name: 'Keep current draft'}).click();
  await expect(page).toHaveURL(/#clients\/atlas$/);
  await invoice.click();
  await page.getByRole('button', {name: 'Start new invoice'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  await expect(page.getByRole('button', {name: /^Invoice details: bill to Atlas Hotel/})).toBeVisible();
});

test('a tablet summary invoices the selected client', async ({page}) => {
  await page.setViewportSize({width: 834, height: 1194});
  await page.goto('/#clients');
  await page.getByRole('button', {name: /City Logistics/}).click();
  const summary = page.getByRole('complementary', {name: 'City Logistics summary'});
  await expect(summary.getByRole('button', {name: 'Open client'})).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeTruthy();
  await summary.getByRole('button', {name: 'New invoice for City Logistics'}).click();
  await expect(page.getByRole('button', {name: /^Invoice details: bill to City Logistics/})).toBeVisible();
});

test('private contacts are available for invoicing only in the personal workspace', async ({page}) => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (url.pathname === '/auth/v1/verify') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (url.pathname === '/rest/v1/workspace_clients' && url.searchParams.get('workspace_id') === 'is.null') {
      return route.fulfill({json: [{id: 'studio', name: 'North Studio', email: 'north@example.test'}]});
    }
    return route.fulfill({json: []});
  });
  await page.goto('/#clients');
  await page.getByRole('button', {name: 'Sign in to view clients'}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  const clients = page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'});
  await clients.click();
  const contact = page.getByRole('listitem').filter({hasText: 'North Studio'});
  await contact.getByRole('button').click();
  await expect(page.getByRole('heading', {level: 1, name: 'North Studio'})).toBeVisible();
  await expect(page.getByRole('heading', {name: 'History isn’t available yet'})).toBeVisible();
  await page.getByRole('button', {name: 'New invoice', exact: true}).click();
  await expect(page.getByRole('button', {name: /^Invoice details: bill to North Studio/})).toBeVisible();
  await page.goto('/#clients/atlas');
  await expect(page.getByText('Client not found')).toBeVisible();
  await page.getByRole('button', {name: 'Back to clients'}).click();
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  const accounts = page.getByRole('dialog', {name: 'Switch account'});
  await accounts.getByRole('radio', {name: 'Business'}).click();
  await accounts.getByRole('button', {name: /Horizon/}).click();
  await clients.click();
  await expect(page.getByRole('heading', {name: 'All clients'})).toBeVisible();
  await expect(contact).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Sign in to view clients'})).toHaveCount(0);
});
