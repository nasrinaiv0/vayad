import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn, editLine, setDetails, backToEditor, fromReviewMenu, reviewPage} from './helpers';
import type {components} from '../src/schema';

type Complete = components['schemas']['CompleteDraft'];
type Content = components['schemas']['DraftContent'];
type Totals = components['schemas']['InvoiceTotals'];

test('a complete draft survives a lost response, reload, conflicting revision and confirmed deletion', async ({page}) => {
  test.slow(); // One long journey: it needs over 20 seconds even on a quiet machine.
  const uid = '11111111-1111-4111-8111-111111111111';
  const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
  const snapshots = new Map<string, Complete>();
  const saves: string[] = [];
  const deleted: string[] = [];
  let lost = true, outOfReach = false;
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), complete_drafts_configured: true, draft_privacy_configured: true}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    if (url.pathname === '/auth/v1/otp') return route.fulfill({json: {}});
    if (url.pathname === '/auth/v1/verify' || url.pathname === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test',
        created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}},
    }});
    if (url.pathname === '/rest/v1/invoice_drafts') {
      expect(url.searchParams.get('owner_id')).toBe('eq.' + uid);
      // Every record here has its whole invoice, so none is an older one.
      if (url.searchParams.get('document') === 'is.null') return route.fulfill({json: []});
      const offset = Number(url.searchParams.get('offset') ?? 0);
      const limit = Number(url.searchParams.get('limit') ?? 50);
      const rows = Array.from(snapshots, ([id, record]) => ({
        id, currency: record.snapshot.content.invoice.currency, created_at: '2026-12-07T00:00:00Z',
        items: record.snapshot.content.invoice.items.map(({quantity, unit_price}) => ({quantity, unit_price})),
      })).reverse();
      return route.fulfill({json: rows.slice(offset, offset + limit)});
    }
    if (url.pathname === '/rest/v1/invoice_draft_snapshots') {
      expect(url.searchParams.get('owner_id')).toBe('eq.' + uid);
      const wanted = /ilike\.%(.*)%/.exec(url.searchParams.get('snapshot->content->>client_name') ?? url.searchParams.get('snapshot->content->>draft_number') ?? '')?.[1];
      const matches = Array.from(snapshots).filter(([, record]) => !wanted || (url.searchParams.has('snapshot->content->>client_name')
        ? record.snapshot.content.client_name : record.snapshot.content.draft_number ?? '').toLowerCase().includes(wanted.toLowerCase()));
      return route.fulfill({json: matches.map(([draft_id, {snapshot: {content, totals}}]) => url.searchParams.get('select')?.startsWith('draft_id')
        ? {draft_id, client: content.client_name, number: content.draft_number ?? null, total: totals.total, draft: {currency: content.invoice.currency}}
        : {previous_draft_id: content.previous_draft_id ?? null})});
    }
    return route.fulfill({json: []});
  });
  // The service lists the newest save of each invoice, whatever came before it.
  await page.route('**/api/v1/personal/invoices?*', route => route.fulfill({json: {next: null, invoices: Array.from(snapshots).filter(([, {next_draft_id}]) => !next_draft_id)
    .map(([id, {snapshot: {content, totals}}]) => ({id, root_id: id, number: content.draft_number ?? null, client_id: null, client_name: content.client_name, issue_date: content.invoice.issue_date,
      due_date: content.invoice.due_date, currency: content.invoice.currency, total: totals.total, balance: totals.total, state: 'due', saved_at: '2026-12-07T00:00:00Z'})).reverse()}}));
  await page.route('**/api/v1/personal/invoices/next-number', route => route.fulfill({json: {number: 'INV-0001'}}));
  await page.route('**/api/v1/personal/drafts/*', async route => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split('/').at(-1)!;
    expect(request.headers().authorization).toBe('Bearer ' + token);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    let assigned = snapshots.get(id);
    if (request.method() === 'POST') {
      saves.push(id);
      const content: Content = request.postDataJSON();
      const previous = content.previous_draft_id ? snapshots.get(content.previous_draft_id) : null;
      if (!assigned && previous?.next_draft_id) return route.fulfill({status: 409, json: {detail: 'Revision conflict'}});
      const response = await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice});
      expect(response.ok()).toBe(true);
      const totals: Totals = await response.json();
      if (assigned) expect(content).toEqual(assigned.snapshot.content);
      else {
        assigned = {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null};
        snapshots.set(id, assigned);
        if (previous) previous.next_draft_id = id;
      }
      if (lost) { lost = false; return route.abort(); }
      return route.fulfill({json: assigned});
    }
    if (!assigned) return route.fulfill({status: 404, json: {detail: 'Unavailable'}});
    if (outOfReach) return route.abort();
    if (request.method() === 'DELETE') {
      if (assigned.next_draft_id) return route.fulfill({status: 409});
      deleted.push(id);
      snapshots.clear();
      return route.fulfill({status: 204});
    }
    return route.fulfill({json: assigned});
  });

  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await page.goto('/#invoices/new');
  await setDetails(page, {client: 'Example Client', currency: 'KWD'});
  await editLine(page, 1, {description: 'Studio session', quantity: '2', unit_price: '50.125'});
  await page.getByRole('button', {name: 'Notes and terms'}).click();
  await page.getByRole('textbox', {name: 'Notes'}).fill('The complete note.');
  await page.getByRole('button', {name: 'Done'}).click();
  await page.getByRole('button', {name: 'Sender and references'}).click();
  const details = page.getByRole('dialog', {name: 'Sender and references'});
  await details.getByLabel('Sender name').fill('Example Studio');
  await details.getByRole('group', {name: 'Sender'}).getByLabel('Address').fill('First line\nSecond line');
  await details.getByLabel('Reference', {exact: true}).fill('PO-1');
  await details.getByRole('button', {name: 'Done'}).click();
  await page.evaluate(() => {
    const setItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function(key: string, value: string) {
      if (this === localStorage && key.startsWith('vayad.draft.') && value.includes('"pendingSave"') &&
        document.documentElement.dataset.rejectPendingSave === 'true') {
        throw new DOMException('Simulated device quota', 'QuotaExceededError');
      }
      setItem.call(this, key, value);
    };
    document.documentElement.dataset.rejectPendingSave = 'true';
  });
  await save(page);
  const saveButton = reviewPage(page).getByRole('button', {name: 'Save', exact: true});
  const deviceError = page.getByText('Device storage is unavailable. A cloud save cannot safely be retried.', {exact: true});
  await expect(deviceError).toBeVisible();
  await saveButton.click();
  await expect(deviceError).toBeVisible();
  expect(saves).toHaveLength(0);

  await page.evaluate(() => delete document.documentElement.dataset.rejectPendingSave);
  await saveButton.click();
  await expect(page.getByText('Your invoices can’t be reached right now.', {exact: false})).toBeVisible();
  // The review has its own address: a reload stays there, and Back still leads to the editor.
  // The app can't ask whether the first save arrived, so the next one repeats it.
  outOfReach = true;
  await page.reload();
  await expect(reviewPage(page)).toBeVisible();
  await backToEditor(page);
  await editLine(page, 1, {quantity: '3', unit_price: '77.000'});
  await setDetails(page, {currency: 'JPY'});
  await save(page);
  await expect(page.getByRole('status').filter({hasText: 'Invoice saved'})).toBeVisible();
  outOfReach = false;
  expect(saves[0]).toBe(saves[1]);
  const first = snapshots.get(saves[0]!)!;
  const committed = saves[2]!;
  const latest = snapshots.get(committed)!;
  expect(first.next_draft_id).toBe(committed);
  expect(snapshots.size).toBe(2);
  expect(latest.snapshot.content.previous_draft_id).toBe(saves[0]);
  expect(latest.snapshot.content.invoice).toMatchObject({currency: 'JPY', items: [{quantity: '3', unit_price: '77'}]});
  expect(first.snapshot.content).toMatchObject({
    client_name: 'Example Client', reference: 'PO-1', sender: {name: 'Example Studio', address: 'First line\nSecond line'},
    invoice: {notes: 'The complete note.', currency: 'KWD', items: [{description: 'Studio session'}]},
  });

  // Search finds the newest copy by its client and opens it like the list does.
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: 'Search', exact: true}).click();
  const search = page.getByRole('dialog', {name: 'Search'});
  await search.getByRole('searchbox', {name: 'Search Vayad'}).fill('example cl');
  const found = search.getByRole('region', {name: 'Invoices'}).getByRole('button');
  await expect(found).toHaveCount(1);
  await expect(found).toContainText('¥231');
  await found.click();
  await expect(search).toBeHidden();
  // The editor holds the saved invoice without a new edit, so opening it again replaces nothing.
  await expect(page.getByRole('heading', {name: 'Saved invoice', exact: true})).toBeVisible();
  await page.goto('/#invoices');
  await expect(page.getByRole('button', {name: /Continue your invoice/})).toHaveCount(0);
  await page.getByRole('button', {name: /^Example Client.*¥231/}).click();
  await expect(page.getByRole('heading', {name: 'Saved invoice', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: /Studio session/})).toBeVisible();

  const nextId = '92222222-2222-4222-8222-222222222222';
  const next = structuredClone(latest);
  next.snapshot.content = {...next.snapshot.content, reference: 'PO-2', previous_draft_id: committed};
  snapshots.set(nextId, next);
  latest.next_draft_id = nextId;
  await editLine(page, 1, {description: 'Unsaved edit'});
  await save(page);
  const review = reviewPage(page);
  await expect(review.getByText('There is a newer version of this invoice.', {exact: false})).toBeVisible();
  await expect(review.getByText('Unsaved edit', {exact: true})).toBeVisible();
  const loadLatest = review.getByRole('button', {name: 'See the latest version'});
  const choice = page.getByRole('dialog', {name: 'Latest version'});
  const restore = choice.getByRole('button', {name: 'Restore my edits'});
  const local = () => page.evaluate(owner => JSON.parse(localStorage.getItem('vayad.draft.' + owner) ?? 'null'), uid);
  const failedSave = saves.at(-1);
  // A malformed revision cannot overwrite the local draft, even on HTTP 200.
  const inconsistent = structuredClone(next);
  inconsistent.snapshot.totals.lines[0]!.total = '232';
  await page.route('**/api/v1/personal/drafts/' + nextId, route => route.fulfill({json: inconsistent}), {times: 1});
  await loadLatest.click();
  await expect(review.getByText('Your invoices can’t be reached right now.', {exact: false})).toBeVisible();
  await expect(restore).toHaveCount(0);
  await expect(review.getByText('Unsaved edit', {exact:true})).toBeVisible();
  expect(await local()).toMatchObject({pendingSave:{id:failedSave},lines:[{description:'Unsaved edit'}]});
  await page.route('**/api/v1/personal/drafts/' + nextId, route => route.fulfill({status: 503}), {times: 1});
  await loadLatest.click();
  await expect(review.getByText('Your invoices can’t be reached right now.', {exact: false})).toBeVisible();
  await expect(saveButton).toHaveCount(0);
  await loadLatest.click();
  await expect(choice.getByText('Reference PO-2')).toBeVisible();
  await expect(restore).toBeVisible();
  expect(await local()).toMatchObject({pendingSave: {id: failedSave}, lines: [{description: 'Unsaved edit'}]});
  await restore.click();
  const notice = review.getByRole('status').first();
  await expect(notice).toContainText('Edits restored on this device.');
  await expect(notice).toBeFocused();
  await expect(review.getByText('Reference PO-1')).toBeVisible();
  await expect(review.getByText('Unsaved edit', {exact: true})).toBeVisible();
  expect(await local()).toMatchObject({cloud: {id: nextId}, lines: [{description: 'Unsaved edit'}]});
  expect(await local()).not.toHaveProperty('pendingSave');
  expect(saves).toHaveLength(4);
  expect(next.next_draft_id).toBeNull();
  await saveButton.click();
  await expect(review.getByRole('status')).toContainText(['Invoice saved']);
  expect(saves).toHaveLength(5);
  const restoredId = saves[4]!;
  expect(restoredId).not.toBe(failedSave);
  expect(next.next_draft_id).toBe(restoredId);
  const restored = snapshots.get(restoredId)!;
  expect(restored.snapshot.content).toMatchObject({previous_draft_id: nextId, reference: 'PO-1',
    invoice: {items: [{description: 'Unsaved edit'}]}});
  expect(next.snapshot.content.reference).toBe('PO-2');

  // A later conflict can still be resolved by explicitly choosing the saved copy.
  await backToEditor(page);
  const finalId = '93333333-3333-4333-8333-333333333333';
  const final = structuredClone(restored);
  final.snapshot.content = {...final.snapshot.content, reference: 'PO-3', previous_draft_id: restoredId};
  snapshots.set(finalId, final);
  restored.next_draft_id = finalId;
  await editLine(page, 1, {description: 'Discarded edit'});
  await save(page);
  await loadLatest.click();
  await choice.getByRole('button', {name: 'Use the latest version'}).click();
  await expect(notice).toBeFocused();
  await expect(review.getByText('Reference PO-3')).toBeVisible();
  await expect(review.getByText('Discarded edit')).toHaveCount(0);
  await expect(restore).toHaveCount(0);
  await backToEditor(page);
  await editLine(page, 1, {unit_price: 'invalid'});
  await page.getByRole('button', {name: 'Manage saved invoice'}).click();
  await expect(review.getByRole('button', {name: 'Send'})).toBeDisabled();
  await fromReviewMenu(page, 'Delete invoice');
  const confirm = page.getByRole('dialog', {name: 'Delete this invoice?'});
  await expect(confirm.getByRole('button', {name: 'Keep invoice'})).toBeFocused();
  expect(deleted).toHaveLength(0);
  await confirm.getByRole('button', {name: 'Delete invoice'}).click();
  await expect(page.getByRole('status').filter({hasText: 'Invoice deleted'})).toBeVisible();
  expect(deleted).toEqual([finalId]);
  expect(await page.evaluate(owner => localStorage.getItem('vayad.draft.' + owner), uid)).toBeNull();
  await page.reload();
  await expect(page.getByRole('heading', {name: 'New invoice', exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: /Studio session/})).toHaveCount(0);
  const olderId = '82222222-2222-4222-8222-222222222222';
  const older = structuredClone(first);
  older.next_draft_id = null;
  older.snapshot.content.invoice.currency = 'USD';
  older.snapshot.content.invoice.items[0]!.unit_price = '77.00';
  snapshots.set(olderId, older);
  await page.goto('/#invoices');
  // The invoice that was saved again and again is one row.
  const saved = page.locator('.invoice-list').getByRole('listitem');
  await expect(saved).toHaveCount(1);
  await expect(saved).toContainText('Example Client');
  await page.evaluate(() => {
    const schedule = window.setTimeout;
    Object.defineProperty(window, 'setTimeout', {
      configurable: true,
      value: (callback: TimerHandler, milliseconds?: number, ...args: unknown[]) =>
        schedule(callback, milliseconds === 400 ? 30_000 : milliseconds, ...args),
    });
  });

  await page.goto('/#invoices/new');
  await editLine(page, 1, {description: 'Private device edit'});
  expect(await page.evaluate(owner => localStorage.getItem('vayad.draft.' + owner), uid)).toBeNull();
  await page.getByRole('banner').getByRole('button', {name: 'Back to invoices'}).click();
  await page.getByRole('button', {name: /Switch account/}).click();
  const accounts = page.getByRole('dialog', {name: 'Switch account'});
  await accounts.getByRole('radio', {name: 'Business'}).click();
  await accounts.getByRole('button', {name: /Horizon/}).click();
  await page.goto('/#invoices/new');
  const editor = page.getByRole('region', {name: 'Your invoice'});
  await expect(editor.getByRole('status').filter({hasText: /on this device/})).toBeVisible();
  await expect(page.getByRole('button', {name: /Private device edit/})).toHaveCount(0);
  expect(await page.evaluate(owner => localStorage.getItem('vayad.draft.' + owner), uid)).toContain('Private device edit');
  await page.goto('/#invoices');
  await expect(page.getByRole('radiogroup', {name: 'Show'})).toHaveCount(0);
});

async function save(page: Page) {
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await reviewPage(page).getByRole('button', {name: 'Save', exact: true}).click();
}
