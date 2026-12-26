import {expect, test} from '@playwright/test';
import {parseSignInReturn, signInFailure, signInReturnMessage, type ParsedSignInReturn} from '../src/features/account/signInReturn';
import {emptyAccount} from './helpers';

test.use({baseURL:'http://127.0.0.1:4174'});
const origin = 'https://vayad.example.test/';
const cases: Array<[string,string,ParsedSignInReturn]> = [
  ['ordinary page','#invoices?status=issued',{kind:'none'}],
  ['normal query','?view=home#signin',{kind:'none'}],
  ['valid code','?code=fixture-code&state=fixture-state',{kind:'code',code:'fixture-code',path:'/'}],
  ['independent route','?code=fixture-code&locale=en#home',{kind:'code',code:'fixture-code',path:'/?locale=en#home'}],
  ['denied Apple flow','?error=access_denied&error_description=provider-controlled&state=fixture',{kind:'denied',path:'/#signin'}],
  ['expired link','#error=access_denied&error_code=otp_expired&error_description=private',{kind:'expired',path:'/#home'}],
  ['provider error','?error=invalid_client&error_description=private',{kind:'provider-unavailable',path:'/#signin'}],
  ['missing PKCE state','?error=server_error&error_code=flow_state_not_found',{kind:'retry',path:'/#signin'}],
  ['fragment code','#code=fixture',{kind:'retry',path:'/#signin'}],
  ['nested credentials','#signin?access_token=fixture',{kind:'retry',path:'/#signin'}],
  ['ambiguous state','?code=x&state=a&state=b',{kind:'retry',path:'/#signin'}],
  ['duplicate codes','?code=first&code=second',{kind:'retry',path:'/#signin'}],
  ['whitespace in code','?code=test%20example',{kind:'retry',path:'/#signin'}],
  ['control in code','?code=a%00b',{kind:'retry',path:'/#signin'}],
  ['mixed provider result','?code=one&mail_provider=gmail&mail_result=denied',{kind:'retry',path:'/#signin'}],
  ['mixed return in hash','?code=one#settings/connected?mail_code=two',{kind:'retry',path:'/#signin'}],
  ['hash mailbox only','#settings/connected?mail_code=two&mail_state=unknown',{kind:'retry',path:'/#signin'}],
  ['nested mailbox plus query','?mail_provider=gmail&mail_code=one#settings?mail_state=two',{kind:'retry',path:'/#signin'}],
  ['email token hash','?token_hash=value&type=email',{kind:'retry',path:'/?type=email#signin'}],
  ['mailbox callback','?mail_provider=gmail&mail_code=one&mail_state=two#settings/connected',{kind:'none'}],
  ['deletion link','?request=delete-account&code=one',{kind:'code',code:'one',path:'/#settings/delete'}],
  ['failed deletion link','?request=delete-account#error_code=otp_expired',{kind:'expired',path:'/#settings/delete'}],
  ['empty code','?code=',{kind:'retry',path:'/#signin'}],
  ['error overrides code','?code=fixture&error=access_denied',{kind:'denied',path:'/#signin'}],
  ['unexpected fragment tokens','#access_token=fixture&refresh_token=fixture&provider_token=fixture',{kind:'retry',path:'/#signin'}],
  ['unexpected query tokens','?id_token=fixture&provider_refresh_token=fixture&state=fixture',{kind:'retry',path:'/#signin'}],
  ['unexpected tokens override code','?code=fixture#access_token=fixture',{kind:'retry',path:'/#signin'}],
  ['unknown error text','?error_description=%3Cscript%3Efixture%3C%2Fscript%3E',{kind:'failed',path:'/#signin'}],
];
for (const [name,suffix,expected] of cases) {
  test('sign-in return: '+name, () => expect(parseSignInReturn(origin+suffix)).toEqual(expected));
}
test('unknown errors are not reflected in the UI', () => {
  expect(signInFailure('<script>')).toBe('failed');
  expect(signInReturnMessage(signInFailure('<script>'))).not.toContain('<script>');
});
test('unrelated and successful returns have no warning', () => {
  expect(signInReturnMessage('none')).toBe('');
  expect(signInReturnMessage('signed-in')).toBe('');
});
test('denied Apple return presents a retryable sign-in screen without provider text', async ({page}, testInfo) => {
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json:{}}));
  await page.goto('/?error=access_denied&error_description=PRIVATE_SENTINEL&state=synthetic');
  await expect(page).toHaveURL(/\/#signin$/);
  await expect(page.getByRole('heading',{name:'Sign in to Vayad'})).toBeVisible();
  await expect(page.getByText('Sign-in was denied or cancelled. Try again or use an email code.',{exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Continue with Apple'})).toBeVisible();
  await expect(page.getByText('PRIVATE_SENTINEL',{exact:false})).toHaveCount(0);
  await page.screenshot({animations:'disabled',path:testInfo.outputPath('apple-sign-in-recovery.png')});
});

test('ambiguous callbacks never start an exchange or retain tokens', async ({page}) => {
  let requests = 0;
  await emptyAccount(page);
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    if (new URL(route.request().url()).pathname.endsWith('/token')) requests++;
    return route.fulfill({json:{}});
  });
  await page.route('**/auth/v1/authorize?**', route=>route.fulfill({contentType:'text/html',body:'Provider'}));
  await page.goto('/#signin');
  await page.getByRole('button',{name:'Continue with Apple'}).click();
  await page.waitForURL('**/auth/v1/authorize?**');
  for (const suffix of ['?code=first&code=second', '?code=one#provider_token=private', '#signin?access_token=private',
      '?code=one&mail_result=denied', '?code=one#settings/connected?mail_code=two', '#signin?token_hash=private']) {
    await page.goto('/' + suffix);
    await expect(page.getByRole('alert')).toContainText('same browser');
    await expect(page).toHaveURL(/\/#signin$/);
    await expect(page.getByLabel('Email address')).toBeEditable();
    expect(requests).toBe(0);
    await page.goto('about:blank');
  }
  // A real verifier existed throughout the rejected callbacks and remains usable.
  const exchange=page.waitForRequest('**/auth/v1/token?**');
  await page.goto('/?code=one-use');
  expect((await exchange).postDataJSON()).toMatchObject({auth_code:'one-use',code_verifier:expect.any(String)});
  await expect.poll(() => requests).toBe(1);
});

test('an email link opened in another browser offers recovery', async ({page}) => {
  await page.goto('/?code=without-verifier');
  await expect(page.getByRole('alert')).toContainText('same browser');
  await expect(page.getByLabel('Email address')).toBeEditable();
  expect(page.url()).not.toContain('without-verifier');
});

test('a failed deletion callback can retry without account creation or a provider redirect', async ({page})=>{
  await page.goto('/?request=delete-account&code=missing-verifier');
  await expect(page.getByRole('heading',{name:'Verify your account'})).toBeVisible();
  await expect(page.getByRole('alert')).toContainText('same browser');
  await expect(page.getByRole('button',{name:'Continue with Apple'})).toHaveCount(0);
  await expect(page).toHaveURL(/\/#settings\/delete$/);
});
