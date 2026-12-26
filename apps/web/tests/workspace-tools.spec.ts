import {test, expect} from '@playwright/test';
import {backToEditor, editLine, fromReviewMenu, reviewPage} from './helpers';

test('search opens the editor, and the estimate can be reviewed and shared', async ({page}) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', {name: 'Search'}).click();
  await page.getByRole('searchbox', {name: 'Search Vayad'}).fill('editor');
  await page.getByRole('button', {name: /^New invoice Start writing/}).click();
  await editLine(page, 1, {description: 'Design review', quantity: '3', unit_price: '9.25'});
  await expect(page.getByRole('button', {name: /^Edit line 1: Design review/})).toContainText('₱27.75');
  await page.getByRole('button', {name: 'Review', exact: true}).click();
  const review = reviewPage(page);
  await expect(review.getByRole('article')).toContainText('₱27.75');
  await expect(page).toHaveURL(/#invoices\/new\?step=review$/);
  // Nothing leaves before an explicit choice; record the address each app would receive.
  await page.evaluate(() => { window.open = url => { document.body.dataset.opened = String(url); return {opener: window} as unknown as Window; }; });
  await review.getByRole('button', {name: 'Send'}).click();
  const send = page.getByRole('dialog', {name: 'Send', exact: true});
  await expect(page.locator('body')).not.toHaveAttribute('data-opened');
  await send.getByRole('button', {name: /^WhatsApp/}).click();
  // The message can be read before the app opens.
  await expect(page.locator('body')).not.toHaveAttribute('data-opened');
  await page.getByRole('dialog', {name: 'WhatsApp'}).getByRole('button', {name: 'Open WhatsApp'}).click();
  await expect(page.locator('body')).toHaveAttribute('data-opened', /^https:\/\/wa\.me\//);
  await page.getByRole('dialog', {name: 'Did you send it?'}).getByRole('button', {name: 'Not yet'}).click();
  // Printing names the file after the document, then restores the page title.
  await page.evaluate(() => { (window as unknown as {printed: string[]}).printed = []; window.print = () => { (window as unknown as {printed: string[]}).printed.push(document.title); window.dispatchEvent(new Event('afterprint')); }; });
  const title = await page.title();
  await fromReviewMenu(page, 'Print');
  await expect.poll(() => page.evaluate(() => (window as unknown as {printed: string[]}).printed)).toEqual(['invoice-INV-0001']);
  expect(await page.title()).toBe(title);
  await backToEditor(page);
  await expect(page.getByRole('button', {name: 'Review', exact: true})).toBeFocused();
});

test('search finds fictional invoices and clients and navigates to them', async ({page}) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', {name: 'Search'}).click();
  const box = page.getByRole('searchbox', {name: 'Search Vayad'});
  await box.fill('atlas');
  await expect(page.getByRole('region', {name: 'Clients · fictional'})).toContainText('Atlas Hotel');
  await box.fill('INV-0047');
  await box.press('Enter');
  await expect(page).toHaveURL(/#invoices\/i47$/);
  await expect(page.getByRole('heading', {name: 'INV-0047', level: 1})).toBeVisible();
});

test('client directory explains how a guest can access private contacts', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button', {name: 'Clients', exact: true}).click();
  await page.getByRole('button', {name: 'Sign in to view clients'}).click({timeout: 2500});
  await expect(page.getByRole('dialog').getByLabel('Email address')).toBeVisible();
});

test('device export and storage panel never include another account’s draft', async ({page}) => {
  // A previous account on this browser left a draft behind (fictional data).
  await page.addInitScript(() => {
    localStorage.setItem('vayad.contacts.previous-account', JSON.stringify([{name:'Other contact'}]));
    localStorage.setItem('vayad.contacts.guest', JSON.stringify([{name:'Current contact'}]));
    localStorage.setItem('vayad.draft.previous-account', JSON.stringify({currency: 'PHP', clientName: 'Someone else', lines: []}));
  });
  await page.goto('/#settings/export');
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Export device data'}).click();
  const file = await (await download).path();
  const {readFile} = await import('node:fs/promises');
  const exported = JSON.parse(await readFile(file, 'utf8')) as {data: Record<string, unknown>};
  expect(Object.keys(exported.data)).not.toContain('vayad.draft.previous-account');
  expect(JSON.stringify(exported)).not.toContain('Someone else');
  expect(exported.data['vayad.contacts.guest']).toContain('Current contact');
  expect(Object.keys(exported.data)).not.toContain('vayad.contacts.previous-account');
  expect(JSON.stringify(exported)).not.toContain('Other contact');

  await page.goto('/#settings/storage');
  await expect(page.getByText('Nothing about clients or payments is stored on this device.')).toHaveCount(0);
  const storage = page.getByRole('region', {name: 'Storage on this device'});
  await expect(storage.getByText('Logging out removes everything here except your preferences.')).toBeVisible();
});

test('the share menu offers More only when the browser can share', async ({page}) => {
  await page.setViewportSize({width: 320, height: 568});
  await page.addInitScript(() => Object.defineProperty(navigator, 'share', {value: undefined, configurable: true}));
  await page.goto('/#invoices/i44');
  const open = page.getByRole('button', {name: 'Share invoice'});
  const dialog = page.getByRole('dialog', {name: 'Share invoice'});
  const more = dialog.getByRole('button', {name: 'More', exact: true});
  await open.click();
  await expect(dialog.getByRole('button', {name: 'Copy summary'})).toBeEnabled();
  await expect(more).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => Object.defineProperty(navigator, 'share', {
    value: async ({text}: ShareData) => { document.body.dataset.shared = text; },
  }));
  await open.click();
  await more.click();
  await expect(page.locator('body')).toHaveAttribute('data-shared', /INV-0044/);
  expect(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test('the old words still find the invoices', async ({page}) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', {name: 'Search'}).click();
  const field = page.getByRole('searchbox', {name: 'Search Vayad'});
  for (const word of ['draft', 'Estimate']) {
    await field.fill(word);
    await expect(page.getByRole('button', {name: /^New invoice Start writing/})).toBeVisible();
    await expect(page.getByRole('button', {name: /^View invoices All your invoices/})).toBeVisible();
    await expect(page.getByRole('dialog', {name: 'Search'})).not.toContainText(/draft|estimate/i);
  }
});

test('Invoice defaults says once what Vayad does not do for taxes', async ({page}) => {
  await page.goto('/#settings/invoice-defaults');
  await expect(page.getByText('Vayad doesn’t register invoices with a tax authority. Check what your country asks an invoice to show.')).toHaveCount(1);
  await expect(page.locator('main')).not.toContainText(/draft|estimate|tax invoices/i);
});
