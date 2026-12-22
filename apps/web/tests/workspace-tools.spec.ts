import {test, expect} from '@playwright/test';
import {editLine} from './helpers';

test('search opens the editor, and the estimate can be reviewed and shared', async ({page}) => {
  await page.goto('/');
  await page.getByRole('banner').getByRole('button', {name: 'Search'}).click();
  await page.getByRole('searchbox', {name: 'Search Vayad'}).fill('editor');
  await page.getByRole('button', {name: /Open invoice editor/}).click();
  await editLine(page, 1, {description: 'Design review', quantity: '3', unit_price: '9.25'});
  await expect(page.getByRole('button', {name: /^Edit line 1: Design review/})).toContainText('₱27.75');
  await page.getByRole('button', {name: 'Review & finalize'}).click();
  const review = page.getByRole('dialog', {name: 'Review draft'});
  await expect(review.getByRole('article')).toContainText('₱27.75');
  await review.getByRole('button', {name: 'Share estimate'}).click();
  const share = page.getByRole('dialog', {name: 'Share invoice'});
  // The summary leaves only through an explicit choice; record the address each app would receive.
  await page.evaluate(() => { HTMLAnchorElement.prototype.click = function () { document.body.dataset.opened = this.href; }; });
  await share.getByRole('button', {name: 'Email', exact: true}).click();
  await expect(page.locator('body')).toHaveAttribute('data-opened', /^mailto:.*3%20%C3%97%20PHP%209\.25.*27\.75/);
  await expect(share.getByRole('button', {name: 'Save as PDF or print'})).toBeEnabled();
  await expect(share).toContainText('draft-estimate.pdf');
  // Messaging destinations are labelled as a text summary; unsupported formats are not offered.
  await expect(share.getByText('Send a text summary')).toBeVisible();
  await expect(share.getByRole('radio')).toHaveCount(0);
  await share.getByRole('button', {name: 'Telegram', exact: true}).click();
  await expect(page.locator('body')).toHaveAttribute('data-opened', /^https:\/\/t\.me\/share\/url\?url=https%3A%2F%2Fvayad\.nasrinai\.com&text=/);
  // Saving as PDF names the file after the document, then restores the page title.
  await page.evaluate(() => { (window as unknown as {printed: string[]}).printed = []; window.print = () => { (window as unknown as {printed: string[]}).printed.push(document.title); window.dispatchEvent(new Event('afterprint')); }; });
  const title = await page.title();
  await share.getByRole('button', {name: 'Save as PDF or print'}).click();
  await expect(share).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as {printed: string[]}).printed)).toEqual(['draft-estimate']);
  expect(await page.title()).toBe(title);
  await page.keyboard.press('Escape');
  await expect(share).toBeHidden();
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
  await expect(storage.getByText('Only records for this workspace are shown.')).toBeVisible();
  await expect(storage.getByText(/removed when you sign out/)).toBeVisible();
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
