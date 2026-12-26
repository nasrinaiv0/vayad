import {readFileSync} from 'node:fs';
import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn, continueSteps, editLine} from './helpers';

// Owner direction (24 December): every invoice carries a logo, or the business's or person's name when there is none.
const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');

async function signedIn(page: Page, premium: boolean) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), premium_designs: premium}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    return route.fulfill({json: path.startsWith('/rest/') ? [] : {}});
  });
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
}

for (const use of ['business', 'personal'] as const) {
  test(`setup asks for a logo or the name as the mark (${use})`, async ({page}) => {
    await page.goto('/#welcome');
    await page.getByRole('radio', {name: use === 'business' ? /For a business/ : /For personal use/}).click();
    await continueSteps(page);
    const heading = page.getByRole('heading', {level: 1});
    const title = await heading.textContent();
    await page.getByLabel(use === 'business' ? 'Business name' : 'Your name').fill('River Lane');
    await continueSteps(page);
    await expect(page.getByRole('alert')).toHaveText('Upload your logo, or choose Use name.');
    await expect(heading).toHaveText(title ?? '');
    await page.getByRole('button', {name: 'Use name'}).click();
    await expect(page.getByRole('button', {name: 'Use name'})).toHaveAttribute('aria-pressed', 'true');
    await continueSteps(page);
    await expect(page.getByRole('heading', {name: 'How clients reach you'})).toBeVisible();
  });
}

test('an invoice without a logo or name asks for one before the review, and prints it', async ({page}) => {
  await signedIn(page, true);
  await page.goto('/#invoices/new');
  await editLine(page, 1, {description: 'Consulting', unit_price: '100'});
  await expect(page.getByTestId('quote-total')).toHaveText(/100\.00/);
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  const ask = page.getByRole('dialog', {name: 'Who is this invoice from?'});
  await expect(ask).toBeVisible();
  await ask.getByRole('button', {name: 'Continue'}).click();
  await expect(ask).toBeVisible(); // an empty name is not a mark
  await ask.getByLabel('Business name or your name').fill('River Lane');
  await ask.getByRole('button', {name: 'Continue'}).click();
  const review = page.getByRole('dialog').filter({has: page.locator('.paper')});
  await expect(review.locator('.paper-wordmark')).toHaveText('River Lane');
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await expect(ask).toHaveCount(0); // asked once
});

test('designs print the name as the mark, never a letter in a box', async ({page}) => {
  await page.goto('/#templates');
  const paper = page.locator('.carousel-frame .pi').first();
  await expect(paper).toBeVisible();
  await expect(paper.locator('.pi-logo')).toHaveCount(0);
  await expect(paper.locator('.pi-wordmark')).toHaveText(/\w/);
  expect(readFileSync(new URL('../src/features/design/premium.css', import.meta.url), 'utf8')).not.toContain('monogram');
});
