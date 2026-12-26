import type {Page} from '@playwright/test';
import type {components} from '../src/schema';
import {DIRK, inDays, world} from './planFixture';

export type Invoice = components['schemas']['ListedInvoice'];
export type Client = typeof DIRK;
type Plan = components['schemas']['MessagePlan'];
const id = (kind: string, n: number) => `${kind}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const LIA: Client = {...DIRK, id: id('cc', 2), name: 'Lia Cruz', email: '', phone: '', channel: 'email'};
export const NOAH: Client = {...DIRK, id: id('cc', 3), name: 'Noah Reyes', opted_out: true};
export const invoice = (n: number, client: Client | null, due: number, more: Partial<Invoice> = {}): Invoice => ({id: id('ff', n), root_id: id('dd', n), number: `INV-010${n}`,
  client_id: client?.id ?? null, client_name: client?.name ?? 'Walk-in', issue_date: inDays(Math.min(-30, due)), due_date: inDays(due), currency: 'PHP', total: '4000.00', balance: '4000.00',
  state: due < 0 ? 'overdue' : 'due', saved_at: new Date().toISOString(), ...more});

/** An own account with clients and unpaid invoices, on the Automation page. */
export async function ownMap(page: Page, {clients = [DIRK, LIA, NOAH], invoices = [invoice(1, DIRK, 14)], plans = [] as Plan[]} = {}) {
  const state = await world(page, {plans, estimates: invoices.map(one => ({id: one.id, root_id: one.root_id, number: one.number, issue_date: one.issue_date, due_date: one.due_date,
    currency: one.currency, total: one.total, balance: one.balance, state: one.state}))});
  const own = Object.assign(state, {clients: [...clients], invoices: [...invoices], asked: [] as string[]});
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => {
    const request = route.request(), query = new URL(request.url()).searchParams, wanted = query.get('id') ?? '';
    if (request.method() === 'PATCH') {
      const body = request.postDataJSON() as Partial<Client>;
      own.clients = own.clients.map(client => wanted.includes(client.id) ? {...client, ...body} : client);
      return route.fulfill({json: own.clients.filter(client => wanted.includes(client.id))});
    }
    if (query.get('workspace_id') !== 'is.null') return route.fulfill({json: []});
    return route.fulfill({json: own.clients.filter(client => !wanted || wanted.includes(client.id))});
  });
  await page.context().route('**/api/v1/personal/invoices*', route => {
    own.asked.push(new URL(route.request().url()).search);
    return route.fulfill({json: {invoices: own.invoices, next: null}});
  });
  // A plan that takes over another one: the old one stays only when it has sent something.
  await page.context().route(/\/api\/v1\/personal\/messages\?/, route => {
    const body = route.request().method() === 'POST' ? route.request().postDataJSON() as {replaces?: string} : {};
    const old = own.plans.find(({id: known}) => known === body.replaces);
    const {plans: before} = own;
    if (old && !own.failing) own.plans = before.flatMap(one => one !== old ? [one] : one.steps.some(({status}) => status !== 'planned')
      ? [{...one, state: 'finished' as const, ready: null, steps: one.steps.map(each => each.status === 'planned' ? {...each, status: 'skipped' as const} : each)}] : []);
    return route.fallback();
  });
  await page.goto('/#automation');
  return own;
}

export async function choose(page: Page, ...names: string[]) {
  const map = page.getByRole('group', {name: 'Invoice workflow'}), dialog = page.getByRole('dialog');
  await map.getByRole('button', {name: 'Choose clients'}).click();
  for (const name of names) await dialog.getByLabel(name, {exact: true}).check();
  await dialog.getByRole('button', {name: 'Save changes'}).click();
}
