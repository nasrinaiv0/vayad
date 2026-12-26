import {expect, test, type Page} from '@playwright/test';

/* The app in made-up words that are 40% longer than English (lib/i18n/testWords.ts), on the narrowest phone, and once from
   right to left. Only texts that go through t() change, so this grows with every file that is wrapped. */
const PAGES = ['home', 'invoices', 'invoices/i44', 'invoices/new', 'templates', 'automation', 'clients', 'clients/atlas', 'notifications', 'premium', 'help', 'welcome',
  'settings', ...['profile', 'methods', 'terms-policies', 'invoice-defaults', 'connected', 'routines', 'recurring', 'automation-history', 'appearance', 'language-region',
    'notifications', 'mfa', 'sessions', 'privacy', 'data', 'delete', 'help-about'].map(panel => 'settings/' + panel)];

const speaks = (page: Page, code: string) => page.addInitScript(chosen => {
  localStorage.setItem('vayad.test-words', 'on');
  localStorage.setItem('vayad.language', chosen);
}, code);

/** What sticks out of the page, except inside something that scrolls sideways on purpose. */
const sticksOut = (page: Page) => page.evaluate(() => {
  const wide = document.documentElement.scrollWidth - innerWidth;
  if (wide <= 0) return [];
  const scrolls = (element: Element | null): boolean => !!element && element !== document.body && (/auto|scroll|hidden|clip/.test(getComputedStyle(element).overflowX) || scrolls(element.parentElement));
  return [`${wide}px too wide`, ...[...document.body.querySelectorAll('*')].filter(element => {
    const {left, right, width} = element.getBoundingClientRect();
    return width > 0 && (right > innerWidth + 1 || left < -1) && !scrolls(element.parentElement);
  }).slice(0, 4).map(element => element.tagName.toLowerCase() + '.' + String(element.getAttribute('class')))];
});

for (const [language, direction] of [['de', 'ltr'], ['ar', 'rtl']] as const) test(`longer words fit on every page at 320 px, ${direction}`, async ({page}) => {
  test.setTimeout(180_000);
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.setViewportSize({width: 320, height: 640});
  await speaks(page, language);
  await page.goto('/#settings/language-region');
  await expect(page.locator('html')).toHaveAttribute('dir', direction);
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  await expect(page.getByRole('heading', {name: /^\[.*\]$/}).first(), 'the page uses the test words').toBeVisible();
  const problems: Record<string, string[]> = {};
  for (const path of PAGES) {
    await page.evaluate(hash => { location.hash = hash; }, path);
    await expect(page.locator('main, [role=main]').first()).toBeVisible();
    await expect(page.locator('.skel, .skeleton')).toHaveCount(0);
    const found = await sticksOut(page);
    if (found.length) problems[path] = found;
  }
  expect(problems).toEqual({});
});
