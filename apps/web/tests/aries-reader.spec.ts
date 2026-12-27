import {expect, test, type Page} from '@playwright/test';
import shared from '../../../contracts/messages/requests.json' with {type: 'json'};
import {answerHere} from '../src/features/chat/deviceAnswers';
import {parseRequest, WHICH_CURRENCY} from '../src/features/chat/proposal';
import {unitFor} from '../src/features/invoices/draftText';
import {answerSender, reviewPage} from './helpers';
import {prepare} from './sessionFixture';

const ID = 'cc000000-0000-4000-8000-000000000001';
const read = (text: string, currency = 'PHP') => answerHere(text, {currency, knownClients: shared.clients, ai: true});

for (const one of shared.requests) test(`Aries reads “${one.text}”`, () => {
  const {card, clear} = read(one.text);
  if (card?.kind !== 'draft') throw new Error('Not an invoice');
  const {client, description, quantity, unitPrice, termsDays, asks = []} = card.proposal;
  expect({client, price: unitPrice === '0' ? null : unitPrice, currency: card.currency, clear})
    .toEqual({client: one.client, price: one.price, currency: one.currency ?? 'PHP', clear: one.clear});
  if (one.item) expect(description).toBe(one.item);
  if (one.quantity) expect(quantity).toBe(one.quantity);
  expect(termsDays).toBe(one.terms);
  expect(asks).toEqual(one.asks ?? (one.clear ? [] : expect.arrayContaining([expect.any(String)])));
});

test('a sentence about something else is not an invoice', () => {
  for (const text of shared.other) expect(parseRequest(text, shared.clients).kind, text).not.toBe('draft');
});

test('a question about invoices or designs is not taken for an order', () => {
  for (const text of ['How do I write a good invoice?', 'What should I write in the invoice for a client that never pays?', 'Is it ok to bill a client before the work is done?',
    'Can I bill a client twice a month', 'How do I draft a contract?', 'How do I make a new template?', 'When should I bill a new client?']) {
    const {card, clear, text: said} = read(text);
    expect({card, clear}, text).toEqual({card: undefined, clear: false});
    expect(said, text).toContain('Other questions need Aries AI.');
  }
  // Someone who asks Aries to make it wants the invoice.
  for (const text of ['Can you make an invoice for Dirk Studio, 2 days x 4000?', 'I need an invoice for Dirk Studio, 2 days x 4000'])
    expect(read(text).card, text).toMatchObject({kind: 'draft', proposal: {client: 'Dirk Studio', quantity: '2', unitPrice: '4000'}});
  expect(read('I need an invoice for Dirk Studio, website 12000').card).toMatchObject({kind: 'draft', proposal: {client: 'Dirk Studio', unitPrice: '0', asks: ['What is the price of one for the item? I left it blank.']}});
});

test('an invoice that says nothing yet is asked about, not shown empty', () => {
  for (const [text, clear] of [['Create an invoice', true], ['New invoice', true], ['Please make me an invoice.', true], ['Make my invoice blue', false], ['Bill the client every month', false]] as const) {
    const answer = read(text);
    expect(answer.text, text).toContain('Tell me who it’s for, what you did and the price.');
    expect({card: answer.card, clear: answer.clear}, text).toEqual({card: undefined, clear});
  }
});

test('a page is offered to someone who asks for it, in their own words', () => {
  for (const [text, page] of [['Can you show me my unpaid invoices?', 'invoices'], ['Which invoices are overdue', 'invoices'], ['What invoices are overdue?', 'invoices'], ['How many invoices are unpaid?', 'invoices'], ['I want to see my clients', 'clients'],
    ['Where can I find my templates?', 'templates'], ['Take me to automation', 'automation'], ['Show my reminders', 'automation']] as const) {
    const {card, clear} = read(text);
    expect({card, clear}, text).toEqual({card: {kind: 'page', page}, clear: true});
  }
  expect(read('What should I say about an overdue invoice?').card).toBeUndefined();
  expect(read('How do I print an invoice').text).toContain('Print is in the menu');
});

test('a currency written as a word is asked about, not taken for the person’s own', () => {
  for (const text of ['Invoice for Dirk, 5 hours at 20 dollars', 'Bill Dirk 300 euros for a poster', 'Invoice Dirk 2 days x 4000 pesos']) {
    const {card} = read(text);
    if (card?.kind !== 'draft') throw new Error('Not an invoice: ' + text);
    expect(card.proposal.asks, text).toContain(WHICH_CURRENCY);
  }
  expect(read('Invoice for Dirk, 5 hours at USD 20').card).toMatchObject({currency: 'USD', proposal: {unitPrice: '20'}});
  expect(read('Invoice for Dirk, 5 hours at 20').card).toMatchObject({currency: 'PHP', proposal: {unitPrice: '20'}});
});

test('the first of two jobs keeps its own name', () => {
  expect(read('Invoice Haven Coffee 2,500 for a logo and 1,000 for a poster').card).toMatchObject({kind: 'draft', proposal: {client: 'Haven Coffee', description: 'Logo', unitPrice: '2500', asks: ['I didn’t use 1,000.']}});
});

test('everything Aries can count has its plural', () => {
  for (const unit of ['day', 'week', 'month', 'item', 'unit', 'session', 'page', 'piece']) {
    const {card} = read(`Invoice for Dirk, 2 ${unit}s x 1500`);
    if (card?.kind !== 'draft') throw new Error('Not an invoice');
    expect(card.proposal.unit).toBe(unit);
    expect(unitFor('2', unit)).toBe(unit + 's');
    expect(unitFor('1', unit)).toBe(unit);
  }
});

test('a dollar sign means the usual currency only where that is a dollar', () => {
  const currencyOf = (home: string) => { const {card} = read('Invoice for Dirk, 3 hours x $80', home); return card?.kind === 'draft' ? [card.currency, card.proposal.asks?.length ?? 0] : null; };
  expect(currencyOf('USD')).toEqual(['USD', 0]);
  expect(currencyOf('AUD')).toEqual(['AUD', 0]);
  expect(currencyOf('PHP')).toEqual(['PHP', 1]);
});

test.describe('with a saved client', () => {
  test.use({baseURL: 'http://127.0.0.1:4174'});

  /** Signed in with one saved client, Dirk, who has his own design. When `broken`, that design can't be read later. */
  async function withDirk(page: Page, broken = false) {
    await page.setViewportSize({width: 390, height: 844});
    const {login} = await prepare(page, true);
    const kept: unknown[] = [], saved: Array<{customer?: {name: string; email: string}; invoice: {currency: string}}> = [];
    const dirk = {id: ID, name: 'Dirk', email: 'dirk@example.test', design: null as unknown, estimate_count: 0, money: [], estimates: [], activity: []};
    await page.route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => route.fulfill({json: [{id: ID, name: 'Dirk', email: dirk.email}]}));
    const state = {broken: false};
    await page.route('**/api/v1/personal/clients/**', route => {
      const request = route.request(), {pathname} = new URL(request.url());
      if (pathname.endsWith('/clients/design')) { kept.push(request.postDataJSON()); return route.fulfill({json: {id: ID, name: 'Dirk', created: false}}); }
      if (pathname.endsWith('/design')) { dirk.design = request.postDataJSON(); return route.fulfill({status: 204, body: ''}); }
      return state.broken ? route.fulfill({status: 503, json: {detail: 'Unavailable'}}) : route.fulfill({json: dirk});
    });
    await page.route('**/api/v1/personal/drafts/*', async route => {
      if (route.request().method() !== 'POST') return route.fulfill({status: 404, json: {detail: 'Unavailable'}});
      const content = route.request().postDataJSON();
      saved.push(content);
      const totals = await (await page.request.post('/api/v1/draft/invoice-totals', {data: content.invoice})).json();
      return route.fulfill({json: {status: 'complete', snapshot: {version: 1, content, totals}, next_draft_id: null}});
    });
    await login();
    await page.getByText('Skip for now').click();
    await page.goto('/#clients/' + ID);
    await page.getByRole('button', {name: /Invoice design/}).click();
    await page.getByRole('dialog').getByRole('listitem').filter({hasText: 'Imperial Navy'}).getByRole('button').click();
    await expect(page.getByRole('dialog')).toBeHidden();
    state.broken = broken;
    await page.goto('/#home');
    await page.getByLabel('Ask AI or create an invoice').fill('Invoice Dirk for web design, 3 hours x €80, due in 14 days');
    await page.getByRole('button', {name: 'Send', exact: true}).click();
    const chat = page.getByRole('dialog', {name: 'Chat with Aries'});
    await expect(chat.getByRole('region', {name: 'Invoice', exact: true})).toContainText('€240.00');
    await expect(chat.getByRole('region', {name: 'Invoice', exact: true})).toContainText('Net 14 days');
    await chat.getByRole('button', {name: 'Use this'}).click();
    await expect(page.getByRole('button', {name: /^Bill to Dirk/})).toContainText('dirk@example.test');
    await expect(page.getByTestId('quote-total')).toHaveText('€240.00');
    return {kept, saved};
  }
  const save = async (page: Page) => {
    await page.getByRole('button', {name: 'Review', exact: true}).click();
    await answerSender(page);
    const review = reviewPage(page);
    await review.getByRole('button', {name: 'Save', exact: true}).click();
    await expect(review.getByRole('status')).toContainText('Invoice saved.');
    return review;
  };

  test('an invoice from the chat keeps its currency, and the client’s email and own design', async ({page}) => {
    const {kept, saved} = await withDirk(page);
    await expect(page.getByText('This invoice uses the design you saved for Dirk.')).toBeVisible();
    const review = await save(page);
    await expect(review.locator('.pi')).toBeVisible();
    expect(saved.at(-1)).toMatchObject({customer: {name: 'Dirk', email: 'dirk@example.test'}, invoice: {currency: 'EUR'}, presentation: {design: {name: 'Imperial Navy'}}});
    expect(kept).toEqual([expect.objectContaining({client_name: 'Dirk', design: expect.objectContaining({design: expect.objectContaining({name: 'Imperial Navy'})})})]);
  });

  test('a client’s design that could not be read is never replaced by saving', async ({page}) => {
    const {kept, saved} = await withDirk(page, true);
    await save(page);
    expect(saved.at(-1)).toMatchObject({customer: {name: 'Dirk', email: 'dirk@example.test'}});
    expect(kept).toEqual([]);
  });
});
