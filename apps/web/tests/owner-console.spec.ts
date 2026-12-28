import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/* The database is the authority and has its own tests (supabase/tests/owner-console.sql). These check
   who is asked, what is sent, and that the page shows only stored results. */

type Call = {name: string; body: Record<string, unknown>};
const customer = {id: identity(7), email: 'studio.with.a.long.address@example.test', joined: '2026-12-20T00:00:00Z', last_seen: null as string | null, until: null as string | null, owner: false};
const request = {id: identity(8), kind: 'account_deletion', status: 'received', received: '2026-12-21T00:00:00Z', changed: '2026-12-21T00:00:00Z', email: customer.email as string | null, open: true,
  due_on: '2099-01-20', hold_reason: null as string | null, hold_until: null as string | null, told_at: null as string | null, notify: null as string | null};

const invited = new WeakSet<Page>();
async function signIn(page: Page, access: 'none' | 'verify' | 'open', aal = 'aal2', requests = [request], direct = false) {
  const calls: Call[] = [];
  const store = {
    review: {enabled:false, version:0, until:null},
    accounts: {total: 2, rows: [{...customer}, {...customer, id: identity(1), email: 'person1@example.test', owner: true, until: '2099-12-23T00:00:00Z', last_seen: '2026-12-23T00:00:00Z'}]},
    requests: requests.map(item => ({...item})), ai: {designs: true, help: true, backgrounds: false, daily_limit: null, used: 4}, history: [] as object[],
  };
  const fail = {code: ''};
  const reports = [{id: 2, at: '2026-12-24T08:00:00Z', feature: 'chat', reason: 'unsafe', note: 'This is not legal here', answer: 'Send the client a threat.\nThen wait.'},
    {id: 1, at: '2026-12-23T08:00:00Z', feature: 'terms', reason: 'wrong', note: '', answer: 'Deposit first'}];
  const session = await prepare(page);
  const user = {id: identity(1), email: 'person1@example.test', role: 'authenticated', aud: 'authenticated', app_metadata: {}, user_metadata: {}};
  const grant = (aal:string) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: user.id, aal, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  let token = grant(aal);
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
    if (name === 'console_requests') return route.fulfill({json: store.requests});
    if (name === 'console_ai_reports') return route.fulfill({json: reports});
    if (fail.code) return route.fulfill({status: 400, json: {code: fail.code, message: 'private database detail'}});
    if (name === 'console_set_access') {
      const row = store.accounts.rows.find(item => item.id === body.p_account);
      if (row) row.until = body.p_term === 'end' ? null : '2099-01-23T00:00:00Z';
      store.history = [{id: 1, at: '2026-12-23T04:00:00Z', action: 'access_given', detail: '2099-01-23', email: customer.email}];
    }
    if (name === 'console_set_review_access') {
      store.review = {...store.review, enabled:body.p_on === true, version:store.review.version + 1};
      store.history.unshift({id:store.review.version, at:'2026-12-28T12:00:00Z', action:body.p_on?'review_on':'review_off', detail:'review', email:null});
    }
    if (name === 'console_set_ai') store.ai = {...store.ai, [String(body.p_feature)]: body.p_on};
    const change = (values: Partial<typeof request>) => { store.requests = store.requests.map(item => item.id === body.p_request ? {...item, ...values} : item); };
    if (name === 'console_move_request') change({status: String(body.p_to), open: body.p_to === 'in_review'});
    if (name === 'console_hold_request') change({hold_reason: body.p_reason as string | null, hold_until: body.p_until as string | null});
    if (name === 'console_person_told') change({notify: null, told_at: '2026-12-25T00:00:00Z'});
    return route.fulfill({json: null});
  });
  if (!direct) {
    await session.login();
    await page.getByText('Skip for now').click();
  }
  if (access === 'open') {
    invited.add(page);
    const factor = {id:identity(103),status:'verified',factor_type:'totp',friendly_name:'Developer'};
    const enrolled = {...user,factors:[factor]};
    await page.route('https://vayad-fixture.supabase.co/auth/v1/user', r=>r.fulfill({json:enrolled}));
    await page.route('**/auth/v1/factors/*/challenge', r=>r.fulfill({json:{id:'synthetic-challenge',type:'totp',expires_at:2147483647}}));
    await page.route('**/auth/v1/token?grant_type=password', r=>r.fulfill({json:{
      user:enrolled,access_token:token,refresh_token:'test',token_type:'bearer',expires_in:3600}}));
    await page.route('**/auth/v1/factors/*/verify', r=>{
      if (r.request().postDataJSON().code!=='789123') return r.fulfill({status:422,json:{msg:'incorrect'}});
      token=grant('aal2');
      return r.fulfill({json:{user:enrolled,access_token:token,refresh_token:'test',token_type:'bearer',expires_in:3600}});
    });
  }
  return {calls, fail, store, revoke:()=>{access='none';}};
}
async function unlock(page: Page) {
  await page.getByLabel('Authenticator code').fill('789123');
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page.getByRole('heading',{name:'Overview'})).toBeVisible();
  await page.getByRole('radio',{name:'Accounts',exact:true}).click();
}
async function open(page: Page) {
  await page.goto('/owner');
  if (invited.has(page)) await unlock(page);
}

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
  await expect(page).toHaveURL(/\/owner$/);
  await unlock(page);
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

const sent = (calls: Call[]) => calls.filter(call => !['console_access', 'console_read', 'console_requests'].includes(call.name));

test('a deletion is reviewed here, carried out by the command, and ends when the person is told', async ({page}) => {
  const {calls, store} = await signIn(page, 'open');
  await open(page);
  await page.getByRole('radio', {name: 'Privacy (1)'}).click();
  const row = page.getByRole('list', {name: 'To do'}).getByRole('button', {name: /Delete account/});
  await expect(row).toContainText('Due Jan 20, 2099');
  await row.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Start review'}).click();
  await row.click();
  // While the account exists there is no way to call it done.
  await expect(dialog.getByText(request.id, {exact: true})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Copy request number'})).toBeVisible();
  await expect(dialog.getByRole('button', {name: /Complete/})).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Close', exact: true}).click();

  store.requests = store.requests.map(item => ({...item, status: 'completed', open: false, email: null, notify: customer.email}));
  await page.reload();
  await unlock(page);
  await page.getByRole('radio', {name: 'Privacy (1)'}).click();
  await row.click();
  const link = await dialog.getByRole('link', {name: 'Write the email'}).getAttribute('href') ?? '';
  expect(link.startsWith('mailto:' + encodeURIComponent(customer.email) + '?subject=')).toBe(true);
  expect(decodeURIComponent(link)).toContain('as you asked on Dec 21, 2026');
  await dialog.getByRole('button', {name: 'I’ve told them'}).click();
  await expect(page.getByText('Marked as told. Their address is removed.')).toBeVisible();
  await expect(page.getByRole('radio', {name: 'Privacy', exact: true})).toBeVisible();
  await page.getByText('Done (1)').click();
  await expect(page.getByText('Deleted account')).toBeVisible();
  await expect(page.getByText(customer.email)).toHaveCount(0);
  expect(sent(calls).map(call => [call.name, call.body])).toEqual([
    ['console_move_request', {p_request: request.id, p_from: 'received', p_to: 'in_review'}], ['console_person_told', {p_request: request.id}]]);
});

test('a hold has a reason and a day to look again, and blocks completion until it is released', async ({page}) => {
  const {calls} = await signIn(page, 'open', 'aal2', [{...request, kind: 'erasure', status: 'in_review'}]);
  await open(page);
  await page.getByRole('radio', {name: 'Privacy (1)'}).click();
  const row = page.getByRole('button', {name: /Erase or block data/});
  await row.click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Put on hold…'}).click();
  await expect(dialog.getByRole('button', {name: 'Put on hold', exact: true})).toBeDisabled();
  await dialog.getByLabel('Why it has to wait').selectOption({label: 'An open dispute'});
  await dialog.getByLabel('Look at it again on').fill('2027-02-01');
  await dialog.getByRole('button', {name: 'Put on hold', exact: true}).click();
  await expect(row).toContainText('On hold');
  await row.click();
  await expect(dialog.getByText('Feb 1, 2027')).toBeVisible();
  await expect(dialog.getByRole('button', {name: /Complete/})).toHaveCount(0);
  await dialog.getByRole('button', {name: 'Release the hold'}).click();
  await row.click();
  // Nothing is chosen in advance: a result takes two presses.
  await dialog.getByRole('button', {name: 'Complete…'}).click();
  await expect(dialog.getByText('Only after the data is removed or blocked', {exact: false})).toBeVisible();
  await dialog.getByRole('button', {name: 'Mark as completed'}).click();
  await expect(page.getByText('Nothing is waiting for you')).toBeVisible();
  expect(sent(calls).map(call => call.body)).toEqual([
    {p_request: request.id, p_reason: 'dispute', p_until: '2027-02-01'}, {p_request: request.id, p_reason: null, p_until: null},
    {p_request: request.id, p_from: 'in_review', p_to: 'completed'}]);
});

test('late requests are marked, and a refused result is explained without database details', async ({page}) => {
  const {fail} = await signIn(page, 'open', 'aal2', [{...request, status: 'in_review', email: null, due_on: '2026-01-02'}, {...request, id: identity(9), kind: 'access'}]);
  await open(page);
  await page.getByRole('radio', {name: 'Privacy (2)'}).click();
  const late = page.getByRole('list', {name: 'To do'}).getByRole('button').first();
  await expect(late).toContainText('Late');
  fail.code = '23514';
  await late.click();
  await page.getByRole('dialog').getByRole('button', {name: 'Complete…'}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Mark as completed'}).click();
  await expect(page.getByText('Not possible yet. The account still exists, or the request is on hold.')).toBeVisible();
  await expect(page.getByText('private database detail')).toHaveCount(0);
});

for (const [name, width, height, theme] of [['phone', 320, 640, 'light'], ['desktop', 1440, 900, 'dark']] as const) {
  test(`the console fits a ${name} in ${theme}`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
    await signIn(page, 'open');
    await open(page);
    for (const tab of ['Overview', 'Accounts', 'AI', 'Privacy (1)', 'History']) {
      await page.getByRole('radio', {name: tab, exact: true}).click();
      if (tab==='Overview') {
        await expect(page.getByText('Vayad service',{exact:true})).toBeVisible();
        await expect(page.locator('.owner-summary .grouped-label')).toHaveCSS('display','grid');
      }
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

test('review access persists, records both changes and ignores stale writes',async({page})=>{
  const {calls,fail}=await signIn(page,'open');
  await open(page);
  const toggle=page.getByRole('switch',{name:'Reviewer access'});
  await expect(toggle).toBeVisible({timeout:5000});
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await page.screenshot({path:test.info().outputPath('review-enabled.png')});
  await page.getByRole('radio',{name:'History'}).click();
  await expect(page.getByText('Reviewer access turned on',{exact:true})).toBeVisible();
  await page.getByRole('radio',{name:'Accounts'}).click();
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  expect(calls.filter(item=>item.name==='console_set_review_access').map(item=>item.body))
    .toEqual([{p_on:true,p_version:0},{p_on:false,p_version:1}]);
  fail.code='40001';
  await toggle.click();
  await expect(page.getByText('This changed since the page loaded.',{exact:false})).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await page.getByRole('radio',{name:'History'}).click();
  await expect(page.getByText('Reviewer access turned off',{exact:true})).toBeVisible();
});

test('owner URL cannot open with just a previous session, wrong code, Back or a reload', async ({page})=>{
  const {calls}=await signIn(page,'open');
  await page.goto('/owner');
  await expect(page.getByLabel('Authenticator code')).toBeVisible({timeout:6000});
  await expect(page.getByLabel('Search accounts')).toHaveCount(0);
  await page.screenshot({path:test.info().outputPath('owner-mfa.png')});
  await page.getByLabel('Authenticator code').fill('111111');
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page.getByRole('alert')).toBeVisible();
  expect(calls.filter(c=>c.name!=='console_access')).toEqual([]);
  await unlock(page);
  await expect(page.getByLabel('Search accounts')).toBeVisible();
  await page.getByRole('button',{name:'Lock console'}).click();
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  await expect(page.getByText(customer.email)).toHaveCount(0);
  const count=calls.filter(c=>c.name==='console_read').length;
  await page.reload();
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  expect(calls.filter(c=>c.name==='console_read')).toHaveLength(count);
  await page.getByRole('button',{name:'Sign out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect(page).toHaveURL(/\/owner$/);
});

test('a signed-out owner URL is separate from the guest and invoice shells', async ({page})=>{
  await page.goto('/owner?tab=accounts#settings/console');
  await expect(page.getByLabel('Email address')).toBeVisible({timeout:6000});
  await expect(page.getByLabel('Password',{exact:true})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('owner-signin.png')});
  await expect(page.getByText('Continue as guest')).toHaveCount(0);
  await expect(page.getByLabel('Search accounts')).toHaveCount(0);
});

for (const method of ['password','email'] as const) {
  test(`direct ${method} sign-in needs fresh MFA and losing the role locks the console`, async ({page})=>{
    const {calls,revoke}=await signIn(page,'open','aal1',[request],true);
    await page.goto('/owner/');
    await page.getByLabel('Email address').fill('person1@example.test');
    if (method==='password') {
      await page.getByLabel('Password',{exact:true}).fill('fixture');
    } else {
      await page.route('**/auth/v1/otp',route=>{
        expect(route.request().postDataJSON().create_user).toBe(false);
        return route.fulfill({json:{}});
      });
      await page.getByRole('button',{name:'Use an email code'}).click();
      await page.getByRole('button',{name:'Email me a code'}).click();
      await page.getByLabel('Email code',{exact:true}).fill('123456');
    }
    await page.getByRole('button',{name:'Continue'}).click();
    await expect(page.getByLabel('Authenticator code')).toBeVisible();
    expect(calls).toEqual([]);
    await unlock(page);
    await expect(page.getByLabel('Search accounts')).toBeVisible();
    revoke();
    await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
    await expect(page.getByLabel('Authenticator code')).toBeVisible();
    await expect(page.getByLabel('Search accounts')).toHaveCount(0);
    const reads=calls.filter(c=>c.name==='console_read').length;
    await page.getByLabel('Authenticator code').fill('789123');
    await page.getByRole('button',{name:'Verify code'}).click();
    await expect(page.getByRole('heading',{name:'This page isn’t available'})).toBeVisible();
    expect(calls.filter(c=>c.name==='console_read')).toHaveLength(reads);
  });
}

test('the previous settings URL and an expired lock both require a new challenge',async ({page})=>{
  const {calls}=await signIn(page,'open');
  await page.clock.install();
  await page.goto('/#settings/console');
  await expect(page).toHaveURL(/\/owner$/);
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  expect(calls.some(c=>c.name==='console_read')).toBe(false);
  await unlock(page);
  await expect(page.getByLabel('Search accounts')).toBeVisible();
  await page.clock.fastForward(15*60_000+100);
  await expect(page.getByLabel('Authenticator code')).toBeVisible();
  await expect(page.getByLabel('Search accounts')).toHaveCount(0);
});
