import {expect, type Page} from '@playwright/test';
import type {ClientCard} from '../src/features/clients/contacts';
import {identity, prepare} from './sessionFixture';

/* A signed-in Premium account that sends one estimate. Everything that would leave the app is written down instead. */
export const ANDROID = 'Mozilla/5.0 (Linux; Android 16; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
export const card = (more: Partial<ClientCard> = {}): ClientCard => ({id: 'cc000000-0000-4000-8000-000000000001', name: 'Dirk', email: '', phone: '',
  messenger: '', instagram: '', telegram: '', channel: '', opted_out: false, ...more});

export const draftKey = 'vayad.draft.' + identity(1);
export const estimate = (client = 'Dirk', more: object = {}) => JSON.stringify({currency: 'PHP', clientName: client, issueDate: '2026-12-01', termsDays: 30, notes: '',
  lines: [{description: 'Design review', quantity: '3', unit_price: '9.25'}],
  snapshot: {sender: {name: 'NasrinAI Software Development', address: '', email: '', phone: '', tax_id: '', website: ''},
    customer: {name: client, address: '', email: '', phone: '', tax_id: '', website: ''}, draft_number: 'EST-7', payment_instructions: 'Wallet 0900 000 0009', ...more}});

/** `blocked` makes the browser keep new tabs closed, as Safari does after a slow check. */
export interface Outside {opened: string[]; copied: string[]; shared: string[]}
export const block = (page: Page) => page.evaluate(() => { Object.assign(window, {blocked: true}); });
export const outside = (page: Page) => page.evaluate(() => Reflect.get(window, 'outside') as Outside);

/** `share` is whether the browser has a share window; 'app' leaves it to the Android app around the page. */
type Sharing = boolean | 'app';
export async function watchOutside(page: Page, {share = true}: {share?: Sharing} = {}) {
  await page.addInitScript(canShare => {
    const seen: Outside = {opened: [], copied: [], shared: []};
    Object.assign(window, {outside: seen});
    window.open = url => { if (Reflect.get(window, 'blocked')) return null; seen.opened.push(String(url)); return {opener: window} as unknown as Window; };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () { if (/^(mailto|sms|viber):/.test(this.href)) seen.opened.push(this.href); else click.call(this); };
    Object.defineProperty(navigator, 'clipboard', {configurable: true, value: {
      writeText: async (text: string) => { seen.copied.push(text); },
      write: async ([item]: ClipboardItem[]) => { if (item) seen.copied.push(await (await item.getType('text/plain')).text()); },
    }});
    if (canShare === 'app') return;
    Object.defineProperty(navigator, 'canShare', {configurable: true, value: canShare ? () => true : undefined});
    Object.defineProperty(navigator, 'share', {configurable: true, value: canShare ? async ({text, files}: ShareData) => { seen.shared.push(files?.[0]?.name ?? text ?? ''); } : undefined});
  }, share);
}

/** Opens the Send sheet from the finished estimate. `cards` is what the client list holds, and `saved` what was written to it. */
export async function openSend(page: Page, {cards = [card()], draft = estimate(), share = true}: {cards?: ClientCard[]; draft?: string; share?: Sharing} = {}) {
  await watchOutside(page, {share});
  const saved: Array<{method: string; body: unknown}> = [];
  const fixture = await prepare(page, true);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: cards});
    saved.push({method: route.request().method(), body: route.request().postDataJSON()});
    return route.fulfill({json: {id: cards[0]?.id ?? 'new'}});
  });
  await page.route('**/templates/*/draft.pdf*', route => route.fulfill({contentType: 'application/pdf', body: '%PDF-1.4\ncontent\n%%EOF'}));
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, draft]);
  await fixture.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await page.getByRole('region', {name: 'Review', exact: true}).getByRole('button', {name: 'Send'}).click();
  const sheet = page.getByRole('dialog', {name: 'Send', exact: true});
  await expect(sheet.getByRole('button', {name: /^WhatsApp/})).toBeVisible();
  return {...fixture, sheet, saved, app: (name: string) => page.getByRole('dialog', {name, exact: true}), asked: page.getByRole('dialog', {name: 'Did you send it?'})};
}
