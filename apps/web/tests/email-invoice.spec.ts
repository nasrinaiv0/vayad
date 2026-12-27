import {readFileSync} from 'node:fs';
import {expect, test, type Page, type Route} from '@playwright/test';
import {identity, prepare} from './sessionFixture';

/* Emailing a draft leaves the app for good, so each case records exactly what would be sent. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const key = 'vayad.draft.' + identity(1);
const draft = (clientName: string) => JSON.stringify({currency: 'PHP', clientName, issueDate: '2026-12-01', termsDays: 30, notes: '',
  lines: [{description: 'Design review', quantity: '3', unit_price: '9.25'}],
  snapshot: {sender: {name: 'River Lane Studio', address: '', email: 'studio@example.test', phone: '', tax_id: '', website: ''},
    customer: {name: clientName, address: '', email: 'accounts@example.test', phone: '', tax_id: '', website: ''}, draft_number: 'EST-7'}});
const PAGE = readFileSync('apps/web/tests/fixtures/email-page.png');
const picture = 'data:image/png;base64,' + PAGE.toString('base64');
const envelope = {sender: 'River Lane Studio via Vayad', address: 'invoices@mail.example.test', reply_to: 'studio@example.test', subject: 'Estimate EST-7 from River Lane Studio', attachment: 'estimate-EST-7.pdf'};
interface Sent { mailbox_id?: string; to: string; message: string; send_id: string; draft: {client_name: string; draft_number: string} }

async function open(page: Page, {configured = true, ready = {...envelope, pages: [picture]} as object, status = 200,
  mailboxes = null as object[] | null, mailboxStatus = 200} = {}) {
  const sent: Sent[] = [];
  const previews: (string | undefined)[] = [];
  const reply: {with: (route: Route) => Promise<void>} = {with: route => route.fulfill({json: {status: 'accepted', to: sent.at(-1)?.to}})};
  const fixture = await prepare(page, true);
  await page.context().route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, complete_drafts_configured: true,
      invoice_email_configured: configured, mailboxes_configured: mailboxes !== null}});
  });
  await page.route('**/api/v1/mailboxes', route => route.fulfill({status: mailboxStatus, json: {providers: [{id: 'yahoo', available: true}], items: mailboxes}}));
  await page.route('**/api/v1/draft/email/preview', route => {
    const {mailbox_id: from} = route.request().postDataJSON() as Partial<Sent>;
    previews.push(from);
    const own = mailboxes?.find(box => (box as {id: string}).id === from) as {address: string} | undefined;
    return route.fulfill({status, json: own ? {...ready, sender: 'River Lane Studio', address: own.address, reply_to: own.address} : ready});
  });
  await page.route('**/api/v1/draft/email', route => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    expect(route.request().headers()['x-vayad-workspace']).toBe('personal');
    sent.push(route.request().postDataJSON() as Sent);
    return reply.with(route);
  });
  await page.evaluate(([name, value]) => localStorage.setItem(name!, value!), [key, draft('Fictional Studio')]);
  await fixture.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await page.getByRole('button', {name: 'Send', exact: true}).click();
  return {sent, previews, reply, share: page.getByRole('dialog', {name: 'Send', exact: true}), sheet: page.getByRole('dialog', {name: 'Email to client'})};
}

const start = (page: Page) => page.getByRole('dialog', {name: 'Send', exact: true}).getByRole('button', {name: /^Email/}).click();
const send = (page: Page) => page.getByRole('button', {name: 'Send email'});

test('a reviewed draft is emailed once, after the person confirms it', async ({page}) => {
  const {sent, sheet} = await open(page);
  await start(page);
  for (const value of Object.values(envelope)) await expect(sheet.getByText(value, {exact: true})).toBeVisible();
  await expect(sheet.getByLabel('To')).toHaveValue('accounts@example.test');
  await expect(sheet).not.toContainText('tax invoice');
  expect(sent).toEqual([]);
  await sheet.getByLabel('Message (optional)').fill('Hello,\nhere it is.');
  await send(page).click();
  const done = page.getByRole('dialog', {name: 'Email sent'});
  await expect(done.getByRole('status')).toContainText('accounts@example.test');
  await expect(done).toContainText('can’t see whether it was delivered');
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({to: 'accounts@example.test', message: 'Hello,\nhere it is.', draft: {client_name: 'Fictional Studio', draft_number: 'EST-7'}});
  expect(sent[0]).not.toHaveProperty('draft.totals');

  // Done starts a new message; it is a separate, deliberate send.
  await done.getByRole('button', {name: 'Done'}).click();
  await page.getByRole('dialog', {name: 'Start reminders?'}).getByRole('button', {name: 'Not now'}).click();
  await page.getByRole('button', {name: 'Send', exact: true}).click();
  await start(page);
  await send(page).click();
  await expect(done).toBeVisible();
  expect(sent[1]?.send_id).not.toBe(sent[0]?.send_id);
});

test('the sheet shows the picture the client gets, page by page', async ({page}) => {
  const {sheet} = await open(page, {ready: {...envelope, pages: [picture, picture]}});
  await start(page);
  const shown = sheet.getByRole('img', {name: /^Page \d of 2 as your client sees it$/});
  await expect(shown).toHaveCount(2);
  const loaded = await shown.first().evaluate(async (node: HTMLImageElement) => {
    await node.decode();
    return [node.src.startsWith('blob:'), node.naturalWidth];  // the site’s security policy allows blob pictures only
  });
  expect(loaded).toEqual([true, PAGE.readUInt32BE(16)]);
});

test('a picture the service did not make is never shown, and nothing can be sent', async ({page}) => {
  const {sheet} = await open(page, {ready: {...envelope, pages: ['https://evil.example.test/x.png']}});
  await start(page);
  await expect(sheet.getByRole('alert')).toContainText('Email is unavailable right now');
  await expect(send(page)).toHaveCount(0);
});

test('an unknown result can be retried safely, even after the sheet is closed', async ({page}) => {
  const {sent, reply, sheet} = await open(page);
  reply.with = route => route.abort('connectionreset');
  await start(page);
  await send(page).click();
  await expect(sheet.getByRole('alert')).toContainText('won’t be sent twice');
  await sheet.getByRole('button', {name: 'Close'}).click();
  await page.getByRole('button', {name: 'Send', exact: true}).click();
  await start(page);
  await send(page).click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  expect(sent.map(mail => mail.send_id)).toEqual([sent[0]?.send_id, sent[0]?.send_id]);
});

test('the sheet stays open and sends once while a message is on its way', async ({page}) => {
  const {sent, reply, sheet} = await open(page);
  let release = () => {};
  const held = new Promise<void>(resolve => { release = resolve; });
  reply.with = async route => { await held; await route.fulfill({json: {status: 'accepted', to: 'accounts@example.test'}}); };
  await start(page);
  await send(page).click();
  await expect(sheet.getByRole('button', {name: 'Sending…'})).toBeDisabled();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeVisible();
  release();
  await expect(page.getByRole('dialog', {name: 'Email sent'})).toBeVisible();
  expect(sent).toHaveLength(1);
});

test('a wrong address, a provider limit and a changed draft send nothing and say so', async ({page}) => {
  const {sent, reply, sheet} = await open(page);
  await start(page);
  for (const wrong of ['', 'client', 'a@b.test, c@d.test', 'a@b']) {
    await sheet.getByLabel('To').fill(wrong);
    await send(page).click();
    await expect(sheet.getByRole('alert')).toContainText('Enter one email address');
  }
  expect(sent).toEqual([]);
  await sheet.getByLabel('To').fill('client@example.test');
  reply.with = route => route.fulfill({status: 429, json: {detail: 'The email service has reached its limit. Nothing was sent. Try again tomorrow.'}});
  await send(page).click();
  await expect(sheet.getByRole('alert')).toContainText('Nothing was sent. Try again tomorrow.');
  await expect(send(page)).toBeEnabled();

  const before = sent.length;
  await page.evaluate(([name, value]) => localStorage.setItem(name!, value!), [key, draft('Someone Else')]);
  await send(page).click();
  await expect(sheet.getByRole('alert')).toContainText('changed in another tab');
  expect(sent).toHaveLength(before);
});

test('missing business details are explained before anything can be sent', async ({page}) => {
  const {sheet} = await open(page, {status: 422, ready: {detail: 'Add your business email to this invoice, so your client can reply to you.'}});
  await start(page);
  await expect(sheet.getByRole('alert')).toContainText('Add your business email');
  await expect(send(page)).toHaveCount(0);
});

test('without the email service, Email still opens the person’s own mail app', async ({page}) => {
  const {share, sheet} = await open(page, {configured: false});
  await page.evaluate(() => { HTMLAnchorElement.prototype.click = function () { document.body.dataset.opened = this.href; }; });
  await share.getByRole('button', {name: /^Email/}).click();
  await page.getByRole('dialog', {name: 'Email', exact: true}).getByRole('button', {name: 'Open your mail app'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-opened', /^mailto:accounts@example\.test/);
  await expect(sheet).toHaveCount(0);
});

const mailbox = (n: number, address: string, ready = true) => ({id: identity(600 + n), provider: 'yahoo', address, ready, connected_at: '2026-12-23T08:00:00+00:00'});

test('with a connected mailbox, the email goes from it unless the person chooses Vayad', async ({page}) => {
  const {sent, previews, sheet} = await open(page, {mailboxes: [mailbox(1, 'studio@yahoo.com'), mailbox(2, 'old@yahoo.com', false)]});
  await start(page);
  const from = sheet.getByRole('combobox', {name: 'From'});
  await expect(from.locator('option')).toHaveText(['studio@yahoo.com', 'Vayad']);  // one that needs connecting again is not offered
  await expect(from).toHaveValue(identity(601));
  await expect(sheet.getByText('River Lane Studio', {exact: true})).toBeVisible();
  await from.selectOption({label: 'Vayad'});
  await expect(sheet.getByText(envelope.sender, {exact: true})).toBeVisible();
  await from.selectOption({label: 'studio@yahoo.com'});
  await expect(sheet.getByText('River Lane Studio', {exact: true})).toBeVisible();
  await send(page).click();
  await expect(page.getByRole('dialog', {name: 'Email sent'})).toContainText('from studio@yahoo.com');
  expect(previews).toEqual([identity(601), undefined, identity(601)]);
  expect(sent.map(mail => mail.mailbox_id)).toEqual([identity(601)]);
});

test('an unknown result from the person’s own mailbox is never repeated by itself', async ({page}) => {
  const {sent, reply, sheet} = await open(page, {configured: false, mailboxes: [mailbox(1, 'studio@yahoo.com')]});
  reply.with = route => route.abort('connectionreset');
  await start(page);
  await expect(sheet.getByText('studio@yahoo.com').first()).toBeVisible();
  await send(page).click();
  await expect(sheet.getByRole('alert')).toContainText('Check your Sent folder');
  await expect(sheet.getByRole('alert')).not.toContainText('won’t be sent twice');
  reply.with = route => route.fulfill({json: {status: 'accepted', to: 'accounts@example.test'}});
  await sheet.getByRole('button', {name: 'Send again'}).click();
  await expect(page.getByRole('dialog', {name: 'Email sent'})).toBeVisible();
  // A new, deliberate message: the service would refuse the first one's number.
  expect(sent).toHaveLength(2);
  expect(sent[1]?.send_id).not.toBe(sent[0]?.send_id);
});

test('a refusal that sent nothing keeps the ordinary Send button', async ({page}) => {
  const {sent, reply, sheet} = await open(page, {configured: false, mailboxes: [mailbox(1, 'studio@yahoo.com')]});
  reply.with = route => route.fulfill({status: 409, json: {detail: 'Connect studio@yahoo.com again in Settings. Nothing was sent.'}});
  await start(page);
  await send(page).click();
  await expect(sheet.getByRole('alert')).toContainText('Nothing was sent.');
  await send(page).click();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]?.send_id).toBe(sent[0]?.send_id);
});

test('with no way to send yet, the sheet leads to connecting a mailbox', async ({page}) => {
  const {previews, sheet} = await open(page, {configured: false, mailboxes: []});
  await start(page);
  await expect(send(page)).toHaveCount(0);
  await sheet.getByRole('button', {name: 'Connect a mailbox'}).click();
  await expect(page).toHaveURL(/#settings\/connected$/);
  expect(previews).toEqual([]);
});

test('if the mailbox list fails, the sheet says so and Vayad can still send', async ({page}) => {
  const {sent, sheet} = await open(page, {mailboxes: [], mailboxStatus: 503});
  await start(page);
  await expect(sheet).toContainText('couldn’t load your mailboxes');
  await expect(sheet.getByText(envelope.sender, {exact: true})).toBeVisible();
  await send(page).click();
  await expect(page.getByRole('dialog', {name: 'Email sent'})).toBeVisible();
  expect(sent[0]).not.toHaveProperty('mailbox_id');
});

for (const [width, height, scheme] of [[320, 640, 'light'], [390, 844, 'dark'], [1440, 900, 'light']] as const) {
  test(`the email sheet fits at ${width}px in ${scheme} mode`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.emulateMedia({colorScheme: scheme, reducedMotion: 'reduce'});
    const {sheet} = await open(page, {mailboxes: [mailbox(1, 'a-very-long-studio-address-for-invoices@river-lane-studio.example.test')]});
    await start(page);
    await expect(sheet.getByText(envelope.subject)).toBeVisible();
    expect(await sheet.evaluate(node => node.scrollWidth <= node.clientWidth && document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const box = await send(page).boundingBox();
    expect(box && box.height >= 44 && box.y + box.height <= height).toBe(true);
    if (process.env.SHOTS) await page.screenshot({path: `${process.env.SHOTS}/email-sheet-${width}-${scheme}.png`});
    if (process.env.SHOTS) { await sheet.getByRole('img').scrollIntoViewIfNeeded(); await sheet.evaluate(node => node.scrollTo(0, node.scrollHeight)); await page.waitForTimeout(400); await page.screenshot({path: `${process.env.SHOTS}/email-sheet-${width}-${scheme}-end.png`}); }
  });
}

test('the focus stays in the sheet while the email is sent, when that fails and when it is on its way', async ({page}) => {
  const {sheet, share, reply} = await open(page);
  await share.getByRole('button', {name: /^Email/}).press('Enter');
  const send = sheet.getByRole('button', {name: 'Send email'}), works = reply.with;
  await expect(send).toBeEnabled();
  reply.with = route => route.fulfill({status: 502, json: {detail: 'Could not send'}});
  await send.press('Enter');
  await expect(sheet.getByRole('alert')).toBeVisible();
  await expect(send).toBeFocused();
  reply.with = works;
  await send.press('Enter');
  const done = page.getByRole('dialog').locator('[data-autofocus]');
  await expect(send).toHaveCount(0);
  await expect(done).toBeFocused();
});
