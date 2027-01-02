import {expect, test, type Page} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

/* The database is the authority and has its own tests (supabase/tests/owner-console.sql). These check
   who is asked, what is sent, and that the page shows only stored results. */

type Call = {name: string; body: Record<string, unknown>};
const customer = {source: 'none', id: identity(7), email: 'studio.with.a.long.address@example.test', joined: '2026-12-20T00:00:00Z', last_seen: null as string | null, until: null as string | null, owner: false};
const request = {id: identity(8), kind: 'account_deletion', status: 'received', received: '2026-12-21T00:00:00Z', changed: '2026-12-21T00:00:00Z', email: customer.email as string | null, open: true,
  due_on: '2099-01-20', hold_reason: null as string | null, hold_until: null as string | null, told_at: null as string | null, notify: null as string | null};

const invited = new WeakSet<Page>();
async function signIn(page: Page, access: 'none' | 'verify' | 'open', aal = 'aal2', requests = [request], direct = false) {
  const calls: Call[] = [];
  const store = {
    releases:['web','android','ios','ipados','macos'].map(platform=>({platform,kind:'off',message:'',version:null,revision:0,changed:null})),
    accounts: {total: 2, rows: [{...customer}, {...customer, id: identity(1), email: 'person1@example.test', owner: true, source: 'owner', started: '2026-12-23T00:00:00Z', plan: 'annual', until: '2099-12-23T00:00:00Z', last_seen: '2026-12-23T00:00:00Z'}]},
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
    if (name === 'console_publish') {
      const row=store.releases.find(r=>r.platform===body.p_platform)!;
      Object.assign(row,{kind:body.p_kind,message:body.p_message,version:body.p_version,revision:row.revision+1});
    }
    if (name === 'console_set_access') {
      const row = store.accounts.rows.find(item => item.id === body.p_account);
      if (row) Object.assign(row, {source: 'owner', plan: body.p_term === 'month' ? 'monthly' : 'annual',
        started: '2026-12-23T00:00:00Z', until: body.p_term === 'end' ? null : '2099-01-23T00:00:00Z'});
      store.history = [{id: 1, at: '2026-12-23T04:00:00Z', action: 'access_given', detail: '2099-01-23', email: customer.email}];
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
  await expect(page.getByText('Reviewer access')).toHaveCount(0);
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
    for (const tab of ['Overview', 'Accounts', 'Releases', 'AI', 'Privacy (1)', 'History']) {
      await page.getByRole('radio', {name: tab, exact: true}).click();
      if (tab==='Overview') {
        await expect(page.getByText('Vayad service',{exact:true})).toBeVisible();
        await expect(page.locator('.owner-summary')).toHaveCSS('display','grid');
      } else if (tab==='Accounts') {
        await expect(page.locator('.grouped-label').filter({hasText:customer.email})).toHaveCSS('display','grid');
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

test('the signed-out owner URL offers only email sign-in', async ({page})=>{
  await page.goto('/owner?tab=accounts#settings/console');
  await expect(page.getByLabel('Email address')).toBeVisible({timeout:6000});
  await expect(page.locator('input[type="password"]')).toHaveCount(0);
  await expect(page.getByText(/password/i)).toHaveCount(0);
  await expect(page.getByRole('button',{name:'Email me a code'})).toBeVisible();
  await page.screenshot({path:test.info().outputPath('owner-signin.png')});
  await expect(page.getByText('Continue as guest')).toHaveCount(0);
  await expect(page.getByLabel('Search accounts')).toHaveCount(0);
});

test('a rejected email code cannot reach MFA and the owner can change the address', async ({page})=>{
  const {calls}=await signIn(page,'open','aal1',[request],true);
  await page.route('**/auth/v1/verify',route=>{
    expect(route.request().postDataJSON()).toMatchObject({type:'email',email:'person1@example.test',token:'123456'});
    return route.fulfill({status:403,json:{msg:'private provider error'}});
  });
  await page.goto('/owner');
  const email=page.getByLabel('Email address');
  await email.fill('person1@example.test');
  await page.getByRole('button',{name:'Email me a code'}).click();
  await expect(email).toBeDisabled();
  await page.getByLabel('Email code',{exact:true}).fill('123456');
  await page.getByRole('button',{name:'Continue'}).click();
  await expect(page.getByRole('alert')).toContainText('Couldn’t sign in');
  await expect(page.getByText('private provider error')).toHaveCount(0);
  await expect(page.getByLabel('Authenticator code')).toHaveCount(0);
  expect(calls).toEqual([]);
  await page.getByRole('button',{name:'Change email'}).click();
  await expect(email).toBeEditable();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page.getByLabel('Email code',{exact:true})).toHaveCount(0);
});

test('an existing account needs an email code and fresh MFA and losing the role locks the console', async ({page})=>{
  const {calls,revoke}=await signIn(page,'open','aal1',[request],true);
  await page.goto('/owner/');
  await page.getByLabel('Email address').fill('person1@example.test');
  await page.route('**/auth/v1/otp',route=>{
    expect(route.request().postDataJSON()).toMatchObject({email:'person1@example.test',create_user:false});
    return route.fulfill({json:{}});
  });
  await page.getByRole('button',{name:'Email me a code'}).click();
  await page.getByLabel('Email code',{exact:true}).fill('123456');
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

test('owner previews a version notice, publishes it and withdraws it using the stored revision', async ({page})=>{
  const {calls}=await signIn(page,'open');
  await open(page);
  await page.getByRole('radio',{name:'Releases'}).click();
  await page.getByRole('button',{name:'Android'}).click();
  await page.getByLabel('Version', {exact:true}).fill('0.1.0');
  await page.getByLabel('Message', {exact:true}).fill('Service resumes at 16:00 UTC.');
  await page.getByRole('button',{name:'Review notice'}).click();
  expect(calls.some(c=>c.name==='console_publish')).toBe(false);
  await page.getByRole('dialog').getByRole('button',{name:'Publish notice'}).click();
  await expect(page.getByText('Android notice published.')).toBeVisible();
  expect(calls.find(c=>c.name==='console_publish')?.body).toEqual({p_platform:'android',p_kind:'info',p_message:'Service resumes at 16:00 UTC.',p_version:'0.1.0',p_seen:0});
  await page.getByRole('button',{name:'Withdraw notice'}).click();
  await page.getByRole('dialog').getByRole('button',{name:'Withdraw notice'}).click();
  await expect(page.getByText('Android notice withdrawn.')).toBeVisible();
  expect(calls.filter(c=>c.name==='console_publish').at(-1)?.body).toMatchObject({p_kind:'off',p_seen:1});
});

for (const source of [undefined, 'none']) test('an unconfirmed subscription source stays read only (' + source + ')', async ({page}) => {
  const {store, calls} = await signIn(page, 'open');
  Object.assign(store.accounts.rows[0]!, {source, until: '2099-01-23T00:00:00Z'});
  await open(page);
  await page.getByRole('button', {name: new RegExp(customer.email)}).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Add access'})).toHaveCount(0);
  await expect(dialog.getByRole('radio', {name: 'End access'})).toHaveCount(0);
  await expect(dialog).toContainText('Check the subscription source');
  expect(calls.some(call => call.name === 'console_set_access')).toBe(false);
});

test('an externally managed plan is read only',async({page})=>{
  const {store,calls}=await signIn(page,'open');
  Object.assign(store.accounts.rows[0]!,{source:'external',plan:'annual',until:'2099-01-23T00:00:00Z'});
  await open(page);
  await page.getByRole('button',{name:new RegExp(customer.email)}).click();
  await expect(page.getByRole('dialog')).toContainText('Managed outside Vayad');
  await expect(page.getByRole('radio',{name:'End access'})).toHaveCount(0);
  expect(calls.some(c=>c.name==='console_set_access')).toBe(false);
});

for(const paid of [true,false])for(const android of [true,false])test((android?'Android':'Web')+(paid?' Premium':' Free')+' displays the release notice only after sign-in',async({page})=>{
  if(android)await page.addInitScript(()=>{
    let value:string|null=null;
    const vault={read:async()=>({value}),write:async(input:{value:string})=>{value=input.value;},clear:async()=>{value=null;}};
    Object.assign(window,{Capacitor:{getPlatform:()=> 'android',Plugins:{VayadSecureSession:vault}}});
  });
  const requests:unknown[]=[];
  await page.route('**/rest/v1/rpc/release_notice',route=>{
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    requests.push(route.request().postDataJSON());
    return route.fulfill({json:{kind:'info',revision:2,message:'<strong>Welcome</strong>'}});
  });
  const session=await prepare(page,paid);
  expect(requests).toEqual([]);
  await session.login();
  await page.getByText('Skip for now').click();
  const notice=page.getByLabel('Vayad notice');
  await expect(notice).toContainText('<strong>Welcome</strong>');
  expect(requests[0]).toEqual({p_platform:android?'android':'web',p_version:expect.stringMatching(/^\d+\.\d+\.\d+$/)});
  await notice.getByRole('button',{name:'Dismiss notice'}).click();
  await expect(notice).toHaveCount(0);
});

test('an owner pending deletion is sent to recovery before any console data loads',async({page})=>{
  const {calls}=await signIn(page,'open','aal1',[],true);
  await page.route('**/rpc/account_deletion_status',r=>r.fulfill({json:{status:'pending',request_id:identity(12),
    delete_at:'2099-10-11T11:12:13.000Z',can_reactivate:true,ready:true}}));
  await page.goto('/owner');
  await page.getByLabel('Email address').fill('person1@example.test');
  await page.getByRole('button',{name:'Email me a code'}).click();
  await page.getByLabel('Email code',{exact:true}).fill('123456');
  await page.getByRole('button',{name:'Continue'}).click();
  await page.getByLabel('Authenticator code').fill('789123');
  await page.getByRole('button',{name:'Verify code'}).click();
  await expect(page.getByRole('link',{name:'Review account recovery'})).toBeVisible();
  expect(calls.some(c=>c.name==='console_read')).toBe(false);
});
