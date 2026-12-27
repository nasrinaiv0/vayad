import {expect, test, type Locator, type Page} from '@playwright/test';
import {invoices, keepBook} from './invoiceBook';
import {inDays, plan} from './planFixture';
import {LIA, ownMap} from './startFixture';

/* A button that goes away, or is switched off while it works, takes the focus with it. A keyboard and a screen reader
   would start again at the top of the page, so the focus comes back to the button or goes on to what stands next. */
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const press = async (button: Locator) => { await button.focus(); await button.press('Enter'); };
const main = (page: Page) => page.getByRole('main');
/** The name of what has the focus, or where it was lost. */
const focused = (page: Page) => page.evaluate(() => {
  const at = document.activeElement;
  return !at || at === document.body ? 'nothing' : at.id === 'content' ? 'the page' : at.getAttribute('aria-label') ?? (at.textContent?.trim() || at.tagName);
});

test('a button that is switched off while it works has the focus again when that fails', async ({page}) => {
  await ownMap(page);
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/workspace_clients*', route => route.request().method() === 'POST'
    ? route.fulfill({status: 500, json: {message: 'No'}}) : route.fallback());
  await page.goto('/#clients');
  await press(page.getByRole('button', {name: 'Add client', exact: true}));
  const form = page.getByRole('dialog', {name: 'Add client'}), save = form.getByRole('button', {name: 'Save client'});
  await form.getByLabel('Client name').fill('Mara Santos');
  await press(save);
  await expect(form.getByRole('alert')).toContainText('Could not save this client');
  await expect(save).toBeFocused();
  // The next key goes on from there.
  await page.keyboard.press('Shift+Tab');
  await expect(form.locator(':focus')).toHaveCount(1);
});

test('an answered question leaves the focus in its sheet, and an invoice that can’t be opened leaves it on its row', async ({page}) => {
  await ownMap(page);
  await keepBook(page, invoices(3));
  await page.goto(`/#clients/${LIA.id}`);
  await press(page.getByRole('button', {name: 'Client settings'}).first());
  const form = page.getByRole('dialog', {name: 'Client settings'});
  await press(form.getByRole('button', {name: 'Delete client'}));
  await press(form.getByRole('button', {name: 'Keep client'}));
  await expect(form.getByRole('button', {name: 'Keep client'})).toHaveCount(0);
  await expect.poll(() => focused(page)).toBe('Delete client');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', {name: 'Client settings'}).first()).toBeFocused();

  await page.goto('/#invoices');
  await page.route('**/api/v1/personal/drafts/*', async route => { await new Promise(done => setTimeout(done, 200)); await route.fulfill({status: 503, json: {detail: 'Unavailable'}}); });
  const row = main(page).getByRole('button', {name: /^Haven Coffee/});
  await press(row);
  await expect(main(page).getByRole('alert')).toBeVisible();
  await expect(row).toBeFocused();
});

test('a reminder that is sent hands the focus to the next one, and the last one to the page', async ({page}) => {
  await ownMap(page, {plans: [plan(1), plan(2, {client: {...LIA, phone: '+639000000002', channel: 'whatsapp'}, due_date: inDays(-3)})]});
  await page.context().route('https://wa.me/**', route => route.fulfill({contentType: 'text/html', body: ''}));
  await page.goto('/#home');
  const ready = page.getByRole('region', {name: 'Ready to send'}), rows = ready.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  for (const left of [1, 0]) {
    await press(rows.first().getByRole('button', {name: 'Open WhatsApp'}));
    await press(page.getByRole('dialog', {name: 'Did you send it?'}).getByRole('button', {name: 'Yes, sent'}));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(rows).toHaveCount(left);
    await expect.poll(() => main(page).evaluate(el => el.contains(document.activeElement))).toBe(true);
    if (left) await expect(rows.first().locator(':focus')).toHaveCount(1);
  }
});

test('Undo on the map, a new payment method and a closed chat keep the focus near', async ({page}) => {
  await ownMap(page);
  await press(page.getByRole('button', {name: /^Add a step after 7 days/}));
  await press(page.locator('.undo-note').getByRole('button', {name: 'Undo'}));
  await expect(page.locator('.undo-note').getByRole('button', {name: 'Undo'})).toHaveCount(0);
  await expect.poll(() => main(page).evaluate(el => el !== document.activeElement && el.contains(document.activeElement))).toBe(true);

  await page.goto('/#settings/methods');
  await press(main(page).getByRole('button', {name: 'Add as a method'}));
  await expect(main(page).getByRole('button', {name: 'Add as a method'})).toHaveCount(0);
  await expect.poll(() => focused(page)).not.toBe('nothing');

  await page.goto('/#home');
  await page.route('**/api/v1/assistant/**', route => route.fulfill({status: 503, json: {detail: 'No'}}));
  await page.getByRole('textbox', {name: /Ask AI/}).fill('Hello');
  await press(page.getByRole('button', {name: 'Send', exact: true}));
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect.poll(() => page.locator('.bottom').evaluate(el => el.contains(document.activeElement))).toBe(true);
});

test('Reset appearance keeps the focus after it has done its work', async ({page}) => {
  await ownMap(page);
  await page.goto('/#settings/appearance');
  const reset = page.getByRole('button', {name: 'Reset appearance'});
  await page.getByRole('radio', {name: 'Dark'}).click();
  await press(reset);
  await expect(page.locator('html')).not.toHaveAttribute('data-theme', 'dark');
  await expect(reset).toBeDisabled();
  await expect(reset).toBeFocused();
});

test('saved terms leave the focus on the button that saved them', async ({page}) => {
  await ownMap(page);
  await page.goto('/#settings/terms-policies');
  const save = page.getByRole('button', {name: 'Save terms'});
  await page.getByLabel('Terms and policies on your invoices').fill('Payment within 14 days.');
  await press(save);
  await expect(main(page).getByText(/^(Terms saved|Saved on this device only)/)).toBeVisible();
  await expect(save).toBeDisabled();
  await expect(save).toBeFocused();
});
