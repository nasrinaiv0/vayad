import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn} from './helpers';

/* Aries AI: the live path sends only the message, currency and date with the signed-in session; a
   model draft is shown for review; any failure falls back to the on-device suggestion, labelled. */
const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');

async function liveWorkspace(page: Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), ai_assistant: true}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    return route.fulfill({json: []});
  });
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
}

async function ask(page: Page, text: string) {
  const composer = page.locator('#composer-input');
  await composer.click();
  await composer.fill(text);
  await composer.press('Enter');
  return page.getByRole('dialog', {name: 'Aries assistant'});
}

test('a signed-in request goes to Aries AI with only the message, and the draft waits for review', async ({page}) => {
  await liveWorkspace(page);
  const sent: Array<{body: unknown; auth: string | undefined; workspace: string | undefined}> = [];
  await page.route('**/api/v1/assistant/propose', route => {
    const request = route.request();
    sent.push({body: request.postDataJSON(), auth: request.headers().authorization, workspace: request.headers()['x-vayad-workspace']});
    return route.fulfill({json: {source: 'model', proposal: {kind: 'draft', client: 'Atlas Hotel', description: 'Brand Workshop', quantity: '2', unit: 'day', unit_price: '9500'}}});
  });
  await signIn(page);
  const dialog = await ask(page, 'bill atlas for the two-day brand workshop, 9.5k a day');
  await expect(dialog.getByText('I prepared a draft for your review.')).toBeVisible();
  await expect(dialog.locator('.proposal')).toContainText('Atlas Hotel · Brand Workshop');
  await expect(dialog.locator('.proposal')).toContainText('₱19,000.00');
  await expect(dialog.getByText(/Aries AI via OpenRouter with zero data retention/)).toBeVisible();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toEqual({body: {message: 'bill atlas for the two-day brand workshop, 9.5k a day', currency: 'PHP', today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)},
    auth: 'Bearer ' + token, workspace: 'personal'});
  // Nothing is created until the owner chooses to review it.
  await dialog.getByRole('button', {name: 'Review draft'}).click();
  await expect(page.getByRole('button', {name: /^Edit line 1: Brand Workshop/})).toBeVisible();
});

test('when Aries AI is unavailable the on-device suggestion is shown and labelled', async ({page}) => {
  await liveWorkspace(page);
  await page.route('**/api/v1/assistant/propose', route => route.fulfill({status: 503, json: {detail: 'The assistant is unavailable'}}));
  await signIn(page);
  const dialog = await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.getByText('Aries AI is unavailable right now. Here is the on-device suggestion.')).toBeVisible();
  await expect(dialog.locator('.proposal')).toContainText('Horizon Studio');
  await expect(dialog.getByText(/On-device assistant: rule-based/)).toBeVisible();
});

test('signed out, nothing is sent to the AI service', async ({page}) => {
  await liveWorkspace(page);
  let called = false;
  await page.route('**/api/v1/assistant/propose', route => { called = true; return route.abort(); });
  await page.goto('/');
  const dialog = await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.locator('.proposal')).toContainText('Horizon Studio');
  await expect(dialog.getByText(/On-device assistant: rule-based/)).toBeVisible();
  expect(called).toBe(false);
});
