import {expect, test, type Locator, type Page} from '@playwright/test';
import {plan} from './planFixture';
import {ownMap} from './startFixture';

/* Two settings of a device: more contrast, and colours of its own (Windows contrast themes), which removes every
   background and shadow. What is chosen, what is a button and where to type still shows by a line. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});

const line = (at: Locator, kind: 'outline' | 'border-top') => at.evaluate((el, name) => {
  const look = getComputedStyle(el);
  return look.getPropertyValue(name + '-style') === 'solid' ? parseFloat(look.getPropertyValue(name + '-width')) : 0;
}, kind);
const main = (page: Page) => page.getByRole('main');

for (const [name, media] of [['more contrast', {contrast: 'more'}], ['colours of the device', {forcedColors: 'active'}]] as const) test(`${name}: the current page, a choice, a button and a box have a line`, async ({page}) => {
  await page.emulateMedia(media);
  await ownMap(page, {plans: [plan(1)]});
  expect(await line(page.locator('.dock-pill'), 'outline'), 'the current page in the bar').toBeGreaterThanOrEqual(2);

  await page.goto('/#home');
  expect(await line(main(page).getByRole('button', {name: 'Open WhatsApp'}), 'border-top'), 'a button').toBeGreaterThan(0);

  await page.goto('/#invoices');
  const chosen = main(page).getByRole('radio', {name: 'All', exact: true});
  await expect(chosen).toBeChecked();
  expect(await line(chosen, 'outline'), 'the chosen filter').toBeGreaterThanOrEqual(2);
  expect(await line(main(page).getByRole('radio', {name: 'Due', exact: true}), 'outline'), 'another filter').toBe(0);
  expect(await line(main(page).locator('.search-field'), 'border-top'), 'the search box').toBeGreaterThan(0);

  await page.goto('/#settings/invoice-defaults');
  const chips = main(page).locator('.chip');
  await chips.last().click();
  expect(await line(main(page).locator('.chip[aria-pressed=true]').first(), 'outline'), 'a chosen chip').toBeGreaterThanOrEqual(2);
  expect(await line(main(page).locator('.chip[aria-pressed=false]').first(), 'outline'), 'another chip').toBe(0);

  await page.goto('/#clients');
  await page.getByRole('button', {name: 'Add client', exact: true}).first().click();
  const sheet = page.getByRole('dialog');
  expect(await line(sheet.getByLabel('Client name'), 'border-top'), 'a box').toBeGreaterThan(0);
  if (name === 'colours of the device') expect(await line(sheet, 'border-top'), 'a sheet').toBeGreaterThan(0);
});

test('with colours of the device the chosen plan can be read', async ({page}) => {
  await page.emulateMedia({forcedColors: 'active'});
  await ownMap(page);
  await page.goto('/#premium');
  const chosen = page.locator('.premium-plan:has(:checked)');
  // The browser puts a plate of the page's colour behind words, unless a part brings colours of its own that fit together.
  const {adjust, back, inks} = await chosen.evaluate(el => ({adjust: getComputedStyle(el).forcedColorAdjust, back: getComputedStyle(el).backgroundColor,
    inks: [...el.querySelectorAll('span')].filter(part => part.textContent?.trim()).map(part => getComputedStyle(part).color)}));
  const system = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.cssText = 'forced-color-adjust: none; color: HighlightText; background: Highlight';
    const {color, backgroundColor} = getComputedStyle(probe);
    probe.remove();
    return {ink: color, back: backgroundColor};
  });
  expect(adjust).toBe('none');
  expect(back).toBe(system.back);
  expect(new Set(inks)).toEqual(new Set([system.ink]));
});

test('without those settings nothing changes', async ({page}) => {
  await ownMap(page);
  expect(await line(page.locator('.dock-pill'), 'outline')).toBe(0);
  await page.goto('/#invoices');
  expect(await line(main(page).getByRole('radio', {name: 'All', exact: true}), 'outline')).toBe(0);
  expect(await line(main(page).locator('.search-field'), 'border-top')).toBe(0);
});
