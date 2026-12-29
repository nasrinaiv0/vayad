import {expect, test, type Page} from '@playwright/test';
import {setClient} from './helpers';
import {identity, prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const stored = (page: Page, key: string) => page.evaluate(name => localStorage.getItem(name), 'vayad.' + key + '.' + identity(1));
const panel = (page: Page) => page.getByRole('dialog', {name: 'Your account'});
const question = (page: Page) => page.getByRole('dialog', {name: 'Log out and clear device data?'});

async function signIn(page: Page, paid: boolean, keep: boolean) {
  const {login} = await prepare(page, paid);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  if (keep) {
    await setClient(page, 'River Lane Studio');
    await expect.poll(() => stored(page, 'draft')).toContain('River Lane Studio');
    await page.evaluate(key => localStorage.setItem(key, JSON.stringify([{id: 'a', name: 'Kape Norte', email: ''}, {id: 'b', name: 'Maria Santos', email: ''}])), 'vayad.contacts.' + identity(1));
    await page.evaluate(key => localStorage.setItem(key, 'INV-0005'), 'vayad.last-number.' + identity(1));
    await page.reload();
  }
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /account/i}).click();
  await expect(panel(page)).toBeVisible();
  return login;
}

test('log out names what only this device holds, and changes nothing until the person agrees', async ({page}) => {
  await signIn(page, false, true);
  await panel(page).getByRole('button', {name: 'Log out'}).click();
  await expect(question(page).getByRole('listitem')).toHaveText(['Your open invoice', '2 clients', 'Your invoice numbering, now at INV-0005']);
  await expect(question(page).getByRole('button', {name: 'Cancel'})).toBeFocused();
  await question(page).getByRole('button', {name: 'Cancel'}).click();
  await expect(panel(page)).toBeVisible();
  expect(await stored(page, 'contacts')).toContain('Kape Norte');

  await panel(page).getByRole('button', {name: 'Log out'}).click();
  expect(await page.evaluate(() => window.vayadBack!())).toBe(true);
  await expect(panel(page)).toBeVisible();
  await panel(page).getByRole('button', {name: 'Log out'}).click();
  await question(page).getByRole('button', {name: 'Open the invoice first'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  await expect(page.locator('.bill-to')).toContainText('River Lane Studio');

  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /account/i}).click();
  await panel(page).getByRole('button', {name: 'Log out'}).click();
  await question(page).getByRole('button', {name: 'Log out and clear'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expect.poll(() => stored(page, 'draft')).toBeNull();
  expect(await stored(page, 'contacts')).toBeNull();
  // Nothing in this tab names the account anymore.
  expect(await page.evaluate(id => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter(key => key.includes(id)), identity(1))).toEqual([]);
});

const switchQuestion=(page:Page)=>page.getByRole('dialog',{name:'Switch account?'});
test('switching to another account asks before clearing, and Premium keeps what the account holds', async ({page}) => {
  const login=await signIn(page, true, true);
  await panel(page).getByRole('button', {name: 'Add another account'}).click();
  await login(2);
  await expect(switchQuestion(page).getByRole('listitem')).toHaveText(['Your open invoice']);
  await expect(switchQuestion(page)).toContainText('Everything saved to your account stays.');
});

test('log out with nothing to lose asks nothing', async ({page}) => {
  await signIn(page, false, false);
  await panel(page).getByRole('button', {name: 'Log out'}).click();
  await expect(page.getByLabel('Email address')).toBeVisible();
});

test('Free switching keeps unsaved work until confirmation and opens a clean workspace', async ({page}) => {
  const login=await signIn(page, false, true);
  await panel(page).getByRole('button', {name:'Add another account'}).click();
  await login(2);
  await expect(switchQuestion(page)).toContainText('Your open invoice');
  await switchQuestion(page).getByRole('button', {name:'Cancel'}).click();
  await expect(panel(page)).toBeVisible();
  expect(await stored(page,'draft')).toContain('River Lane Studio');
  await panel(page).getByRole('button', {name:'Add another account'}).click();
  await login(2);
  await switchQuestion(page).getByRole('button', {name:'Switch and clear'}).click();
  await expect(page.getByText('Skip for now')).toBeVisible();
  expect(await stored(page,'draft')).toBeNull();
  expect(await page.evaluate(()=>JSON.parse(localStorage.getItem('vayad.accountSlots.v1')!).ids)).toHaveLength(1);
});
