import {expect, test, type Page} from '@playwright/test';
import {settled} from './helpers';
import {invoices, keepBook} from './invoiceBook';
import {DIRK, inDays, plan} from './planFixture';
import {invoice, LIA, ownMap} from './startFixture';

test.use({baseURL: 'http://127.0.0.1:4174'});

const LONG = 'Dirk Alexander van der Westhuizen-Oppenheimer and Partners International Holdings', AMOUNT = '128500000.00';
const number = (n: number) => `INV-2026-0000000${n}/PROJECT-A`;
const SIZES = [[320, 568], [390, 844], [844, 390], [768, 1024], [1440, 900]] as const;
const PAGES = ['home', 'invoices', 'invoices/new', 'templates', 'automation', 'clients', `clients/${DIRK.id}`, 'notifications', 'help', 'premium', 'settings', 'settings/profile', 'settings/business',
  'settings/methods', 'settings/terms-policies', 'settings/invoice-defaults', 'settings/ai', 'settings/appearance', 'settings/language-region', 'settings/notifications'];

/** Somebody with the longest names, numbers and amounts that still make sense. */
async function longWorld(page: Page) {
  const dirk = {...DIRK, name: LONG, email: 'accounts.receivable.department@westhuizen-oppenheimer-holdings.example'}, money = {total: AMOUNT, balance: AMOUNT};
  await ownMap(page, {clients: [dirk, LIA], invoices: [invoice(1, dirk, 14, {...money, number: number(1)}), invoice(2, dirk, -5, {...money, number: number(2)})],
    plans: [plan(4, {number: number(4), client: dirk, balance: AMOUNT}), plan(8, {number: number(8), client: LIA, due_date: inDays(3)})]});
  await keepBook(page, invoices(9, n => ({client: LONG, number: number(n), total: AMOUNT, ...(n === 2 ? {due: inDays(-9)} : n === 3 ? {paid: AMOUNT} : n === 4 ? {paid: '100.00'} : {})})));
}

/** What a person would see as broken. The paper, its small pictures and the drawn map have sizes of their own. */
const faults = (page: Page) => page.evaluate(() => {
  const root = [...document.querySelectorAll('dialog[open]')].at(-1) ?? document.querySelector('main')!, found = new Set<string>();
  const words = (el: Element) => `${el.getAttribute('class') ?? el.tagName.toLowerCase()} “${(el.textContent ?? '').trim().slice(0, 40)}”`;
  const shown = (el: Element) => el.checkVisibility({opacityProperty: true, visibilityProperty: true});
  if (root.scrollWidth > root.clientWidth + 1 || document.documentElement.scrollWidth > innerWidth) {
    const end = root.getBoundingClientRect().left + root.clientWidth;
    found.add(`${root.scrollWidth} wide in ${root.clientWidth}: ` + [...root.querySelectorAll('*')].filter(el => shown(el) && el.getBoundingClientRect().right > end + 1).slice(0, 4).map(words).join(', '));
  }
  for (const el of root.querySelectorAll<HTMLElement>('*')) {
    const size = parseFloat(getComputedStyle(el).fontSize);
    if (size >= 12 || ![...el.childNodes].some(node => node.nodeType === Node.TEXT_NODE && node.textContent?.trim())) continue;
    if (el.closest('.pi, .paper, [aria-hidden=true], .visually-hidden') || !shown(el)) continue;
    found.add(`${size}px text: ${words(el)}`);
  }
  const pen = document.createElement('canvas').getContext('2d')!;
  for (const box of root.querySelectorAll<HTMLInputElement>('input[placeholder]:not([placeholder=""])')) {
    // A suggested invoice number is as long as the person's own numbers. It ends in "…".
    if (!shown(box) || box.placeholder.startsWith('INV-')) continue;
    const look = getComputedStyle(box), type = getComputedStyle(box, '::placeholder');
    pen.font = `${type.fontWeight} ${type.fontSize} ${type.fontFamily}`;
    const room = box.clientWidth - parseFloat(look.paddingLeft) - parseFloat(look.paddingRight), needs = Math.ceil(pen.measureText(box.placeholder).width);
    if (needs > room) found.add(`“${box.placeholder}” needs ${needs}px and has ${room}px`);
  }
  for (const box of root.querySelectorAll<HTMLElement>('.field > input, .field > select, .picker-field')) {
    if (shown(box) && box.offsetHeight < 44) found.add(`${box.offsetHeight}px high: ${words(box)}`);
  }
  return [...found];
});

async function check(page: Page, where: string) {
  const all: string[] = [];
  for (const [width, height] of SIZES) {
    await page.setViewportSize({width, height});
    await settled(page);
    all.push(...(await faults(page)).map(fault => `${where} ${width}×${height}: ${fault}`));
  }
  return all;
}

for (const part of [0, 1]) test(`long names, big amounts and every box fit on every page (${part + 1} of 2)`, async ({page}) => {
  test.slow();
  await longWorld(page);
  const all: string[] = [];
  for (const hash of PAGES.filter((_, index) => index % 2 === part)) {
    await page.goto('/#' + hash);
    await expect(page.locator('main h1').first(), hash).toBeVisible();
    await expect(page.locator('.skel, .skeleton'), hash).toHaveCount(0);
    all.push(...await check(page, hash));
  }
  expect(all).toEqual([]);
});

test('sheets with a box fit on every size', async ({page}) => {
  test.slow();
  await longWorld(page);
  const all: string[] = [], sheet = page.getByRole('dialog');
  const look = async (hash: string, name: string, open: () => Promise<void>) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/#' + hash);
    await open();
    await expect(sheet, name).toBeVisible();
    all.push(...await check(page, name));
    await page.keyboard.press('Escape');
    await expect(sheet, name).toHaveCount(0);
  };
  await look('home', 'Search', () => page.getByRole('button', {name: 'Search', exact: true}).click());
  await look('invoices/new', 'Bill to', () => page.getByRole('button', {name: /^Bill to/}).click());
  await look('invoices/new', 'Invoice number', () => page.getByRole('button', {name: /^Invoice number/}).click());
  await look('invoices/new', 'Dates and currency', () => page.getByRole('button', {name: /^Dates and currency/}).click());
  await look('clients', 'Add client', () => page.getByRole('button', {name: 'Add client', exact: true}).first().click());
  expect(all).toEqual([]);
});
