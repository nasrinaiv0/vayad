import {completeEmailSignIn, emptyAccount} from './helpers';
import {expect, test} from '@playwright/test';

test('verified authenticators protect sign-in and can be managed in Settings', async ({page}) => {
  const uid = '11111111-1111-4111-8111-111111111111';
  const factorId = '22222222-2222-4222-8222-222222222222';
  const fixtureKey = 'TESTSETUPKEYONLY';
  let factor: 'unverified' | 'verified' | null = null;
  let policyReady = false;
  const user = () => ({id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
    created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {},
    factors: factor ? [{id: factorId, factor_type: 'totp', status: factor, friendly_name: 'Example authenticator'}] : []});
  const token = (aal: string) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647, aal})).toString('base64url'), 'fixture'].join('.');
  const session = (aal: string) => ({access_token: token(aal), refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer', user: user()});

  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const request = route.request();
    switch (`${request.method()} ${new URL(request.url()).pathname}`) {
      case 'POST /auth/v1/token': case 'POST /auth/v1/verify': return route.fulfill({json: session('aal1')});
      case 'POST /auth/v1/otp': return route.fulfill({json: {}});
      case 'GET /auth/v1/user': return route.fulfill({json: user()});
      case 'POST /auth/v1/logout': return route.fulfill({status: 204, body: ''});
      case 'POST /rest/v1/rpc/account_assurance_ok': return route.fulfill({json: policyReady});
      case 'POST /auth/v1/factors':
        expect(policyReady).toBe(true);
        expect(request.postDataJSON()).toMatchObject({factor_type: 'totp', issuer: 'Vayad'});
        factor = 'unverified';
        return route.fulfill({json: {id: factorId, type: 'totp', totp: {secret: fixtureKey, qr_code: '', uri: ''}}});
      case `POST /auth/v1/factors/${factorId}/challenge`:
        return route.fulfill({json: {id: 'test-challenge', type: 'totp', expires_at: 2147483647}});
      case `POST /auth/v1/factors/${factorId}/verify`:
        if (request.postDataJSON().code !== '876543') return route.fulfill({status: 422, json: {msg: 'Code did not verify'}});
        factor = 'verified';
        return route.fulfill({json: session('aal2')});
      case `DELETE /auth/v1/factors/${factorId}`:
        expect(request.headers().authorization).toBe('Bearer ' + token('aal2'));
        factor = null;
        return route.fulfill({json: {id: factorId}});
      default: return route.fulfill({json: []});
    }
  });

  async function signIn(onboarding = true) {
    await page.getByRole('button', {name: 'Sign in', exact: true}).click();
    await page.getByLabel('Email address').fill('studio@example.test');
    await completeEmailSignIn(page, {onboarding});
  }

  await page.goto('/#settings/mfa');
  await signIn();
  await expect(page.getByText('Two-factor setup isn’t available right now.', {exact: false})).toBeVisible();
  policyReady = true;
  await page.reload();
  await page.getByRole('button', {name: 'Add authenticator'}).click();
  await expect(page.getByText(fixtureKey, {exact: true})).toBeVisible();
  await page.getByLabel('Authenticator code').fill('876543');
  await page.getByRole('button', {name: 'Verify code'}).click();
  await expect(page.getByText('Authenticator added.', {exact: false})).toBeVisible();
  await expect(page.getByText(fixtureKey, {exact: true})).toHaveCount(0);
  // Settings is full screen: leave it to reach the profile button.
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await page.getByRole('button', {name: /^Back to (home|invoices|clients|templates|automation)/}).click();
  await page.getByRole('button', {name: /studio@example\.test.*Switch account/}).click();
  await page.getByRole('button', {name: 'Log out'}).click();

  await page.goto('/#settings/mfa');
  await signIn(false); // the authenticator challenge comes first; onboarding was already offered
  await expect(page.getByRole('heading', {name: 'Verify your sign-in'})).toBeVisible();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toHaveCount(0);
  await page.getByLabel('Authenticator code').fill('111111');
  await page.getByRole('button', {name: 'Verify code'}).click();
  await expect(page.getByText('Could not verify that code.', {exact: false})).toBeVisible();
  await page.getByLabel('Authenticator code').fill('876543');
  await page.getByRole('button', {name: 'Verify code'}).click();
  // Back in the app, on the full-screen Settings panel the sign-in started from.
  await expect(page.getByRole('button', {name: 'Remove authenticator'})).toBeVisible();
  await page.getByRole('button', {name: 'Remove authenticator'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Remove', exact: true}).click();
  await expect(page.getByText('Authenticator removed.')).toBeVisible();
});
