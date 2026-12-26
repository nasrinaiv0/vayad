import type {Page} from '@playwright/test';
import type {components} from '../src/schema';
import {watchOutside} from './sendFixture';
import {prepare} from './sessionFixture';

type Plan = components['schemas']['MessagePlan'];
type Step = components['schemas']['PlannedMessage'];
type Estimate = components['schemas']['ClientEstimate'];
export const DIRK: NonNullable<Plan['client']> = {id: 'cc000000-0000-4000-8000-000000000001', name: 'Dirk', email: 'dirk@example.test', phone: '+639000000001', messenger: '', instagram: '', telegram: '',
  channel: 'whatsapp', opted_out: false};
const id = (kind: string, n: number) => `${kind}000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const today = () => { const now = new Date(); return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); };
export const inDays = (days: number) => new Date(Date.parse(today()) + days * 86_400_000).toISOString().slice(0, 10);
const WORDS = 'Hi Dirk,\n\nI’m following up on this one. If it’s already settled, just let me know.';

export const step = (position: number, day: number, more: Partial<Step> = {}): Step =>
  ({position, send_on: inDays(day), channel: 'whatsapp', words: WORDS, status: 'planned', settled_at: null, ...more});
export const plan = (n: number, more: Partial<Plan> = {}): Plan => ({id: id('ee', n), estimate_id: id('dd', n), number: `EST-${n}`, client: DIRK, currency: 'PHP', balance: '4000.00',
  due_date: inDays(-7), state: 'running', ready: 1, steps: [step(1, 0), step(2, 7), step(3, 30)], ...more});
export const estimate = (n: number, more: Partial<Estimate> = {}): Estimate => ({id: id('ff', n), root_id: id('dd', n), number: `EST-${n}`, issue_date: inDays(-30), due_date: inDays(14),
  currency: 'PHP', total: '4000.00', balance: '4000.00', state: 'due', ...more});

/** A small copy of the service: it keeps the plans, and answers every change with the whole list. */
export async function world(page: Page, {plans = [] as Plan[], estimates = [] as Estimate[], client = DIRK, share = true, broken = false} = {}) {
  const state = {plans, estimates, sent: [] as Array<{path: string; body: unknown}>, failing: 0, broken, leaving: false};
  await watchOutside(page, {share});
  const session = await prepare(page, true);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => route.fulfill({json: [{profile: {use: 'business', name: 'NasrinAI Software Development',
    bankName: 'Sample bank', accountNumber: '0000 0000 00'}}]}));
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => {
    if (route.request().method() !== 'GET') { state.sent.push({path: 'client', body: route.request().postDataJSON()}); return route.fulfill({json: {id: client.id}}); }
    return route.fulfill({json: [client]});
  });
  await page.context().route('**/api/v1/personal/clients/**', route => route.fulfill({json: {id: client.id, name: client.name, email: client.email, design: null, estimate_count: state.estimates.length,
    money: [], estimates: state.estimates, activity: []}}));
  await page.context().route(/\/api\/v1\/personal\/messages(\/|\?|$)/, route => {
    const request = route.request(), path = new URL(request.url()).pathname.replace('/api/v1/personal/messages', '');
    if (state.broken) return route.fulfill({status: 503, json: {detail: 'Complete draft storage is unavailable'}});
    if (request.method() === 'GET') return route.fulfill({json: state.plans});
    if (state.failing) { state.failing--; return route.fulfill({status: 503, json: {detail: 'Complete draft storage is unavailable'}}); }
    const body = request.postDataJSON() as Record<string, unknown> | null;
    state.sent.push({path, body});
    const [, planId, action, position] = path.split('/');
    if (state.leaving && (!planId || action === 'continue')) return route.fulfill({status: 409, json: {detail: 'Reminders wait because you asked us to delete your account'}});
    if (!planId) {
      const started = body as unknown as components['schemas']['NewMessagePlan'];
      const steps = started.steps.map((one, i) => ({...one, position: i + 1, status: 'planned' as const, settled_at: null}));
      const own = state.estimates.find(({id: draft, root_id}) => draft === started.estimate_id || root_id === started.estimate_id);
      state.plans = [plan(1, {id: started.id, estimate_id: own?.root_id ?? started.estimate_id, number: own?.number ?? null, due_date: own?.due_date ?? inDays(14), steps, client,
        ready: steps[0]!.send_on <= today() ? 1 : null}), ...state.plans];
    } else if (action === 'remove') state.plans = state.plans.filter(one => one.id !== planId);
    else state.plans = state.plans.map(one => one.id !== planId ? one : action === 'steps'
      ? {...one, ready: null, steps: one.steps.map(each => each.position === Number(position) ? {...each, channel: body!.channel as Step['channel'], status: body!.sent ? 'sent' : 'skipped', settled_at: new Date().toISOString()} : each)}
      : {...one, state: action === 'pause' ? 'paused' : 'running', ready: action === 'pause' ? null : one.steps.find(each => each.status === 'planned' && each.send_on <= today())?.position ?? null});
    return route.fulfill({json: state.plans});
  });
  await session.login();
  // A finished setup opens Home by itself.
  await page.goto('/#home');
  return Object.assign(state, session);
}
