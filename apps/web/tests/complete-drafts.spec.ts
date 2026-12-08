import {expect, test, type Page, type Request, type Route} from '@playwright/test';
import {editLine} from './helpers';

/*
 * Complete personal drafts against a faithful in-memory stand-in for POST/GET
 * /api/v1/personal/drafts/{id}: same UUID + same body replays, a second successor of one
 * predecessor is a 409, records of another account are a 404. Supabase is mocked; no live service.
 */

const ACCOUNTS = {
  a: {uid: '11111111-1111-4111-8111-111111111111', email: 'studio@example.test'},
  b: {uid: '22222222-2222-4222-8222-222222222222', email: 'other@example.test'},
} as const;
type Account = keyof typeof ACCOUNTS;

const tokenFor = (uid: string) => ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647, aal: 'aal1'})).toString('base64url'), 'fixture'].join('.');

type Json = Record<string, unknown>;
interface Revision { owner: string; content: Json; version: number; next: string | null }

/** The service validates and re-serializes content: defaults appear, false/null optional fields disappear. */
function echo(body: Json): Json {
  const party = (p: unknown) => p && typeof p === 'object' ? {name: '', address: '', email: '', phone: '', tax_id: '', website: '', ...p} : undefined;
  const invoice = body.invoice as Json & {items: Json[]};
  const out: Json = {...body, invoice: {terms: '', notes: '', ...invoice,
    items: invoice.items.map(item => {
      const {tax_inclusive, discount_amount, ...rest} = item;
      return {unit: '', discount_percent: '0', tax_percent: '0', ...rest, ...(tax_inclusive ? {tax_inclusive} : {}), ...(discount_amount ? {discount_amount} : {})};
    })}};
  if (body.customer) out.customer = party(body.customer);
  if (body.sender) out.sender = party(body.sender);
  if (body.presentation) out.presentation = {tagline: '', design: null, ...(body.presentation as Json)};
  return out;
}

class DraftService {
  revisions = new Map<string, Revision>();
  legacy = new Map<string, string>();
  posts: Array<{id: string; body: Json; headers: Record<string, string>}> = [];
  /** Responses to force, in order, before normal handling (status code, or 'drop' for a lost response). */
  forced: Array<number | 'drop'> = [];
  hold: Promise<void> | null = null;

  totals(content: Json) {
    const invoice = content.invoice as {currency: string; items: unknown[]};
    const zero = invoice.currency === 'JPY' ? '0' : '0.00';
    return {kind: 'provisional', currency: invoice.currency, subtotal: zero, discount_total: zero, taxable_total: zero, tax_total: zero, total: invoice.currency === 'JPY' ? '9800' : '100.80',
      lines: invoice.items.map(() => ({gross: zero, discount: zero, net: zero, tax: zero, total: zero}))};
  }

  async handle(route: Route, owner: () => string) {
    const request = route.request();
    const id = new URL(request.url()).pathname.split('/').pop() ?? '';
    const headers = request.headers();
    expect(headers.authorization).toBe('Bearer ' + tokenFor(owner()));
    expect(headers['x-vayad-workspace']).toBe('personal');
    if (request.method() === 'GET') {
      if (this.legacy.get(id) === owner()) return route.fulfill({json: {status: 'legacy'}});
      const found = this.revisions.get(id);
      if (!found || found.owner !== owner()) return route.fulfill({status: 404, json: {detail: 'Draft not found'}});
      return route.fulfill({json: {status: 'complete', snapshot: {version: found.version, content: found.content, totals: this.totals(found.content)}, next_draft_id: found.next}});
    }
    const body = request.postDataJSON() as Json;
    this.posts.push({id, body, headers});
    if (this.hold) await this.hold;
    const outcome = this.save(id, body, owner());
    const forced = this.forced.shift();
    if (forced === 'drop') return route.abort('connectionreset');
    if (forced !== undefined) return route.fulfill({status: forced, json: {detail: 'Forced'}});
    return route.fulfill(outcome);
  }

  save(id: string, body: Json, owner: string): {status: number; json: Json} {
    const existing = this.revisions.get(id);
    if (existing) return JSON.stringify(existing.content) === JSON.stringify(echo(body)) && existing.owner === owner
      ? {status: 200, json: this.response(existing)} : {status: 409, json: {detail: 'Draft identifier or revision conflict'}};
    const previous = typeof body.previous_draft_id === 'string' ? this.revisions.get(body.previous_draft_id) : undefined;
    if (body.previous_draft_id && (!previous || previous.owner !== owner)) return {status: 404, json: {detail: 'Previous complete draft not found'}};
    if (previous?.next) return {status: 409, json: {detail: 'Draft identifier or revision conflict'}};
    const revision: Revision = {owner, content: echo(body), version: previous ? previous.version + 1 : 1, next: null};
    if (previous) previous.next = id;
    this.revisions.set(id, revision);
    return {status: 200, json: this.response(revision)};
  }

  response(revision: Revision) {
    return {status: 'complete', snapshot: {version: revision.version, content: revision.content, totals: this.totals(revision.content)}, next_draft_id: null};
  }

  /** The invoice_drafts projection the saved list reads (newest first). */
  rows(owner: string) {
    const complete = [...this.revisions.entries()].filter(([, r]) => r.owner === owner).map(([id, r]) => {
      const invoice = r.content.invoice as {currency: string; items: Array<{quantity: string; unit_price: string}>};
      return {id, created_at: new Date(2026, 11, 7, 10, r.version).toISOString(), currency: invoice.currency, items: invoice.items.map(i => ({quantity: i.quantity, unit_price: i.unit_price}))};
    });
    const legacy = [...this.legacy.entries()].filter(([, o]) => o === owner).map(([id]) => ({id, created_at: '2026-11-01T09:00:00.000Z', currency: 'PHP', items: [{quantity: '2', unit_price: '150.00'}]}));
    return [...complete.reverse(), ...legacy];
  }
}

async function setup(page: Page, service: DraftService, account: {current: Account}) {
  const owner = () => ACCOUNTS[account.current].uid;
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    return route.fulfill({response, json: {...(await response.json()) as Json, complete_drafts_configured: true}});
  });
  await page.route('**/api/v1/personal/drafts/*', route => service.handle(route, owner));
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    const {uid, email} = ACCOUNTS[account.current];
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/token' || path === '/auth/v1/verify') return route.fulfill({json: {access_token: tokenFor(uid), token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email, created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    if (path === '/auth/v1/user') return route.fulfill({json: {id: uid, aud: 'authenticated', role: 'authenticated', email, app_metadata: {}, user_metadata: {}}});
    if (path === '/auth/v1/logout') return route.fulfill({status: 204, body: ''});
    if (path === '/rest/v1/invoice_drafts') return route.fulfill({json: service.rows(owner())});
    return route.fulfill({json: []});
  });
}

async function signIn(page: Page, account: Account) {
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill(ACCOUNTS[account].email);
  await page.getByRole('dialog').getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByRole('dialog').getByLabel('Sign-in code').fill('123456');
  await page.getByRole('heading', {name: 'How will you use Vayad?'}).waitFor();
  await page.getByRole('button', {name: 'Skip for now'}).click();
}

async function openDetails(page: Page) {
  await page.getByRole('button', {name: /^Invoice details/}).click();
  return page.getByRole('dialog', {name: 'Invoice details'});
}

async function chooseCurrency(page: Page, code: string, search: string) {
  const details = await openDetails(page);
  await details.getByRole('button', {name: /^Currency/}).click();
  const picker = page.getByRole('dialog', {name: 'Currency'});
  await picker.getByRole('searchbox').fill(search);
  await picker.getByRole('button', {name: new RegExp('^' + code + '\\b')}).click();
  await expect(picker).toBeHidden();
  return details;
}

const cloudButton = (page: Page) => page.getByRole('main').locator('.page-action').getByRole('button');

test.describe('complete personal drafts', () => {
  test('saves every supported field, restores it, and never says saved before the service confirms', async ({page}) => {
    const service = new DraftService();
    const account = {current: 'a' as Account};
    await setup(page, service, account);
    await signIn(page, 'a');
    await page.goto('/#invoices/new');
    await expect(cloudButton(page)).toHaveText('Save to cloud');
    await expect(page.getByText('Not saved to the cloud yet')).toBeVisible();

    const details = await chooseCurrency(page, 'JPY', 'yen');
    await details.getByLabel('Bill to', {exact: true}).fill('Example Client');
    await details.getByLabel('Client email (optional)').fill('client@example.test');
    await details.getByLabel('Draft number (optional)').fill('DRAFT-41');
    await details.getByLabel('Reference / PO (optional)').fill('PO-42');
    await details.getByLabel('Payment instructions (optional)').fill('Contact the seller for payment options.');
    await details.getByLabel('Notes (optional)').fill('A long note '.repeat(40).trim());
    await details.getByRole('button', {name: 'Done'}).click();

    await editLine(page, 1, {description: 'Service', quantity: '2', unit_price: '5600'});
    await page.getByRole('button', {name: /^Edit line 1:/}).click();
    const line = page.getByRole('dialog', {name: 'Line item 1'});
    await line.getByRole('radio', {name: 'Amount'}).click();
    await line.getByLabel('Discount amount 1').fill('1120');
    await line.getByLabel('Tax % 1').fill('12');
    await line.getByRole('switch', {name: 'Price includes tax 1'}).click();
    await line.getByRole('button', {name: 'Done'}).click();

    // Hold the response: the label must say saving, never saved.
    let release = () => undefined as void;
    service.hold = new Promise<void>(resolve => { release = resolve; });
    await cloudButton(page).click();
    await expect(cloudButton(page)).toHaveText('Saving…');
    await expect(page.getByText(/Saved to cloud/)).toHaveCount(0);
    release();
    service.hold = null;
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 1'})).toBeVisible();
    await expect(cloudButton(page)).toHaveText('Saved');

    const [first] = service.posts;
    expect(first?.body).toMatchObject({
      client_name: 'Example Client', payment_terms_days: 30, draft_number: 'DRAFT-41', reference: 'PO-42',
      payment_instructions: 'Contact the seller for payment options.', customer: {name: 'Example Client', email: 'client@example.test'},
      invoice: {currency: 'JPY', terms: 'Net 30 days', items: [{description: 'Service', quantity: '2', unit_price: '5600', discount_amount: '1120', discount_percent: '0', tax_percent: '12', tax_inclusive: true}]},
    });
    expect(first?.body).not.toHaveProperty('previous_draft_id');

    // A fresh draft, then reopen the saved one from Invoices: every field comes back.
    await page.goto('/#invoices');
    await page.getByRole('button', {name: /JPY draft · 1 item/}).click();
    // The editor still holds that draft, so opening asks before replacing it.
    await page.getByRole('dialog', {name: 'Open this saved draft?'}).getByRole('button', {name: 'Open saved draft'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 1'})).toBeVisible();
    const restored = await openDetails(page);
    await expect(restored.getByLabel('Bill to', {exact: true})).toHaveValue('Example Client');
    await expect(restored.getByLabel('Client email (optional)')).toHaveValue('client@example.test');
    await expect(restored.getByLabel('Draft number (optional)')).toHaveValue('DRAFT-41');
    await expect(restored.getByLabel('Reference / PO (optional)')).toHaveValue('PO-42');
    await expect(restored.getByRole('button', {name: /^Currency/})).toContainText('JPY');
    await restored.getByRole('button', {name: 'Done'}).click();
    await page.getByRole('button', {name: /^Edit line 1:/}).click();
    const reopened = page.getByRole('dialog', {name: 'Line item 1'});
    await expect(reopened.getByLabel('Discount amount 1')).toHaveValue('1120');
    await expect(reopened.getByRole('switch', {name: 'Price includes tax 1'})).toHaveAttribute('aria-checked', 'true');
  });

  test('a lost response retries with the same UUID; an edit appends a new revision; a second successor is a conflict', async ({page}) => {
    const service = new DraftService();
    const account = {current: 'a' as Account};
    await setup(page, service, account);
    await signIn(page, 'a');
    await page.goto('/#invoices/new');
    await editLine(page, 1, {description: 'Design', quantity: '1', unit_price: '100.00'});

    service.forced.push('drop');
    await cloudButton(page).click();
    const alert = page.getByRole('alert').filter({hasText: /offline|unavailable/i});
    await expect(alert).toBeVisible();
    await expect(page.getByText(/Saved to cloud/)).toHaveCount(0);
    await alert.getByRole('button', {name: 'Try again'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 1'})).toBeVisible();
    expect(service.posts).toHaveLength(2);
    expect(service.posts[1]?.id).toBe(service.posts[0]?.id);
    expect(service.posts[1]?.body).toEqual(service.posts[0]?.body);
    const firstId = service.posts[0]?.id;

    await editLine(page, 1, {quantity: '3'});
    await expect(page.getByText('Changes since version 1 are on this device only')).toBeVisible();
    await expect(cloudButton(page)).toHaveText('Save changes');
    await cloudButton(page).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 2'})).toBeVisible();
    const second = service.posts[2];
    expect(second?.id).not.toBe(firstId);
    expect(second?.body.previous_draft_id).toBe(firstId);

    // Another device appends to version 2 first; this device's edit of version 2 conflicts.
    const elsewhere = crypto.randomUUID();
    service.save(elsewhere, {...second!.body, previous_draft_id: second!.id, client_name: 'Changed elsewhere'}, ACCOUNTS.a.uid);
    await editLine(page, 1, {quantity: '4'});
    await cloudButton(page).click();
    const conflict = page.getByRole('alert').filter({hasText: 'changed on another device'});
    await expect(conflict).toBeVisible();
    await conflict.getByRole('button', {name: 'Open latest'}).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 3'})).toBeVisible();
    await expect(page.getByRole('button', {name: /^Invoice details: bill to Changed elsewhere/})).toBeVisible();
    // The unsent edit (quantity 4) is preserved and can be put back on top of the latest revision.
    await page.getByRole('button', {name: 'Restore my edits'}).click();
    await expect(page.getByRole('button', {name: /^Edit line 1: Design, 4 ×/})).toBeVisible();
    await cloudButton(page).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 4'})).toBeVisible();
    expect(service.posts.at(-1)?.body.previous_draft_id).toBe(elsewhere);
  });

  test('legacy records open with an incomplete-history label and save as a new complete draft', async ({page}) => {
    const service = new DraftService();
    const legacyId = '93000000-0000-4000-8000-000000000001';
    service.legacy.set(legacyId, ACCOUNTS.a.uid);
    const account = {current: 'a' as Account};
    await setup(page, service, account);
    await signIn(page, 'a');
    await page.goto('/#invoices');
    await page.getByRole('button', {name: /PHP draft · 1 item/}).click();
    await expect(page.getByText('Incomplete history')).toBeVisible();
    await expect(page.getByText(/Only its currency, quantities and prices were kept/)).toBeVisible();
    await expect(page.getByRole('button', {name: /^Edit line 1: Item 1, 2 ×/})).toBeVisible();
    await cloudButton(page).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 1'})).toBeVisible();
    expect(service.posts[0]?.body).not.toHaveProperty('previous_draft_id');
    expect(service.posts[0]?.id).not.toBe(legacyId);
  });

  test('each failure status has its own recovery and nothing claims success', async ({page}) => {
    const service = new DraftService();
    const account = {current: 'a' as Account};
    await setup(page, service, account);
    await signIn(page, 'a');
    await page.goto('/#invoices/new');
    const cases: Array<[number, RegExp, string | null]> = [
      [403, /Confirm your sign-in, including two-factor/, 'Sign in'],
      [422, /Some details can’t be saved/, null],
      [413, /too large to save/, null],
      [503, /Cloud saving is unavailable right now/, 'Try again'],
    ];
    for (const [status, text, action] of cases) {
      service.forced.push(status);
      await cloudButton(page).click();
      const card = page.getByRole('alert').filter({hasText: text});
      await expect(card).toBeVisible();
      if (action) await expect(card.getByRole('button', {name: action})).toBeVisible();
      await expect(page.getByText(/Saved to cloud/)).toHaveCount(0);
    }
    // 401 twice: one silent session refresh, then a sign-in prompt.
    service.forced.push(401, 401);
    await cloudButton(page).click();
    await expect(page.getByRole('alert').filter({hasText: 'Your session ended'})).toBeVisible();
    // Final failures (413/422) cleared the attempt; the next save uses a fresh UUID.
    const ids = service.posts.map(p => p.id);
    expect(new Set(ids.slice(0, 3)).size).toBeGreaterThan(1);
  });

  test('another account cannot open a draft, and switching accounts clears the open draft', async ({page}) => {
    const service = new DraftService();
    const account = {current: 'a' as Account};
    await setup(page, service, account);
    await signIn(page, 'a');
    await page.goto('/#invoices/new');
    await editLine(page, 1, {description: 'Private work', unit_price: '50.00'});
    await cloudButton(page).click();
    await expect(page.getByRole('status').filter({hasText: 'Saved to cloud · version 1'})).toBeVisible();
    const savedId = service.posts[0]!.id;

    await page.getByRole('button', {name: /Switch account/}).click();
    await page.getByRole('dialog').getByRole('button', {name: 'Log out'}).click();
    account.current = 'b';
    await signIn(page, 'b');
    await page.goto('/#invoices/new');
    await expect(page.getByText('Private work')).toHaveCount(0);
    // Account B asks for account A's record with its own session: the answer is the same 404 as a missing one.
    const status = await page.evaluate(async ([id, token]) => (await fetch('/api/v1/personal/drafts/' + id,
      {headers: {Authorization: 'Bearer ' + token, 'X-Vayad-Workspace': 'personal'}})).status, [savedId, tokenFor(ACCOUNTS.b.uid)] as const);
    expect(status).toBe(404);
    expect(service.revisions.get(savedId)?.owner).toBe(ACCOUNTS.a.uid);
  });
});
