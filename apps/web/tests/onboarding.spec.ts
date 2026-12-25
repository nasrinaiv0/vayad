import {test, expect, type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {continueSteps, noHorizontalOverflow} from './helpers';

// Fictional identity and business; Supabase is mocked at the fixture URL used by the test server.
const SUPABASE = 'https://vayad-fixture.supabase.co';
const uid = '22222222-2222-4222-8222-222222222222';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647, aal: 'aal1'})).toString('base64url'), 'fixture'].join('.');
const session = {access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
  user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'owner@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}};
const LOGO = 'apps/web/tests/fixtures/fictional-logo.png';
// Production CSP is img-src 'self' blob: — data: images would silently fail there.
async function imagesAllowedByCsp(page: Page) {
  expect(await page.locator('img[src^="data:"]').count(), 'no data: images (blocked by img-src in production)').toBe(0);
  for (const img of await page.locator('img[src^="blob:"]').all()) {
    await expect.poll(() => img.evaluate(el => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  }
}
/** Finite, time-based entrance animations (step turns, cards dealing in) blend colours mid-flight;
 * wait them out. Infinite loops and scroll-driven animations never finish, so they are skipped. */
const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations()
  .filter(a => a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity)
  .map(a => a.finished.catch(() => undefined))));
const axe = async (page: Page) => {
  await settled(page);
  return new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
};

async function openSignIn(page: Page) {
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  return page.getByRole('dialog', {name: 'Sign in to Vayad'});
}

test('sign-in offers Apple, Google and an emailed code, with no password', async ({page}) => {
  const authorize: string[] = [];
  await page.route(`${SUPABASE}/auth/v1/authorize**`, route => { authorize.push(route.request().url()); return route.fulfill({body: 'ok'}); });
  await page.goto('/#home');
  const dialog = await openSignIn(page);
  await expect(dialog.getByRole('button', {name: 'Continue with Apple'})).toBeVisible();
  await expect(dialog.getByRole('button', {name: 'Continue with Google'})).toBeVisible();
  await expect(dialog.getByLabel('Email address')).toBeVisible();
  await expect(dialog.getByLabel('Password')).toHaveCount(0);
  expect((await axe(page)).violations).toEqual([]);
  await dialog.getByRole('button', {name: 'Continue with Google'}).click();
  await expect.poll(() => authorize.length).toBe(1);
  const url = new URL(authorize[0]!);
  expect(url.searchParams.get('provider')).toBe('google');
  expect(url.searchParams.get('code_challenge')).toBeTruthy(); // PKCE
  expect(url.searchParams.get('redirect_to')).toBe('http://127.0.0.1:4173/');
});

test('a failed sign-in return is reported and the code is removed from the address bar', async ({page}) => {
  await page.goto('/?code=not-a-real-code#home');
  await expect(page.getByText(/Start again in the same browser/)).toBeVisible();
  expect(new URL(page.url()).searchParams.has('code')).toBe(false);
  await expect(page).toHaveURL(/#home$/);
});

test('email sign-in leads into business onboarding; only category and colours reach the designer', async ({page}) => {
  // The chosen design reaching the invoice is the entitled path: simulate a plan that includes it.
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), premium_designs: true}});
  });
  const sent: {otp?: unknown; profile?: unknown; brief?: string} = {};
  await page.route(`${SUPABASE}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (path === '/auth/v1/otp') { sent.otp = request.postDataJSON(); return route.fulfill({json: {}}); }
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: session});
    if (path === '/rest/v1/business_profiles' && request.method() === 'POST') { sent.profile = request.postDataJSON(); return route.fulfill({status: 201, json: []}); }
    return route.fulfill({json: []});
  });
  page.on('request', request => { if (request.url().endsWith('/api/v1/designs/generate')) sent.brief = request.postData() ?? ''; });

  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const dialog = await openSignIn(page);
  await dialog.getByLabel('Email address').fill('owner@example.test');
  await dialog.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await expect(dialog.getByText('We sent a 6-digit code and a sign-in link to')).toBeVisible();
  expect(sent.otp).toMatchObject({email: 'owner@example.test', create_user: true});
  await dialog.getByLabel('Sign-in code').fill('123456'); // a full code submits itself

  // First sign-in without a profile: onboarding opens full screen.
  await expect(page.getByRole('heading', {name: 'How will you use Vayad?'})).toBeVisible();
  await expect(page.getByRole('banner')).toHaveCount(0);
  await page.getByRole('radio', {name: /For a business/}).click();
  await continueSteps(page);

  await page.locator('input[type="file"]').setInputFiles(LOGO);
  await expect(page.getByRole('img', {name: 'Business logo'})).toBeVisible();
  await imagesAllowedByCsp(page);
  await page.getByLabel('Business name').fill('Altavera Consulting Group');
  await page.getByLabel('Business type').selectOption('Corporation');
  await page.getByLabel('Category').selectOption('consulting');
  expect((await axe(page)).violations).toEqual([]);
  await continueSteps(page);
  await page.getByLabel('Email').fill('billing@altavera.example');
  await page.getByLabel('Contact number').fill('+63 917 555 1234');
  await page.getByLabel('Business address').fill('1200 Meridian Tower, Makati City');
  // The extras are folded. A value the browser refuses opens them again, so Continue never fails silently.
  const extras = page.getByText('Website, tax number and tagline');
  await extras.click();
  await page.getByLabel('Website').fill('altavera.example');
  await extras.click();
  await expect(page.getByLabel('Website')).toBeHidden();
  await continueSteps(page);
  await expect(page.getByLabel('Website')).toBeFocused();
  await page.getByLabel('Website').fill('https://altavera.example');
  await page.getByLabel('Tax number (TIN)').fill('000-123-456-000');
  await continueSteps(page);
  // Ready-made terms go in as they are and stay editable.
  await page.getByText('Terms and policies', {exact: true}).click();
  await page.getByRole('button', {name: 'Choose ready-made terms'}).click();
  const picker = page.getByRole('dialog', {name: 'Terms & policies'});
  await picker.getByRole('button', {name: 'Use this'}).first().click();
  await expect(picker).toHaveCount(0);
  const terms = page.getByRole('textbox', {name: 'Your wording'});
  await expect(terms).not.toHaveValue('');
  await terms.fill('Rescheduling is free until the day before.');
  expect((await axe(page)).violations).toEqual([]);
  await continueSteps(page);

  const designs = page.getByRole('radiogroup', {name: 'Invoice designs'}).getByRole('radio');
  await expect(designs).toHaveCount(3);
  const brief = JSON.parse(sent.brief ?? '{}') as Record<string, unknown>;
  expect(Object.keys(brief).sort()).toEqual(['category', 'count', 'description', 'palette_hint', 'style', 'use', 'use_ai']);
  expect(brief.use_ai).toBe(false);
  expect(brief.description).toBe('');
  expect(brief.category).toBe('consulting');
  expect(sent.brief).not.toMatch(/Altavera|altavera|555|Meridian|123-456|Rescheduling|owner@/);
  expect((await axe(page)).violations).toEqual([]);
  expect(await noHorizontalOverflow(page)).toBeTruthy();
  await imagesAllowedByCsp(page);
  await expect(page.locator('.design-card img.pi-logo').first()).toBeVisible();

  const second = designs.nth(1);
  const chosen = (await second.locator('.design-name').textContent())?.trim();
  await second.click();
  await expect(second).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', {name: 'Use this design'}).click();
  await expect(page.getByRole('heading', {name: 'You’re all set'})).toBeVisible();
  await page.getByRole('button', {name: 'Start invoicing'}).click();

  // Back where the user was, with the chrome restored; the profile was saved with the chosen design.
  await expect(page).toHaveURL(/#invoices$/);
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  const profile = sent.profile as {owner_id: string; profile: {name: string; logo: string; website: string; taxId: string; policies: string; design: {name: string}; brandColours: string[]}};
  expect(profile.owner_id).toBe(uid);
  expect(profile.profile.name).toBe('Altavera Consulting Group');
  expect(profile.profile.logo).toMatch(/^data:image\/png;base64,/);
  expect(profile.profile.design.name).toBe(chosen);
  expect(profile.profile).toMatchObject({website: 'https://altavera.example', taxId: '000-123-456-000', policies: 'Rescheduling is free until the day before.'});

  // The editor previews invoices in the chosen design, with Vayad's own data in it.
  await page.setViewportSize({width: 834, height: 1194});
  await page.goto('/#invoices/new');
  const paper = page.getByRole('complementary', {name: 'Live preview'}).locator('article.pi');
  await expect(paper).toBeVisible();
  await expect(paper).toContainText('Altavera Consulting Group');
  await expect(paper).toContainText('+63 917 555 1234');
  await expect(paper).toContainText('Rescheduling is free until the day before.');
  await expect(paper.locator('img.pi-logo')).toBeVisible();
  await imagesAllowedByCsp(page);
});

test('guests can set up a personal profile and design from Settings', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#settings');
  await page.getByRole('button', {name: /Business details & invoice design/}).click();
  await expect(page).toHaveURL(/#welcome$/);
  await page.getByRole('radio', {name: /For personal use/}).click();
  await continueSteps(page);
  await page.getByLabel('Your name').fill('Mara Santos');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page, 3); // your details, contact, payment
  await expect(page.getByRole('radiogroup', {name: 'Invoice designs'}).getByRole('radio')).toHaveCount(3);
  await page.getByRole('button', {name: 'Use this design'}).click();
  await page.getByRole('button', {name: 'Start invoicing'}).click();
  await expect(page).toHaveURL(/#settings$/);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('vayad.profile.guest') ?? 'null') as {use: string; name: string; design: {name: string} | null});
  expect(stored).toMatchObject({use: 'personal', name: 'Mara Santos'});
  expect(stored.design?.name).toBeTruthy();
});

test('every design keeps the logo, title, tables and total in the same places', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#welcome');
  await page.getByRole('radio', {name: /For a business/}).click();
  await continueSteps(page);
  await page.getByLabel('Business name').fill('Altavera Consulting Group');
  await page.getByRole('button', {name: 'Use name'}).click();
  await continueSteps(page, 3); // identity, contact, payment
  const seen = new Set<string>();
  const cards = page.locator('.design-card article.pi');
  const names = () => cards.evaluateAll(list => list.map(card => card.getAttribute('aria-label')).join('|'));
  let previous = '';
  let places: Array<{part: string; x: number; y: number}> | null = null;
  for (let round = 0; round < 4; round++) {
    await expect(cards).toHaveCount(3);
    // "More styles" leaves the old three cards up until the next set arrives; wait for the swap so the
    // new cards' deal-in is running (and can be waited out) before anything is measured.
    await expect.poll(names).not.toBe(previous);
    previous = await names();
    // Measure settled cards: their 3D deal-in (rotateX) foreshortens vertical distances while it runs.
    await settled(page);
    for (const card of await cards.all()) {
      const name = await card.getAttribute('aria-label');
      // Owner direction, 25 December 2026: QR code, business details, quantities and amounts never move.
      const found = await card.evaluate(article => {
        const box = article.getBoundingClientRect();
        return ['.pi-brand', '.pi-title', '.pi-facts', '.pi-items', '.pi-qr', '.pi-totals', '.pi-notes'].map(part => {
          const {left, right, top} = article.querySelector(part)!.getBoundingClientRect();
          return {part, x: ((part === '.pi-title' ? right : left) - box.left) / box.width * 100, y: (top - box.top) / box.width * 100};
        });
      });
      places ??= found;
      // A display typeface may change a line's height a little; a block may never move by 1% of the page.
      found.forEach(({part, x, y}, i) => {
        expect(Math.abs(x - (places?.[i]?.x ?? NaN)), `${name}: ${part} across`).toBeLessThan(.5);
        expect(Math.abs(y - (places?.[i]?.y ?? NaN)), `${name}: ${part} down`).toBeLessThan(1);
      });
      seen.add(name ?? '');
    }
    await page.getByRole('button', {name: 'More styles'}).click();
  }
  expect(seen.size).toBeGreaterThanOrEqual(6);
});

test('standalone email sign-in opens onboarding once and returns to the workspace', async ({page}) => {
  await page.route(SUPABASE + '/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify') return route.fulfill({json: session});
    return route.fulfill({json: []});
  });
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill(session.user.email);
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123 456');
  await expect(page.getByRole('heading', {name: 'How will you use Vayad?'})).toBeVisible();
  await page.getByRole('button', {name: 'Skip for now'}).click();
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
});
