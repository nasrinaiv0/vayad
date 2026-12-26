import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {directions, stylesheets} from '../../../tools/languages/directions.ts';

const inArabic = (page: Page) => page.addInitScript(() => {
  localStorage.setItem('vayad.test-words', 'on');
  localStorage.setItem('vayad.language', 'ar');
});

test('the page turns around, money keeps its digits in order, and Arabic has room', async ({page}) => {
  await inArabic(page);
  await page.goto('/#settings/language');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  const field = page.locator('#sec-language .picker-field').first(), box = await field.boundingBox(), arrow = await field.locator('svg').boundingBox();
  expect(arrow!.x - box!.x, 'the arrow is on the left').toBeLessThan(20);
  await expect(page.locator('.facts').first()).toContainText('1,234,567.89');
  // Room for the marks above and below, and nothing between joined letters.
  const heading = page.locator('#sec-region h2, #sec-region h3').first();
  expect(await heading.evaluate(element => { const {letterSpacing, lineHeight, fontSize} = getComputedStyle(element); return [letterSpacing, parseFloat(lineHeight) / parseFloat(fontSize)]; }))
    .toEqual(['normal', expect.closeTo(1.65, 1)]);
  const {violations} = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(({id}) => id)).toEqual([]);
});

for (const language of ['en', 'ar']) test(`the latest amount of a chart stands above the latest month in ${language}`, async ({page}) => {
  if (language === 'ar') await inArabic(page);
  await page.goto('/#clients/atlas');
  const middle = (selector: string) => page.locator(selector).last().evaluate(element => { const {left, right} = element.getBoundingClientRect(); return (left + right) / 2; });
  await expect(page.locator('.month-axis span')).not.toHaveCount(0);
  await expect.poll(async () => Math.abs(await middle('.month-axis span') - await middle('.trend-dot'))).toBeLessThan(40);
});

test('the checker names what keeps its side, and changes only what has a name for both', () => {
  const says = (css: string) => directions(css).findings.map(({says: found, better}) => [found, better]);
  expect(says('.a { margin-left: 4px }')).toEqual([['margin-left: 4px', 'margin-inline-start: 4px']]);
  expect(says('.a { padding: 1px 2px 3px calc(4px + 1em); }')).toEqual([['padding: 1px 2px 3px calc(4px + 1em)', 'padding-block: 1px 3px; padding-inline: calc(4px + 1em) 2px']]);
  expect(says('.a { text-align: right; border-top-left-radius: 2px }').map(([, better]) => better)).toEqual(['text-align: end', 'border-start-start-radius: 2px']);
  // Needs a person: which way a thing moves, and corners that are each different.
  expect(says('.a { transform: translateX(8px) } .b { border-radius: 1px 0 0 1px }')).toEqual([['transform: translateX(8px)', null], ['border-radius: 1px 0 0 1px', null]]);
  // The same both ways, on a real edge of the phone, already answered, in a comment, or in an animation.
  expect(says(`.a { left: 0; right: 0 } .b { left: 50%; transform: translateX(-50%) } .c { padding: 0 env(safe-area-inset-right) 0 env(safe-area-inset-left) }
    .d { transform: translateX(8px) } .d:dir(rtl) { transform: translateX(-8px) } /* .e { left: 1px } */ @keyframes f { to { transform: translateX(9px) } }`)).toEqual([]);
  expect(directions('.a {\n  margin-left: 4px; /* left: 1px */\n  color: red;\n}\n@media (min-width: 1px) { .b { right: 2px } }').fixed)
    .toBe('.a {\n  margin-inline-start: 4px; /* left: 1px */\n  color: red;\n}\n@media (min-width: 1px) { .b { inset-inline-end: 2px } }');
});

test('the pickers and the language page have no side of their own', () => {
  const own = stylesheets().filter(file => /ui\/picker\.css$|settings\/region\.css$|i18n\/scripts\.css$/.test(file.replaceAll('\\', '/')));
  expect(own).toHaveLength(3);
  for (const file of own) expect(directions(readFileSync(file, 'utf8')).findings, file).toEqual([]);
});
