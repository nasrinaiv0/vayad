import {expect, test, type Page} from '@playwright/test';
import {settled} from './helpers';
import AxeBuilder from '@axe-core/playwright';
import {identity, prepare, skipSetupToHome} from './sessionFixture';

/* Follow-ups send mail without asking again, so each case records what the person agreed to and what was asked of the service. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const VERSION = '2026-12-23';
const PROVIDERS = ['gmail', 'outlook', 'yahoo', 'icloud', 'other'];
const box = (n: number, provider: string, address: string, extra = {}) =>
  ({id: identity(600 + n), provider, address, ready: true, connected_at: '2026-12-23T08:00:00+00:00', reads_version: null as string | null, ...extra});
const item = (n: number, extra = {}) => ({id: identity(700 + n), mailbox: 'studio@yahoo.com', client: `client${n}@example.test`, label: `EST-${n}`, amount: 'PHP 1,250.00',
  due_date: '2027-01-10', status: 'active', reason: null, problem: null, checked_at: null, more_time_at: null, pay_on: null, created_at: '2026-12-23T08:00:00+00:00',
  next_on: '2027-01-07', last_sent_on: null, ...extra});
type Box = ReturnType<typeof box>;
type Item = ReturnType<typeof item>;

async function open(page: Page, {boxes = [] as Box[], items = [] as Item[], configured = true, start = '/#automation'} = {}) {
  const world = {boxes: [...boxes], items: [...items], paused: false, calls: [] as {path: string; body: unknown}[], refuse: null as {status: number; detail: string} | null};
  const fixture = await prepare(page, true);
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, complete_drafts_configured: true,
      personal_summary_configured: true, mailboxes_configured: true, follow_ups_configured: configured}});
  });
  await page.context().route(/\/api\/v1\/(mailboxes|follow-ups)(\/.*)?$/, route => {
    const request = route.request();
    expect(request.headers().authorization).toMatch(/^Bearer /);
    const path = new URL(request.url()).pathname.replace('/api/v1', '');
    const list = () => ({available: true, version: VERSION, paused: world.paused, providers: PROVIDERS, items: world.items});
    if (request.method() === 'GET') return route.fulfill({json: path === '/mailboxes' ? {providers: PROVIDERS.map(id => ({id, available: true})), items: world.boxes} : list()});
    const body = request.postDataJSON() as Record<string, unknown>;
    world.calls.push({path, body});
    if (world.refuse) return route.fulfill({status: world.refuse.status, json: {detail: world.refuse.detail}});
    if (path.endsWith('/authorize')) return route.fulfill({json: {authorization_url: 'https://accounts.google.com/o/oauth2/v2/auth?state=' + 'S'.repeat(43)}});
    if (path === '/mailboxes/gmail/complete') { const made = box(8, 'gmail', 'studio@example.test', {reads_version: VERSION}); world.boxes.push(made); return route.fulfill({json: made}); }
    if (path === '/mailboxes/password') { const made = box(9, body.provider as string, body.address as string); world.boxes.push(made); return route.fulfill({json: made}); }
    if (path.startsWith('/follow-ups/mailboxes/')) { const found = world.boxes.find(b => path.endsWith(b.id))!; found.reads_version = VERSION; return route.fulfill({json: found}); }
    if (path === '/follow-ups/pause-all') { world.paused = body.paused === true; return route.fulfill({json: list()}); }
    const [, , id, action] = path.split('/');
    world.items = action === 'remove' ? world.items.filter(i => i.id !== id)
      : world.items.map(i => i.id === id ? {...i, status: action === 'pause' ? 'paused' : 'active', reason: action === 'pause' ? 'person' : null} as Item : i);
    return route.fulfill({json: list()});
  });
  await fixture.login();
  await skipSetupToHome(page);
  await page.goto(start);
  return {world, section: page.getByRole('region', {name: 'Follow up automatically'})};
}
const accept = (page: Page) => page.getByRole('dialog', {name: 'Let Vayad follow up for you'});

test('Google is opened for reading only after the page is accepted', async ({page}) => {
  await page.route('https://accounts.google.com/**', route => route.fulfill({contentType: 'text/html', body: 'Google'}));
  const {world, section} = await open(page);
  await expect(section.locator('.empty-art')).toBeVisible();
  await section.getByRole('button', {name: 'Turn on follow-ups'}).click();
  await page.getByRole('dialog', {name: 'Choose your mailbox'}).getByRole('button', {name: 'Gmail'}).click();
  const sheet = accept(page), go = sheet.getByRole('button', {name: 'Continue to Google'});
  await expect(sheet).toContainText('Look at emails from anyone else');
  await expect(sheet).toContainText('Google will describe this as access to read your mailbox');
  await expect(go).toBeDisabled();
  expect(world.calls).toEqual([]);
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  await sheet.getByRole('switch').click();
  await go.click();
  await expect(page).toHaveURL(/accounts\.google\.com/);
  expect(world.calls).toEqual([{path: '/mailboxes/gmail/authorize', body: {follow_ups: VERSION}}]);
  await page.goto('/?mail_provider=gmail&mail_code=one-time&mail_state=' + 'S'.repeat(43));
  await expect(page).toHaveURL(/#automation$/);
  await expect(section).toContainText('Nothing to follow up yet');
  await expect(section.getByRole('switch', {name: 'Send follow-ups'})).toBeChecked();
  expect(world.calls.at(-1)).toEqual({path: '/mailboxes/gmail/complete', body: {code: 'one-time', state: 'S'.repeat(43)}});
});

test('a new app password mailbox is connected first and then accepted', async ({page}) => {
  const {world, section} = await open(page);
  await section.getByRole('button', {name: 'Turn on follow-ups'}).click();
  await page.getByRole('dialog', {name: 'Choose your mailbox'}).getByRole('button', {name: 'Yahoo Mail'}).click();
  const connect = page.getByRole('dialog', {name: 'Connect Yahoo Mail'});
  await connect.getByLabel('Email address').fill('studio@yahoo.com');
  await connect.getByLabel('App password').fill('abcd');
  await connect.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(accept(page)).toContainText('This password can open your whole mailbox');
  await accept(page).getByRole('switch').click();
  await accept(page).getByRole('button', {name: 'Turn on follow-ups'}).click();
  await expect(section).toContainText('Nothing to follow up yet');
  expect(world.calls.at(-1)).toEqual({path: `/follow-ups/mailboxes/${identity(609)}`, body: {version: VERSION}});
});

test('another mail server also needs its incoming address, and a refusal stays on the page', async ({page}) => {
  const {world, section} = await open(page, {boxes: [box(1, 'other', 'me@studio.example')]});
  await section.getByRole('button', {name: 'Turn on follow-ups'}).click();
  await page.getByRole('button', {name: /me@studio\.example/}).click();
  await accept(page).getByRole('switch').click();
  await accept(page).getByRole('button', {name: 'Turn on follow-ups'}).click();
  await expect(accept(page).getByRole('alert')).toContainText('imap.example.com');
  expect(world.calls).toEqual([]);
  await accept(page).getByLabel('Incoming mail server').fill('imap.studio.example');
  world.refuse = {status: 422, detail: 'The mailbox didn’t accept this app password for reading.'};
  await accept(page).getByRole('button', {name: 'Turn on follow-ups'}).click();
  await expect(accept(page).getByRole('alert')).toContainText('didn’t accept');
  expect(world.calls.at(-1)?.body).toEqual({version: VERSION, incoming: 'imap.studio.example'});
});

test('each answer is explained, and pausing, continuing and removing work', async ({page}) => {
  const {world, section} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {reads_version: VERSION})], items: [item(1), item(2, {status: 'paused', reason: 'question'}),
    item(3, {more_time_at: '2027-01-07T01:00:00+00:00', next_on: '2027-01-14'}), item(4, {pay_on: '2027-01-20', next_on: '2027-01-20'}), item(5, {status: 'ended', reason: 'finished', next_on: null})]});
  for (const text of ['Next reminder', 'They have a question. Paused', 'Asked for more time. Next', 'Will pay', 'Follow-up finished']) await expect(section).toContainText(text);
  await settled(page);
  expect((await new AxeBuilder({page}).include('.follow-ups').analyze()).violations).toEqual([]);
  await section.getByRole('button', {name: /client1@/}).click();
  await page.getByRole('dialog', {name: 'EST-1'}).getByRole('button', {name: 'Pause'}).click();
  await expect(section.getByRole('button', {name: /client1@/})).toContainText('Paused by you');
  await section.getByRole('button', {name: /client2@/}).click();
  await expect(page.getByRole('dialog', {name: 'EST-2'})).toContainText('Read their email first');
  await page.getByRole('dialog', {name: 'EST-2'}).getByRole('button', {name: 'Remove'}).click();
  await page.getByRole('dialog', {name: 'Remove this follow-up?'}).getByRole('button', {name: 'Remove'}).click();
  await expect(section.getByRole('button', {name: /client2@/})).toHaveCount(0);
  await section.getByRole('switch', {name: 'Send follow-ups'}).click();
  await expect(section).toContainText('Everything is paused');
  expect(world.calls.map(call => call.path)).toEqual([`/follow-ups/${identity(701)}/pause`, `/follow-ups/${identity(702)}/remove`, '/follow-ups/pause-all']);
  await page.setViewportSize({width: 320, height: 640});
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('paused delivery problems explain the next check without promising another attempt', async ({page}) => {
  const failures = ['unknown', 'check_failed', 'send_failed'];
  const {section} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {reads_version: VERSION})],
    items: failures.map((problem, n) => item(n + 1, {status: 'paused', reason: 'unclear', problem}))});
  await expect(section.getByRole('button', {name: /client1@/})).toContainText('Paused. Check your Sent folder');
  await expect(section.getByRole('button', {name: /client2@/})).toContainText('Couldn’t finish the check. Paused');
  await expect(section.getByRole('button', {name: /client3@/})).toContainText('Couldn’t send. Paused');
  await expect(section).not.toContainText('Trying again');
  await section.getByRole('button', {name: /client1@/}).click();
  const sheet = page.getByRole('dialog', {name: 'EST-1'});
  await expect(sheet).toContainText('Check the invoice and any replies before continuing.');
  await expect(sheet).not.toContainText('Read their email first');
  await page.setViewportSize({width: 320, height: 640});
  await settled(page);
  expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('a refusal and an uncertain last attempt do not imply a client reply or a successful send', async ({page}) => {
  const {section} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {reads_version: VERSION})],
    items: [item(1, {status: 'paused', reason: 'refused'}), item(2, {status: 'ended', reason: 'finished', problem: 'unknown'}),
      item(3, {status: 'paused', reason: 'person', problem: 'unknown'})]});
  await expect(section.getByRole('button', {name: /client2@/})).toContainText('Follow-up ended. Check your Sent folder');
  await expect(section.getByRole('button', {name: /client3@/})).toContainText('Paused. Check your Sent folder');
  await section.getByRole('button', {name: /client1@/}).click();
  const sheet = page.getByRole('dialog', {name: 'EST-1'});
  await expect(sheet).toContainText('Check the client’s address and your mailbox before continuing.');
  await expect(sheet).not.toContainText('Read their email first');
});

test('a client who wants no reminders stays paused, and the person hears why', async ({page}) => {
  const {world, section} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {reads_version: VERSION})], items: [item(1, {status: 'paused', reason: 'stop'})]});
  await section.getByRole('button', {name: /client1@/}).click();
  const dialog = page.getByRole('dialog', {name: 'EST-1'});
  await expect(dialog).toContainText('They don’t want reminders. Continue only if they told you they changed their mind.');
  world.refuse = {status: 409, detail: 'This client wants no reminders, so Vayad doesn’t email them either.'};
  await dialog.getByRole('button', {name: 'Continue'}).click();
  await expect(dialog.getByRole('alert')).toHaveText('This client wants no reminders, so Vayad doesn’t email them either.');
});

test('a mailbox that stopped working holds its reminders and asks for a new password before the page to accept', async ({page}) => {
  const {section} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {ready: false, reads_version: VERSION})], items: [item(1)]});
  await expect(section).toContainText('Reminders from studio@yahoo.com are waiting.');
  await section.getByRole('button', {name: 'Turn on again'}).click();
  const connect = page.getByRole('dialog', {name: 'Connect Yahoo Mail'});
  await expect(connect.getByLabel('Email address')).toHaveValue('studio@yahoo.com');
  await connect.getByLabel('App password').fill('efgh');
  await connect.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(accept(page)).toBeVisible();
});

test('nothing is offered until follow-ups are set up', async ({page}) => {
  const {section, world} = await open(page, {configured: false});
  await expect(page.getByRole('heading', {name: 'Automation', exact: true})).toBeVisible();
  await expect(section).toHaveCount(0);
  expect(world.calls).toEqual([]);
});

test('after an email went out, every date and message is approved before reminders start', async ({page}) => {
  const {world} = await open(page, {boxes: [box(1, 'yahoo', 'studio@yahoo.com', {reads_version: VERSION})], start: '/#home'});
  let plan: {email: unknown; plan: {reminders: {kind: string; on: string; text: string}[]; weekly: string; time_zone: string}} | undefined;
  let sent: unknown;
  await page.route('**/api/v1/draft/email/preview', route => route.fulfill({json: {sender: 'River Lane Studio', address: 'studio@yahoo.com', reply_to: 'studio@yahoo.com',
    subject: 'Estimate EST-7', attachment: 'estimate.pdf', pages: ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==']}}));
  await page.route('**/api/v1/draft/email', route => { sent = route.request().postDataJSON(); return route.fulfill({json: {status: 'accepted', to: 'accounts@example.test'}}); });
  await page.route('**/api/v1/follow-ups', route => {
    if (route.request().method() === 'GET') return route.fallback();
    plan = route.request().postDataJSON() as typeof plan;
    return route.fulfill({json: item(7)});
  });
  const issued = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), ['vayad.draft.' + identity(1), JSON.stringify({currency: 'PHP', clientName: 'Ana', issueDate: issued, termsDays: 30, notes: '',
    lines: [{description: 'Design review', quantity: '3', unit_price: '9.25'}], snapshot: {sender: {name: 'River Lane Studio', address: '', email: 'studio@example.test', phone: '', tax_id: '', website: ''},
      customer: {name: 'Ana', address: '', email: 'accounts@example.test', phone: '', tax_id: '', website: ''}, draft_number: 'EST-7'}})]);
  await page.goto('/#invoices/new');
  await page.reload();
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await page.getByRole('button', {name: 'Send', exact: true}).click();
  await page.getByRole('dialog', {name: 'Send'}).getByRole('button', {name: /^Email/}).click();
  await page.getByRole('button', {name: 'Send email'}).click();
  await page.getByRole('dialog', {name: 'Email sent'}).getByRole('button', {name: 'Follow up'}).click();
  const sheet = page.getByRole('dialog', {name: 'Follow up'});
  await expect(sheet.getByRole('switch')).toHaveCount(3);
  await sheet.getByRole('switch', {name: /3 days before/}).click();
  await sheet.getByText('Read and change the messages').click();
  await expect(sheet.getByRole('textbox')).toHaveCount(4);
  await sheet.getByLabel('If they ask for more time').fill('');
  await expect(sheet.getByRole('button', {name: 'Start follow-up'})).toBeDisabled();
  await sheet.getByLabel('If they ask for more time').fill('No problem, Ana.');
  await sheet.getByRole('button', {name: 'Start follow-up'}).click();
  await expect(page.getByRole('dialog', {name: 'Follow-up is on'})).toContainText('First reminder');
  expect(plan?.email).toEqual(sent);
  expect(plan?.plan.reminders.map(reminder => reminder.kind)).toEqual(['due', 'after']);
  expect(plan?.plan.reminders[0]?.text).toContain('Hi Ana,');
  expect(plan?.plan.weekly).toBe('No problem, Ana.');
  expect(world.calls).toEqual([]);
});

// ---- The client's page -----------------------------------------------------------------------------

const TOKEN = 'aB'.repeat(21) + '_';
const view = {business: 'River Lane Studio', label: 'EST-7', amount: 'PHP 1,250.00', due_date: '2027-01-10', pay_on: null as string | null, choices_left: 3, earliest: '2027-01-08', latest: '2027-03-08'};

async function visit(page: Page, lookup: {status?: number; json: object} = {json: view}) {
  const asked: {path: string; body: {token: string; date?: string}}[] = [];
  const others: string[] = [];
  page.on('request', request => { if (/\/(api|auth|rest)\//.test(request.url()) && !request.url().includes('/pay-date/')) others.push(request.url()); });
  await page.route('**/api/v1/pay-date/*', route => {
    const body = route.request().postDataJSON() as {token: string; date?: string};
    const path = new URL(route.request().url()).pathname.split('/').at(-1)!;
    asked.push({path, body});
    expect(route.request().headers().authorization).toBeUndefined();
    return route.fulfill(path === 'lookup' ? lookup : {json: {...view, pay_on: body.date, choices_left: 2}});
  });
  await page.goto('/#pay-date/' + TOKEN);
  return {asked, others};
}

test('a client chooses a date without an account, and opening the page changes nothing', async ({page}) => {
  const {asked, others} = await visit(page);
  await expect(page.getByRole('heading', {name: 'Choose when to pay'})).toBeVisible();
  await expect(page.getByRole('main')).toContainText('PHP 1,250.00');
  await expect(page.getByRole('main')).toContainText('takes no payment');
  expect(new Set(asked.map(call => call.path))).toEqual(new Set(['lookup']));
  await settled(page);
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  await page.getByRole('radio', {name: /In 14 days/}).click();
  await page.getByRole('button', {name: /^Pay on/}).click();
  await expect(page.getByRole('status')).toContainText('You chose');
  await expect(page.getByRole('main')).toContainText('twice more');
  await page.waitForTimeout(500); // the card's entrance
  await settled(page);
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  expect(asked.at(-1)).toEqual({path: 'choose', body: {token: TOKEN, date: '2027-01-21'}});
  expect(others).toEqual([]);
});

test('another date has to be inside the range', async ({page}) => {
  const {asked} = await visit(page);
  await page.getByRole('radio', {name: 'Another date'}).click();
  await page.getByLabel('Date', {exact: true}).fill('2027-06-01');
  await page.getByRole('button', {name: /^Pay on/}).click();
  await expect(page.getByRole('alert')).toContainText('Choose a date from');
  expect(asked.some(call => call.path === 'choose')).toBe(false);
});

test('a closed link and a failed load say what to do', async ({page}) => {
  await visit(page, {status: 404, json: {detail: 'This link is no longer open.'}});
  await expect(page.getByRole('heading', {level: 1, name: 'This link is no longer open'})).toBeVisible();
  await settled(page);
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
  await page.unroute('**/api/v1/pay-date/*');
  await page.route('**/api/v1/pay-date/*', route => route.fulfill({status: 503, json: {detail: 'This page is unavailable right now.'}}));
  await page.reload();
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
});
