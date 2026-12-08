import {test, expect, devices} from '@playwright/test';

// iOS Safari zooms the page when a focused field's text is under 16px. On touch screens every text
// field must be at least 16px, so typing never zooms (people can still pinch-zoom on purpose).
// The device's browser type is a worker option; the suite runs on its configured Chromium.
const {defaultBrowserType: _browser, ...iPhone} = devices['iPhone 13'];
test.use(iPhone);

const fieldsUnder16px = () => [...document.querySelectorAll<HTMLElement>('input, textarea, select')]
  .filter(el => !['checkbox', 'radio', 'range', 'file', 'hidden'].includes((el as HTMLInputElement).type ?? ''))
  .map(el => ({name: el.getAttribute('aria-label') ?? el.getAttribute('name') ?? el.getAttribute('placeholder') ?? el.id ?? el.tagName, size: parseFloat(getComputedStyle(el).fontSize)}))
  .filter(f => f.size < 16);

for (const route of ['#home', '#invoices', '#invoices/new', '#templates', '#clients', '#settings', '#welcome']) {
  test(`no text field on ${route} is small enough to trigger iOS zoom`, async ({page}) => {
    await page.goto('/' + route);
    await page.waitForTimeout(800);
    if (route === '#welcome') {
      await page.getByRole('radio', {name: /For a business/}).click();
      await page.getByRole('button', {name: 'Continue', exact: true}).click();
    }
    if (route === '#home') await page.getByRole('button', {name: 'Search'}).click();
    expect(await page.evaluate(fieldsUnder16px)).toEqual([]);
  });
}

test('the sign-in email and code fields are 16px or larger', async ({page}) => {
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  expect(await page.evaluate(fieldsUnder16px)).toEqual([]);
  await page.getByLabel('Email address').fill('owner@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').waitFor();
  expect(await page.evaluate(fieldsUnder16px)).toEqual([]);
});
