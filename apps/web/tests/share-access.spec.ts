import {expect, test, type Page} from '@playwright/test';
import {answerSender, fromReviewMenu, reviewPage} from './helpers';
import {identity, prepare} from './sessionFixture';

/* A review can stay open while the account, plan or draft behind it changes.
 * These cases use the real account gate and record only what would leave the page. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

/** Every way the invoice can leave the review. The PDF is made already; only sharing it is left. */
const WAYS = ['Send', 'Share the PDF', 'Print'] as const;
type Way = typeof WAYS[number];
const CLIENT = 'Fictional Studio';
const draftKey = 'vayad.draft.' + identity(1);
const plan = '**/api/v1/capabilities';

const storedDraft = (clientName: string) => JSON.stringify({currency: 'PHP', clientName, issueDate: '2026-12-01',
  termsDays: 30, notes: '', lines: [{description: 'Design review', quantity: '3', unit_price: '9.25'}]});

async function openReview(page: Page, way: Way) {
  await page.addInitScript(() => {
    const sent: string[] = [];
    Object.assign(window, {sent, print: () => { sent.push('printed ' + document.title); window.dispatchEvent(new Event('afterprint')); }});
    window.open = url => { sent.push(String(url)); return {opener: window} as unknown as Window; };
    Object.defineProperty(navigator, 'canShare', {configurable: true, value: () => true});
    Object.defineProperty(navigator, 'share', {configurable: true, value: async ({text, files}: ShareData) => { sent.push(files?.[0]?.name ?? text ?? ''); }});
  });
  await page.route('**/templates/*/draft.pdf*', route => route.fulfill({contentType: 'application/pdf', body: '%PDF-1.4\ncontent\n%%EOF'}));
  const fixture = await prepare(page, true);
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft(CLIENT)]);
  await fixture.login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  await answerSender(page);
  const review = reviewPage(page), pdf = page.getByRole('dialog', {name: 'Your PDF'}), send = page.getByRole('dialog', {name: 'Send', exact: true});
  await expect(review.getByRole('button', {name: 'Send'})).toBeEnabled();
  if (way === 'Share the PDF') {
    await fromReviewMenu(page, 'Save or share the PDF');
    await expect(pdf.getByRole('button', {name: 'Share'})).toBeEnabled();
  }
  const go = () => way === 'Send' ? review.getByRole('button', {name: 'Send'}).click()
    : way === 'Print' ? fromReviewMenu(page, 'Print') : pdf.getByRole('button', {name: 'Share'}).click();
  /** Where this way says that a check failed. */
  const said = (way === 'Share the PDF' ? pdf : review).getByRole('status');
  /** Nothing went out: no app was opened, no file shared, no page printed, and the Send sheet stayed shut. */
  const nothingLeft = async () => {
    await page.waitForTimeout(300);
    await expect(send).toHaveCount(0);
    expect(await sent(page)).toEqual([]);
  };
  return {...fixture, review, pdf, send, go, said, nothingLeft};
}

const sent = (page: Page) => page.evaluate(() => (Reflect.get(window, 'sent') as string[]).map(value => {
  try { return decodeURIComponent(value); } catch { return value; }
}));

/** Another tab signed in as someone else: the shared cookie now names a different owner. */
async function switchOwner(page: Page) {
  const cookies = (await page.context().cookies()).filter(cookie => /^sb-vayad-fixture-auth-token(\.\d+)?$/.test(cookie.name))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', {numeric: true}));
  const [first] = cookies;
  if (!first) throw new Error('No session cookie');
  const raw = decodeURIComponent(cookies.map(cookie => cookie.value).join(''));
  const session: {user: {id: string}} = JSON.parse(Buffer.from(raw.replace(/^base64-/, ''), 'base64url').toString());
  session.user.id = identity(2);
  await page.context().clearCookies();
  await page.context().addCookies([{name: 'sb-vayad-fixture-auth-token', domain: first.domain, path: '/',
    value: 'base64-' + Buffer.from(JSON.stringify(session)).toString('base64url')}]);
}

/** The app is chosen first. Its message can be read before the app opens. */
async function openWhatsApp(page: Page) {
  await page.getByRole('dialog', {name: 'Send', exact: true}).getByRole('button', {name: /^WhatsApp/}).click();
  await page.getByRole('dialog', {name: 'WhatsApp'}).getByRole('button', {name: 'Open WhatsApp'}).click();
}

test('Send opens after a check, and the client’s address is in the app that opens', async ({page}) => {
  const {go, send} = await openReview(page, 'Send');
  const checked = page.waitForRequest(plan);
  await go();
  await checked;
  await expect(send).toBeVisible();
  await openWhatsApp(page);
  await expect.poll(async () => (await sent(page))[0]).toMatch(/^https:\/\/wa\.me\//);
});

test('the PDF is shared as one file, named after its number, after a check', async ({page}) => {
  const {go, pdf} = await openReview(page, 'Share the PDF');
  const checked = page.waitForRequest(plan);
  await go();
  await checked;
  await expect.poll(() => sent(page)).toEqual(['invoice-INV-0001.pdf']);
  // Vayad can't see what happened in the other app, so it doesn't say that anything was sent.
  await expect(pdf).not.toContainText(/sent|shared/i);
});

test('printing checks access, then prints once', async ({page}) => {
  const {go} = await openReview(page, 'Print');
  const checked = page.waitForRequest(plan);
  await go();
  await checked;
  await expect.poll(() => sent(page)).toEqual(['printed invoice-INV-0001']);
});

test('the open Send sheet holds no copyable link to the draft, and refuses one that another tab replaced', async ({page}) => {
  const {go, send} = await openReview(page, 'Send');
  await go();
  await expect(send).toBeVisible();
  await expect(send.locator('a[href]')).toHaveCount(0);
  await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft('Newer client')]);
  await openWhatsApp(page);
  await page.waitForTimeout(300);
  expect(await sent(page)).toEqual([]);
});

for (const way of WAYS) {
  test(way + ': nothing leaves after the session is revoked', async ({page}) => {
    const {go, nothingLeft} = await openReview(page, way);
    await page.route(plan, route => route.fulfill({status: 401, json: {detail: 'Verified session required'}}));
    await go();
    await expect(page.getByRole('button', {name: 'Return to sign-in'})).toBeVisible();
    await nothingLeft();
  });

  test(way + ': nothing leaves after another account becomes active', async ({page}) => {
    const {go, nothingLeft} = await openReview(page, way);
    await switchOwner(page);
    await go();
    await nothingLeft();
  });

  test(way + ': nothing leaves after the plan ends, and the draft stays', async ({page}) => {
    const {go, nothingLeft, review, setPaid} = await openReview(page, way);
    setPaid(false);
    await go();
    await expect(review.getByRole('button', {name: 'Send'})).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(review).toContainText(CLIENT);
    await nothingLeft();
  });

  test(way + ': nothing leaves after another tab replaces the draft', async ({page}) => {
    const {go, nothingLeft} = await openReview(page, way);
    await page.evaluate(([key, value]) => localStorage.setItem(key!, value!), [draftKey, storedDraft('Newer client')]);
    await go();
    await expect(page.getByText(/changed in another tab/)).toBeVisible();
    await nothingLeft();
  });

  test(way + ': a check that cannot finish lets nothing leave, and can be tried again', async ({page}) => {
    const {go, said, nothingLeft, send} = await openReview(page, way);
    await page.route(plan, route => route.fulfill({status: 503, json: {detail: 'unavailable'}}));
    await go();
    await expect(said.filter({hasText: way === 'Print' ? 'Nothing was printed' : 'Nothing was shared'})).toBeVisible();
    await nothingLeft();
    await page.unroute(plan);
    await go();
    if (way === 'Send') await expect(send).toBeVisible();
    else await expect.poll(async () => (await sent(page)).length).toBe(1);
  });
}

test('leaving during the check lets nothing leave', async ({page}) => {
  const {go, nothingLeft, review} = await openReview(page, 'Send');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => { await held; await route.fallback(); });
  const started = page.waitForRequest(plan);
  await go();
  await started;
  await page.goBack();
  await expect(review).toHaveCount(0);
  release();
  await nothingLeft();
});

test('a check that stalls gives up before the browser forgets the tap', async ({page}) => {
  const {go, said, nothingLeft} = await openReview(page, 'Share the PDF');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => { await held; await route.fallback(); });
  await go();
  await expect(said).toContainText('Checking your access');
  await expect(said).toContainText('Nothing was shared', {timeout: 5000});
  release();
  await nothingLeft();
});

test('a slow older plan response cannot undo a downgrade found while sending', async ({page}) => {
  const {go, nothingLeft, review, setPaid} = await openReview(page, 'Send');
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  await page.route(plan, async route => {
    const response = await route.fetch();
    await held;
    await route.fulfill({response, json: {...await response.json(), verified_identity: true, premium_designs: true, ai_assistant: true}});
  }, {times: 1});
  const older = page.waitForRequest(plan);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await older;
  setPaid(false);
  await go();
  await expect(review.getByRole('button', {name: 'Send'})).toHaveCount(0);
  const settled = page.waitForResponse(plan);
  release();
  await settled;
  await page.waitForTimeout(300);
  await expect(review.getByRole('button', {name: 'Send'})).toHaveCount(0);
  await nothingLeft();
});
