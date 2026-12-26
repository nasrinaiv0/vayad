import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {speak} from '../src/lib/i18n';
import {LANGUAGES} from '../src/lib/i18n/languages';
import {formatDate, formatInstant, formatMinor} from '../src/lib/format';

const words = (text: string) => [...text].map(letter => /[aeiou]/i.test(letter) ? '.{1,4}' : '.').join('');
/** A text in the test words: accents, and vowels that repeat. */
const made = (text: string) => new RegExp('^\\[' + words(text));
const languageField = (page: Page) => page.locator('#sec-language .picker-field').first();
const sheet = (page: Page) => page.locator('dialog[open]');

test('without translations there is no choice, and the page says that Vayad is in English', async ({page}) => {
  await page.goto('/#settings/language');
  await expect(page.getByRole('button', {name: /^Dates and numbers/})).toContainText('Same as the app');
  await expect(page.getByText('Vayad’s own words are in English.', {exact: false})).toBeVisible();
  await expect(page.getByRole('button', {name: /^App language/})).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
});

test.describe('on a phone in Spanish', () => {
  test.use({locale: 'es-MX', viewport: {width: 390, height: 844}});
  test.beforeEach(({page}) => page.addInitScript(() => localStorage.setItem('vayad.test-words', 'on')));

  test('Vayad starts in the language of the phone, and Bisaya is found by that name', async ({page}) => {
    await page.goto('/#settings/language');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(languageField(page)).toContainText(made('Same as this device'));
    // Dates follow the app.
    await expect(page.locator('.facts').first()).toContainText('31 dic 2026');
    await languageField(page).click();
    const options = sheet(page).locator('.picker-option');
    await expect(options).toHaveCount(LANGUAGES.length + 1);
    await expect(options.nth(1)).toHaveText('Español');
    // Each language in its own words and script, marked so that a screen reader says it right.
    await expect(sheet(page).getByText('العربية', {exact: true})).toHaveAttribute('lang', 'ar');
    await sheet(page).getByRole('searchbox').fill('bisaya');
    await expect(options).toHaveCount(1);
    await options.click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ceb');
    await expect(languageField(page)).toContainText('Cebuano (Bisaya)');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('lang', 'ceb');
    // And back to following the phone.
    await languageField(page).click();
    await options.nth(1).click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
  });

  test('from right to left the page turns around, and money keeps its digits in order', async ({page}) => {
    await page.addInitScript(() => localStorage.setItem('vayad.language', 'ar'));
    await page.goto('/#settings/language');
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    const field = await languageField(page).boundingBox(), arrow = await languageField(page).locator('svg').boundingBox();
    expect(arrow!.x - field!.x, 'the arrow is on the left').toBeLessThan(20);
    await expect(page.locator('.facts').first()).toContainText('1,234,567.89');
    const violations = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.violations.map(({id}) => id)).toEqual([]);
  });

  test('a choice that can’t be kept changes nothing and says so', async ({page}) => {
    await page.addInitScript(() => {
      const keep = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) { if (key === 'vayad.language') throw new Error('full'); keep.call(this, key, value); };
    });
    await page.goto('/#settings/language');
    await languageField(page).click();
    await sheet(page).getByRole('button', {name: 'Deutsch'}).click();
    await expect(page.getByRole('alert')).toHaveText(made('The language'));
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(languageField(page)).toBeEnabled();
  });
});

test('a country offers its language, on by itself only where the device speaks it', async ({browser}) => {
  for (const locale of ['en-US', 'ja-JP']) {
    const context = await browser.newContext({locale}), page = await context.newPage();
    await page.addInitScript(() => {
      // Only once: the page opens again in the new language, and what was chosen has to be there still.
      if (localStorage.getItem('vayad.test-words')) return;
      localStorage.setItem('vayad.preferences', JSON.stringify({intro: false}));
      localStorage.setItem('vayad.test-words', 'on');
      localStorage.setItem('vayad.language', 'en');
    });
    await page.goto('/#settings/region');
    await page.getByRole('button', {name: /^Country or region/}).click();
    await sheet(page).getByRole('searchbox').fill('Japan');
    await page.keyboard.press('Enter');
    const speaks = page.getByRole('switch', {name: 'Show Vayad in 日本語'});
    await expect(speaks).toHaveAttribute('aria-checked', String(locale === 'ja-JP'));
    await page.getByRole('button', {name: 'Use these'}).click();
    await expect(page.locator('html')).toHaveAttribute('lang', locale === 'ja-JP' ? 'ja' : 'en');
    await expect(page.locator('.facts').first()).toContainText('123,456,789');
    await context.close();
  }
});

test('dates, times and money follow the language of the app', () => {
  const said = (code: string) => {
    speak(LANGUAGES.find(one => one.code === code) ?? LANGUAGES[0]!, {});
    return [formatDate('2026-12-31'), formatInstant('2026-01-17T01:00:00Z', 'Asia/Manila'), formatMinor('EUR', 123456789, {cents: true})];
  };
  expect(said('en')).toEqual(['Dec 31, 2026', 'Sat 17 Jan, 09:00', '€1,234,567.89']);
  expect(said('de')).toEqual(['31. Dez. 2026', 'Sa., 17. Jan., 09:00', '€1.234.567,89']);
  expect(said('ru')[2]).toBe('€1\u00a0234\u00a0567,89');
  expect(said('ceb')[0]).toContain('Dis');
  speak(LANGUAGES[0]!, {});
});
