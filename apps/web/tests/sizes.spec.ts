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

/** With text twice as large a page may grow longer. No word may break in two, and no button may run out of its box or over another one. */
const squeezed = (page: Page) => page.evaluate(() => {
  const main = document.querySelector('main')!, found = new Set<string>(), said = (text: string | null) => `“${(text ?? '').trim().slice(0, 40)}”`;
  const shown = (el: Element) => el.checkVisibility({opacityProperty: true, visibilityProperty: true});
  if (main.scrollWidth > main.clientWidth + 1) found.add(`${main.scrollWidth} wide in ${main.clientWidth}`);
  for (const el of main.querySelectorAll('h1, h2, h3, button, a, strong, label')) {
    if (!shown(el) || el.closest('.pi, .paper, .collection-map, [aria-hidden=true], .visually-hidden')) continue;
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), box = el.getBoundingClientRect();
    const cut = (node: Node) => { for (let up = node.parentElement; up && up !== el.parentElement; up = up.parentElement) if (up.matches('.visually-hidden') || getComputedStyle(up).overflow === 'hidden') return true; return false; };
    // An address has no spaces, so it may break. A line that ends in "…" is meant to be cut.
    for (let node = walk.nextNode(); node; node = walk.nextNode()) if (!cut(node) && !node.textContent?.includes('@')) for (const word of (node.textContent ?? '').matchAll(/\p{L}{2,14}/gu)) {
      const range = document.createRange();
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      if (new Set([...range.getClientRects()].map(line => Math.round(line.top))).size > 1) found.add(`broken word ${said(word[0])} in ${said(el.textContent)}`);
      const right = range.getBoundingClientRect().right;
      if (el.matches('button, a') && right > box.right + 1) found.add(`${said(el.textContent)} runs out of its button`);
    }
  }
  return [...found];
});

test('text twice as large never breaks a word or a button', async ({page}) => {
  test.slow();
  await ownMap(page, {plans: [plan(4), plan(8, {client: LIA, due_date: inDays(3)})]});
  await keepBook(page, invoices(6));
  const all: string[] = [];
  for (const width of [390, 768]) {
    await page.setViewportSize({width, height: 844});
    for (const hash of PAGES) {
      await page.goto('/#' + hash);
      await expect(page.locator('main h1').first(), hash).toBeVisible();
      await page.evaluate(() => { document.documentElement.style.setProperty('font-size', '200%', 'important'); });
      await expect(page.locator('.skel, .skeleton'), hash).toHaveCount(0);
      await settled(page);
      all.push(...(await squeezed(page)).map(fault => `${hash} ${width}: ${fault}`));
    }
  }
  expect(all).toEqual([]);
});

/** How many pixels of the box with the focus can be seen, up to one full line. Sheets keep their title and buttons in sight, and those may cover it. */
const lineInSight = (page: Page) => page.evaluate(async () => {
  const box = document.activeElement as HTMLElement;
  box.scrollIntoView({block: 'nearest'});
  await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
  const {left, right, top, bottom} = box.getBoundingClientRect(), free = window.visualViewport!.height;
  let seen = 0;
  for (let y = Math.ceil(Math.max(top, 0)); y < Math.min(bottom, free); y++) {
    const at = document.elementFromPoint((left + right) / 2, y);
    if (at && (at === box || !!at.closest('label')?.contains(box))) seen++;
  }
  return {name: box.closest('label')?.querySelector('.field-label')?.textContent ?? box.getAttribute('aria-label') ?? box.tagName, seen, line: Math.min(44, Math.floor(bottom - top))};
});

// A phone on its side with the keyboard open leaves less than 200 px for the whole sheet. A browser lays the keyboard over the page, the Android app makes the page smaller.
for (const [width, height, keyboard] of [[844, 390, 210], [667, 375, 200], [844, 180, 0]] as const) test(`what is typed in a sheet stays in sight above the keyboard on ${width}×${height}`, async ({page}) => {
  test.slow();
  await page.addInitScript(() => {
    const target = new EventTarget();
    let covered = 0;
    const view = {get height() { return innerHeight - covered; }, get width() { return innerWidth; }, offsetTop: 0, offsetLeft: 0, pageTop: 0, pageLeft: 0, scale: 1,
      addEventListener: target.addEventListener.bind(target), removeEventListener: target.removeEventListener.bind(target)};
    Object.defineProperty(window, 'visualViewport', {configurable: true, value: view});
    Object.assign(window, {setKeyboard: (px: number) => { covered = px; target.dispatchEvent(new Event('resize')); }});
  });
  await longWorld(page);
  await page.setViewportSize({width, height});
  const sheet = page.getByRole('dialog'), hidden: string[] = [];
  const keys = (px: number) => page.evaluate(open => (window as unknown as {setKeyboard: (px: number) => void}).setKeyboard(open), px);
  const press = async (name: RegExp | string) => { await page.locator('main, dialog[open]').last().getByRole('button', {name}).first().click(); };
  const look = async (hash: string, name: string, open: () => Promise<void>) => {
    await page.goto('/#' + hash);
    await open();
    await expect(sheet, name).toBeVisible();
    await settled(page);
    const boxes = sheet.locator('input:not([type=checkbox], [type=radio], [type=file], [type=date]):visible, textarea:visible'), count = await boxes.count();
    expect(count, name).toBeGreaterThan(0);
    await keys(keyboard);
    await expect(page.locator('html[data-keyboard=open]')).toHaveCount(keyboard ? 1 : 0);
    for (let n = 0; n < count; n++) {
      await boxes.nth(n).focus();
      const {name: label, seen, line} = await lineInSight(page);
      if (seen < line - 1) hidden.push(`${name}, ${label}: ${seen} of ${line}px`);
    }
    await keys(0);
    await expect(page.locator('html[data-keyboard=open]')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet, name).toHaveCount(0);
  };
  await look('invoices/new', 'Line item', () => press(/^Edit line 1/));
  await look('invoices/new', 'Invoice number', () => press(/^Invoice number/));
  await look('invoices/new', 'Notes and terms', () => press(/^Notes and terms/));
  await look('invoices/new', 'Paste from a spreadsheet', async () => { await press(/^Import line items/); await press(/^Paste cells/); });
  await look('invoices', 'Record a payment', async () => { await press(/^More for invoice/); await page.getByRole('menuitem', {name: /Record payment/}).click(); });
  await look('clients', 'Add client', () => press('Add client'));
  await look('settings/methods', 'Add a payment method', () => press('Add a payment method'));
  await look('automation', 'Reminder step', () => press(/^3 days before/));
  expect(hidden).toEqual([]);
});

test('the guest sheet and its Standard review fit long details at every size', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name:'Continue as guest'}).click();
  await expect(page.getByRole('dialog', {name:'Guest access'})).toBeVisible();
  expect(await check(page, 'Guest access')).toEqual([]);
  await page.getByRole('button', {name:'Not now'}).click();
  const sheet = page.getByRole('dialog', {name:'Guest invoice'});
  await expect(sheet).toBeVisible();
  const all = await check(page, 'Guest invoice');
  await sheet.getByLabel('Your name or business').fill(LONG);
  await sheet.getByLabel('Client name').fill(LONG);
  await sheet.getByLabel('Invoice number').fill('V'.repeat(80));
  await sheet.getByLabel('Description').fill('A'.repeat(200));
  await sheet.getByLabel('Unit price').fill(AMOUNT);
  await sheet.getByRole('button', {name:'Review invoice'}).click();
  await expect(sheet.getByRole('button', {name:'Download PDF'})).toBeVisible();
  all.push(...await check(page, 'Guest review'));
  expect(all).toEqual([]);
});
