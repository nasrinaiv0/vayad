import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import catalog from '../../../contracts/markets/catalog.json' with {type: 'json'};
import {byLetter, matching} from '../src/components/ui/pickerOptions';
import {suggestionFor} from '../src/features/settings/countryFit';
import {countryNames} from '../src/lib/localNames';
import {findDeviceCountry} from '../src/lib/regions';

const named = (language: string) => {
  const names = new Intl.DisplayNames([language], {type: 'region'});
  return catalog.countries.map(({code, name}) => ({code, name: names.of(code) ?? name, also: [name]}));
};
const titles = (language: string) => byLetter(named(language), language).map(({title}) => title).join('');

test('names are filed under the letters of the language', () => {
  expect(titles('en')).toBe('ABCDEFGHIJKLMNOPQRSTUVWYZ');
  // Å is an A in English and the last but one letter in Swedish. Czech has a letter "Ch" after H.
  expect(titles('sv')).toMatch(/ZÅÖ$/);
  expect(titles('cs')).toMatch(/HChI/);
  expect(titles('fr')).toContain('DEFGHIJ');
  expect(titles('ko')).toBe('ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎ');
  expect(titles('th')).toMatch(/^กขค/);
  // Chinese has no such letters, so the list has no headings. Nobody is lost on the way.
  expect(titles('zh-Hans')).toBe('');
  for (const language of ['en', 'cs', 'th', 'ar', 'zh-Hans'])
    expect(new Set(byLetter(named(language), language).flatMap(({options}) => options.map(({code}) => code))).size, language).toBe(250);
});

test('a country is found by its name in either language, its code and what people call it', () => {
  const german = named('de');
  expect(matching(german, 'DEUTSCH')[0]?.code).toBe('DE');
  expect(matching(german, 'germany')[0]?.code).toBe('DE');
  expect(matching(german, 'cote')[0]?.code).toBe('CI');
  const names = countryNames();
  for (const [typed, code] of [['us', 'US'], ['usa', 'US'], ['uk', 'GB'], ['turkey', 'TR'], ['holland', 'NL'], ['kosovo', 'XK'], ['kong', 'HK'], ['iceland', 'IS']])
    expect(matching(names, String(typed))[0]?.code, typed).toBe(code);
  expect(matching(names, 'atlantis')).toEqual([]);
});

test('a country suggests its money, its dates and a language only where people don’t read the one in use', () => {
  const offered = new Set(['en', 'ja', 'de', 'fil', 'pt-BR']);
  expect(suggestionFor('JP', 'en', offered)).toEqual({currency: 'JPY', dates: 'ymd', language: 'ja'});
  expect(suggestionFor('JP', 'en', new Set(['en'])), 'no Japanese yet').toEqual({currency: 'JPY', dates: 'ymd', language: null});
  expect(suggestionFor('PH', 'en', offered)?.language).toBeNull();
  expect(suggestionFor('DE', 'pt-BR', offered)?.language).toBe('de');
  expect(suggestionFor('BR', 'ja', offered)?.language, 'the Portuguese that is offered').toBe('pt-BR');
  expect(suggestionFor('AQ', 'en', offered)).toEqual({currency: null, dates: 'dmy', language: null});
  expect(suggestionFor('ZZ', 'en', offered)).toBeNull();
});

test('the time zone says where a device is, its language only when the zone doesn’t', async () => {
  expect(await findDeviceCountry('Asia/Manila', ['en-US'])).toBe('PH');
  expect(await findDeviceCountry('UTC', ['en', 'de-AT'])).toBe('AT');
  expect(await findDeviceCountry('UTC', ['en'])).toBeNull();
});

const openCountries = async (page: Page) => {
  await page.goto('/#settings/region');
  await page.getByRole('button', {name: /^Country or region/}).click();
  return page.getByRole('dialog', {name: 'Country or region'});
};

test.describe('on a device in Tokyo', () => {
  test.use({timezoneId: 'Asia/Tokyo', viewport: {width: 390, height: 844}});

  test('every country is in the list, with the chosen one and the device’s on top', async ({page}) => {
    const sheet = await openCountries(page);
    const top = sheet.getByRole('list', {name: 'Suggested'}).getByRole('button');
    await expect(top).toHaveText([/Philippines/, /Japan/]);
    await expect(sheet.locator('.picker-option')).toHaveCount(252);
    await expect(sheet.getByRole('list', {name: 'Z', exact: true}).getByRole('button')).toHaveText([/Zambia/, /Zimbabwe/]);
    // The last row is reached and as tall as a finger.
    const last = sheet.getByRole('button', {name: /^ZW/});
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('End');
    await expect(last).toBeFocused();
    await expect(last).toBeInViewport({ratio: .9});
    // The laid-out height: a box measured on the screen can come back as 43.99994.
    expect(await last.evaluate(row => parseFloat(getComputedStyle(row).height))).toBeGreaterThanOrEqual(44);
    await last.click();
    // The next time the earlier choice is on top as well.
    await page.getByRole('button', {name: /^Country or region/}).click();
    await expect(top).toHaveText([/Zimbabwe/, /Japan/, /Philippines/]);
  });
});

test('the keyboard walks from the search into the list and back, and Return takes the best match', async ({page}) => {
  const sheet = await openCountries(page), field = sheet.getByRole('searchbox', {name: 'Search countries'});
  await expect(field).toBeFocused();
  await field.press('Enter');
  await expect(sheet, 'Return without a search chooses nothing').toBeVisible();
  await page.keyboard.press('ArrowDown');
  await expect(sheet.getByRole('button', {name: /^PH/}).first()).toBeFocused();
  await page.keyboard.press('End');
  await expect(sheet.getByRole('button', {name: /^ZW/})).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowUp');
  await expect(field).toBeFocused();
  await field.fill('nowhere at all');
  await expect(sheet.getByText('No matches for “nowhere at all”. Try a shorter word.')).toBeVisible();
  await expect(sheet.getByRole('status')).toHaveText('No matches');
  await field.fill('korea');
  await expect(sheet.getByRole('status')).toHaveText('2 results');
  await field.fill('indonesia');
  await expect(sheet.getByRole('status')).toHaveText('1 result');
  await field.press('Enter');
  await expect(sheet).toBeHidden();
  await expect(page.getByRole('button', {name: /^Country or region/})).toBeFocused();
  await expect(page.getByRole('button', {name: /^Country or region/})).toContainText('Indonesia');
});

test('a country changes money and dates only after "Use these"', async ({page}) => {
  const sheet = await openCountries(page), sample = page.getByRole('region', {name: 'Format preview'});
  await sheet.getByRole('searchbox').fill('Japan');
  await page.keyboard.press('Enter');
  const card = page.getByRole('region', {name: 'Suggested for this country'});
  await expect(card).toContainText('JPY · Yen');
  await expect(card).toContainText('2026-12-31');
  await expect(card.getByRole('switch'), 'Vayad has no Japanese yet').toHaveCount(0);
  await expect(sample).toContainText('₱1,234,567.89');
  await expect(page.getByText('Japan: Vayad makes your invoices, but does not register them with a tax authority.', {exact: false})).toBeVisible();
  await card.getByRole('button', {name: 'Use these'}).click();
  await expect(card).toBeHidden();
  await expect(sample).toContainText('¥123,456,789');
  await expect(sample).toContainText('2026-12-31');
  await expect(page.getByText('Saved. New invoices start in JPY.')).toBeVisible();
  await expect(page.getByRole('button', {name: /^Country or region/})).toBeFocused();
  // Choosing it again has nothing left to suggest.
  await page.getByRole('button', {name: /^Country or region/}).click();
  await page.getByRole('dialog', {name: 'Country or region'}).getByRole('button', {name: /^JP/}).first().click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(sample).toContainText('¥123,456,789');
});

for (const theme of ['light', 'dark'] as const) test(`the list and the suggestion have no WCAG 2.2 AA violations, ${theme}`, async ({page}) => {
  await page.emulateMedia({colorScheme: theme, reducedMotion: 'reduce'});
  await page.setViewportSize({width: 320, height: 640});
  const sheet = await openCountries(page);
  const violations = async () => (await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze())
    .violations.map(({id, nodes}) => id + ': ' + nodes.slice(0, 3).map(node => node.target.join(' ')).join(', '));
  await expect(sheet.locator('.picker-option')).not.toHaveCount(0);
  expect(await violations()).toEqual([]);
  await sheet.getByRole('searchbox').fill('Japan');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', {name: 'Use these'})).toBeVisible();
  expect(await violations()).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});
