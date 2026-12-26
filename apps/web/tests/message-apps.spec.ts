import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import type {components} from '../src/schema';
import {DIRK, estimate, inDays, plan, step, world} from './planFixture';
import {outside} from './sendFixture';

type Schema = components['schemas'];
type Apps = Schema['MessageApps'];
type Account = Schema['ConnectedAccount'];
type Sending = Schema['Sending'];
type Way = Schema['MessageWay']['way'];
test.use({baseURL: 'http://127.0.0.1:4174'});

const WAYS: readonly Way[] = ['telegram', 'whatsapp', 'line', 'sms'];
const PROVIDERS: Record<Way, Schema['NewAccount']['provider'][]> = {telegram: ['telegram'], whatsapp: ['whatsapp'], line: ['line'], sms: ['semaphore', 'twilio']};
const PAGE = 'https://vayad.example/#reminders/' + 'p'.repeat(43);
const account = (way: Way, more: Partial<Account> = {}): Account => ({way, provider: PROVIDERS[way][0]!, name: 'NasrinAI reminders', address: way === 'telegram' ? '@example_bot' : '@123abcde', details: {},
  state: 'ready', connected_at: '2026-12-20T01:02:03Z', replies_url: null, verify_code: null, ...more});
const text = (words: string) => `${words}\n\nInvoice INV-0103: PHP 4,000.00, due Dec 19, 2026\n\nNasrinAI Software Development\n\nReply STOP to stop these reminders.`;
const message = (position: number, more: Partial<Schema['PlannedSend']> = {}): Schema['PlannedSend'] => ({position, send_on: inDays((position - 1) * 7), channel: 'telegram', text: text(`Reminder ${position}`),
  by: 'vayad', why: null, sms_parts: null, open: true, result: null, result_at: null, ...more});

/** A small copy of the service. Every change is kept, so a test can read exactly what left the page. */
async function open(page: Page, {on = true, accounts = {} as Partial<Record<Way, Account>>, messages = [message(1), message(2)], refuse = ''} = {}) {
  const PLAN = plan(1, {number: 'INV-0103', steps: [step(1, 0, {channel: 'telegram'}), step(2, 7, {channel: 'telegram'})]});
  const state = {accounts, messages, refuse, asked: [] as Array<{path: string; body: unknown}>, sending: 'off' as Sending['state'], seen: 'a'.repeat(64)};
  const session = await world(page, {plans: [PLAN]});
  const apps = (): Apps => ({available: on, template_name: 'vayad_invoice_reminder', template_text: 'Hello {{1}}, this is a reminder from {{2}}.',
    ways: WAYS.map(way => ({way, providers: on ? PROVIDERS[way] : [], account: state.accounts[way] ?? null}))});
  const sending = (): Sending => ({plan_id: PLAN.id, client_id: DIRK.id, client: 'Dirk', label: 'Invoice INV-0103', amount: 'PHP 4,000.00', state: state.sending, approved_at: null, seen: state.seen, messages: state.messages});
  await page.context().route('**/api/v1/message-apps**', route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1/message-apps', '');
    expect(request.headers().authorization).toMatch(/^Bearer /);
    if (request.method() === 'GET') return route.fulfill({json: path ? sending() : apps()});
    state.asked.push({path, body: request.postDataJSON() as unknown});
    if (state.refuse) return route.fulfill({status: path.startsWith('/plans') ? 409 : 422, json: {detail: state.refuse}});
    const [, kind, , way] = path.split('/');
    if (!kind) {
      const {provider} = request.postDataJSON() as Schema['NewAccount'], made = WAYS.find(one => PROVIDERS[one].includes(provider))!;
      state.accounts = {...state.accounts, [made]: account(made, {provider, ...(made === 'line' ? {state: 'waiting' as const, replies_url: 'https://vayad.example/api/v1/message-apps/in/1'} : {})})};
    } else if (kind === 'clients') return route.fulfill({json: {client: 'Dirk', business: 'NasrinAI Software Development', ways: WAYS.map(one => ({way: one, state: one === way ? 'asked' : 'connect', since: null, link: one === way ? PAGE : null}))}});
    else if (kind === 'plans') { state.sending = path.endsWith('/stop') ? 'off' : 'on'; return route.fulfill({json: sending()}); }
    else state.accounts = Object.fromEntries(Object.entries(state.accounts).filter(([one]) => one !== kind));
    return route.fulfill({json: apps()});
  });
  await page.goto('/#settings/message-apps');
  await expect(page.getByRole('heading', {name: 'Message apps'}).first()).toBeVisible();
  return Object.assign(state, {session});
}
/** Colours are checked once the page stands still, not while it fades in. */
const clean = async (page: Page) => {
  await page.waitForFunction(() => document.getAnimations().every(({playState, timeline, effect}) => playState !== 'running' || timeline !== document.timeline ||
    effect?.getComputedTiming().iterations === Infinity));
  expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
};

test('while everything is switched off nothing can be connected, and sending by hand stays', async ({page}) => {
  await open(page, {on: false});
  await expect(page.getByText('Not available yet')).toHaveCount(4);
  await expect(page.getByText('It gets each reminder ready, and you send it.')).toBeVisible();
  await expect(page.getByRole('button', {name: /^(Telegram|WhatsApp|LINE|SMS)/})).toHaveCount(0);
  await expect(page.getByText('Vayad can’t send by itself in Messenger, Instagram and Viber.')).toBeVisible();
  await clean(page);
});

test('a Free account reads what these apps do today, not what they may do later', async ({page}) => {
  const {session} = await open(page, {on: false});
  session.setPaid(false);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.getByText('Skip for now').click();
  await expect(page.getByText('With Premium, Vayad gets each reminder ready on its day, and you send it from your own app. It can’t send by itself yet.')).toBeVisible();
  await expect(page.getByText('Vayad can send the reminders you approve', {exact: false})).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Compare plans'})).toBeVisible();
});

test('a bot is connected with its token, and the token is gone from the page', async ({page}) => {
  const state = await open(page);
  await page.getByRole('button', {name: /^Telegram/}).click();
  const sheet = page.getByRole('dialog', {name: 'Connect Telegram'});
  await expect(sheet.getByText('Telegram is free.')).toBeVisible();
  await expect(sheet.getByRole('link', {name: 'Open BotFather'})).toHaveAttribute('href', 'https://t.me/BotFather');
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(sheet.getByRole('alert')).toHaveText('Fill in every field first.');
  await clean(page);
  state.refuse = 'Telegram doesn’t know this token. Copy it again from BotFather.';
  await sheet.getByLabel('Bot token').fill(' 123:abc ');
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(sheet.getByRole('alert')).toHaveText(state.refuse);
  state.refuse = '';
  await sheet.getByRole('button', {name: 'Connect', exact: true}).click();
  await expect(sheet).toHaveCount(0);
  expect(state.asked.at(-1)).toEqual({path: '', body: {provider: 'telegram', fields: {token: '123:abc'}}});
  await expect(page.getByText('Telegram is connected.')).toBeVisible();
  await expect(page.getByRole('button', {name: /^Telegram NasrinAI reminders/})).toContainText('Connected');
  expect(await page.content()).not.toContain('123:abc');
});

test('LINE shows the address that is still missing there', async ({page}) => {
  const state = await open(page);
  await page.getByRole('button', {name: /^LINE/}).click();
  await page.getByLabel('Channel access token').fill('token');
  await page.getByLabel('Channel secret').fill('secret');
  await page.getByRole('button', {name: 'Connect', exact: true}).click();
  const sheet = page.getByRole('dialog', {name: 'LINE'});
  await expect(sheet.getByLabel('Address')).toHaveText('https://vayad.example/api/v1/message-apps/in/1');
  await clean(page);
  state.accounts = {line: account('line')};
  await sheet.getByRole('button', {name: 'Check again'}).click();
  await expect(sheet.getByText('Ready', {exact: true})).toBeVisible();
});

test('a Twilio number waits for a first reply, and a sender name can’t get one', async ({page}) => {
  const state = await open(page, {accounts: {sms: account('sms', {provider: 'twilio', address: '+15005550006', state: 'waiting', replies_url: 'https://vayad.example/api/v1/message-apps/in/4'})}});
  await page.getByRole('button', {name: /^SMS/}).click();
  const sheet = page.getByRole('dialog', {name: 'SMS'});
  await expect(sheet.getByText('Then send your number any text message.')).toBeVisible();
  await expect(sheet.getByLabel('Address')).toHaveText('https://vayad.example/api/v1/message-apps/in/4');
  state.accounts = {sms: account('sms', {provider: 'twilio', address: 'LUNA', replies_url: 'https://vayad.example/api/v1/message-apps/in/4'})};
  await sheet.getByRole('button', {name: 'Check again'}).click();
  await expect(sheet.getByText('Ready', {exact: true})).toBeVisible();
  await expect(sheet.getByLabel('Address')).toHaveCount(0);
  await expect(sheet.getByText('your clients have to say yes again')).toBeVisible();
});

test('SMS offers two services, and one tap forgets an account', async ({page}) => {
  const state = await open(page, {accounts: {whatsapp: account('whatsapp', {state: 'reconnect', details: {number: '+63 900 000 0009'}})}});
  await page.getByRole('button', {name: /^SMS/}).click();
  await page.getByRole('radio', {name: 'Twilio'}).click();
  await expect(page.getByLabel('Account SID')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: /^WhatsApp/}).click();
  const sheet = page.getByRole('dialog', {name: 'WhatsApp'});
  await expect(sheet).toContainText('+63 900 000 0009');
  await expect(sheet.getByRole('button', {name: 'Connect again'})).toBeVisible();
  await sheet.getByRole('button', {name: 'Disconnect'}).click();
  await expect(page.getByText('WhatsApp is disconnected.')).toBeVisible();
  expect(state.asked).toEqual([{path: '/whatsapp/disconnect', body: {}}]);
});

test('Send for me shows every text first, and counts only for what was shown', async ({page}) => {
  const state = await open(page, {accounts: {telegram: account('telegram')}, messages: [message(1), message(2), message(3, {channel: 'viber', by: 'you', why: 'other_app'})]});
  await page.getByRole('button', {name: /INV-0103 for Dirk/}).click();
  const sheet = page.getByRole('dialog', {name: 'Send for me'});
  await expect(sheet.getByText('Reminder 2')).toBeVisible();
  await expect(sheet.getByText('Viber has no automatic way')).toBeVisible();
  await expect(sheet.getByText('at most 3 messages in 7 days and 10 in 30 days')).toBeVisible();
  await clean(page);
  state.refuse = 'This changed. Check it again';
  await sheet.getByRole('button', {name: 'Send these for me'}).click();
  await expect(sheet.getByText('This changed. Check it again.')).toBeVisible();
  state.refuse = '';
  await sheet.getByRole('button', {name: 'Send these for me'}).click();
  await expect(sheet.getByRole('button', {name: 'I’ll send them myself'})).toBeVisible();
  await expect(sheet.getByRole('button', {name: 'Send these for me'})).toHaveCount(0);
  expect(state.asked.at(-1)!.body).toEqual({seen: 'a'.repeat(64), positions: [1, 2]});
  await sheet.getByRole('button', {name: 'I’ll send them myself'}).click();
  await expect(sheet.getByRole('button', {name: 'Send these for me'})).toBeVisible();
  expect(state.asked.at(-1)!.path).toMatch(/\/stop$/);
});

test('a client is asked with one tap, and nothing can be switched on before their yes', async ({page}) => {
  const state = await open(page, {accounts: {telegram: account('telegram')}, messages: [message(1, {by: 'you', why: 'ask'})]});
  await page.getByRole('button', {name: /INV-0103 for Dirk/}).click();
  const sheet = page.getByRole('dialog', {name: 'Send for me'});
  await expect(sheet.getByText('Dirk hasn’t said yes yet')).toBeVisible();
  await expect(sheet.getByRole('button', {name: 'Send these for me'})).toHaveCount(0);
  await sheet.getByRole('button', {name: 'Ask Dirk for a yes on Telegram'}).click();
  const ask = page.getByRole('dialog', {name: 'Ask Dirk'});
  await expect(ask).toContainText(PAGE);
  await clean(page);
  await ask.getByRole('button', {name: /^WhatsApp/}).click();
  const [opened = ''] = (await outside(page)).opened;
  expect(opened).toContain('https://wa.me/639000000001?text=');
  expect(decodeURIComponent(opened)).toContain(PAGE);
  await expect(ask.getByText('Opened in WhatsApp. Vayad can’t see what happens there.')).toBeVisible();
  await ask.getByRole('button', {name: 'Back'}).click();
  await expect(page.getByRole('dialog', {name: 'Send for me'})).toBeVisible();
  expect(state.asked).toEqual([{path: `/clients/${DIRK.id}/telegram`, body: {}}]);
});

test('what happened is said as it is known', async ({page}) => {
  const at = '2026-12-20T03:00:00Z';
  await open(page, {accounts: {telegram: account('telegram')}, messages: [message(1, {open: false, result: 'accepted', result_at: at}), message(2, {open: false, result: 'unknown', result_at: at}),
    message(3, {result: 'refused', result_at: at, by: 'you'}), message(4, {channel: 'sms', sms_parts: 2})]});
  await page.getByRole('button', {name: /INV-0103 for Dirk/}).click();
  const sheet = page.getByRole('dialog', {name: 'Send for me'});
  for (const said of ['Telegram accepted it on Dec 20', 'It’s unclear whether this one went out. Check in Telegram', 'Telegram didn’t take this one. You can send it yourself', 'This counts as 2 text messages.'])
    await expect(sheet.getByText(said)).toBeVisible();
  await expect(sheet.getByText(/delivered/i)).toHaveCount(0);
});

test('the panel and its sheets fit a small phone', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await open(page, {accounts: {telegram: account('telegram', {name: 'NasrinAI Software Development International reminders'})}});
  const wide = () => page.evaluate(() => Math.max(document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ...[...document.querySelectorAll('dialog[open] .sheet-body')].map(sheet => sheet.scrollWidth - sheet.clientWidth)));
  expect(await wide()).toBe(0);
  await page.getByRole('button', {name: /^WhatsApp/}).click();
  await expect(page.getByLabel('App secret')).toBeVisible();
  expect(await wide()).toBe(0);
  await page.keyboard.press('Escape');
  await page.getByRole('button', {name: /INV-0103 for Dirk/}).click();
  await expect(page.getByText('Reminder 2')).toBeVisible();
  expect(await wide()).toBe(0);
});

test('a client’s plan says who sends each reminder, and hands them over from there', async ({page}) => {
  const steps = [step(1, -7, {channel: 'telegram', status: 'sent', settled_at: `${inDays(-7)}T03:00:00Z`, automatic: true, result: 'accepted'}),
    step(2, 0, {channel: 'telegram', result: 'unknown'}), step(3, 7, {channel: 'telegram', automatic: true}), step(4, 30, {channel: 'viber'})];
  await world(page, {plans: [plan(1, {number: 'INV-0103', ready: null, steps})], estimates: [estimate(1, {number: 'INV-0103'}), estimate(2, {number: 'INV-0104'})]});
  await page.context().route('**/api/v1/capabilities', async route => {
    const answer = await route.fetch();
    await route.fulfill({response: answer, json: {...await answer.json() as object, verified_identity: true, premium_designs: true, complete_drafts_configured: true, personal_summary_configured: true, message_apps: ['telegram']}});
  });
  // The sign-in has to be finished, or the reload would interrupt it.
  await expect(page.getByRole('heading', {name: 'Sign in to Vayad'})).toHaveCount(0);
  await page.reload();
  await page.goto('/#clients/' + DIRK.id);
  const card = page.getByRole('article', {name: 'Reminders for INV-0103'});
  await expect(card.getByRole('button', {name: /Send for me/})).toContainText('Vayad sends these reminders');
  await card.getByRole('button', {name: 'Show all 4'}).click();
  const rows = card.getByRole('listitem');
  await expect(rows.nth(0)).toContainText('Telegram accepted it on');
  await expect(rows.nth(1)).toContainText('It’s unclear whether this one went out. Check in Telegram');
  await expect(rows.nth(2)).toContainText('Vayad sends this one · Telegram');
  await expect(rows.nth(3)).toContainText('Viber');
  await expect(card.getByText('You sent it')).toHaveCount(0);
  await clean(page);
  await page.getByRole('button', {name: 'Plan reminders', exact: true}).click();
  await expect(page.getByRole('dialog', {name: 'Plan reminders'}).getByText('After you start, you can let Vayad send it for you.')).toBeVisible();
});

test('nothing about sending by itself shows on a client while every app is off', async ({page}) => {
  await world(page, {plans: [plan(1, {number: 'INV-0103'})], estimates: [estimate(1, {number: 'INV-0103'})]});
  await page.goto('/#clients/' + DIRK.id);
  await expect(page.getByRole('article', {name: 'Reminders for INV-0103'})).toBeVisible();
  await expect(page.getByText('Send for me')).toHaveCount(0);
});
