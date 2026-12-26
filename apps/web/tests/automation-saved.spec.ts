import {expect, test, type Page} from '@playwright/test';
import {DIRK} from './planFixture';
import {choose, ownMap} from './startFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, reducedMotion: 'reduce'});
const map = (page: Page) => page.getByRole('group', {name: 'Invoice workflow'});
const dates = (page: Page) => page.getByRole('group', {name: 'Reminder dates'}).locator('[data-step]');
const stored = (page: Page) => page.evaluate(() => {
  const key = Object.keys(localStorage).find(name => name.startsWith('vayad.reminder-map.'));
  return key ? {key, value: JSON.parse(localStorage.getItem(key)!) as [string, {v: number; steps: {day: number; app: string; words: string | null}[]; clients: string | string[]}]} : null;
});
const rewrite = (page: Page, map: unknown) => page.evaluate(map => {
  const key = Object.keys(localStorage).find(name => name.startsWith('vayad.reminder-map.'))!;
  const [version] = JSON.parse(localStorage.getItem(key)!) as [string];
  localStorage.setItem(key, JSON.stringify([version, map]));
}, map);

test('the map is still there after Vayad was closed, with its days, app, words and clients', async ({page}) => {
  await ownMap(page);
  await expect(page.locator('.plan-truth')).toHaveText('Your plan is saved on this device.');
  // Looking at the page writes nothing.
  expect(await stored(page)).toBeNull();
  await choose(page, 'Dirk');
  await map(page).getByRole('button', {name: /^Due today/}).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', {name: 'App'}).selectOption('whatsapp');
  await dialog.getByRole('textbox', {name: 'Message'}).fill('Hello, this one is due today.');
  await dialog.getByRole('button', {name: 'Save changes'}).click();
  await expect(dialog).toBeHidden();
  const before = await stored(page);
  expect(before?.value[1].clients).toEqual([DIRK.id]);
  expect(before?.value[1].steps.find(({day}) => day === 0)).toEqual({day: 0, app: 'whatsapp', words: 'Hello, this one is due today.'});
  await page.reload();
  await expect(map(page).getByRole('button', {name: /^Dirk/})).toBeVisible();
  await expect(map(page).getByRole('button', {name: /^Due today/})).toContainText('WhatsApp');
  await map(page).getByRole('button', {name: /^Due today/}).click();
  await expect(dialog.getByRole('textbox', {name: 'Message'})).toHaveValue('Hello, this one is due today.');
});

test('a client who was deleted since is no longer on the map', async ({page}) => {
  const own = await ownMap(page);
  await choose(page, 'Dirk', 'Lia Cruz');
  await expect(map(page).getByRole('button', {name: /^Lia Cruz/})).toBeVisible();
  own.clients = own.clients.filter(({name}) => name !== 'Lia Cruz');
  await page.reload();
  await expect(map(page).getByRole('button', {name: /^Dirk/})).toBeVisible();
  await expect(map(page)).not.toContainText('Unavailable');
  await expect(map(page).locator('.map-clients button')).toHaveCount(2);
});

test('a map that Vayad could not have made is not used', async ({page}) => {
  test.slow(); // Vayad starts again for every map.
  await ownMap(page);
  await choose(page, 'Dirk');
  const step = {day: 0, app: 'email', words: null};
  for (const bad of [null, {v: 2, steps: [step], clients: 'all'}, {v: 1, steps: [], clients: 'all'}, {v: 1, steps: [{...step, app: 'fax'}], clients: 'all'},
    {v: 1, steps: [step, step], clients: 'all'}, {v: 1, steps: [{...step, day: 9000}], clients: 'all'}, {v: 1, steps: [{...step, words: 'x'.repeat(2000)}], clients: 'all'},
    {v: 1, steps: [step], clients: ['someone']}]) {
    await rewrite(page, bad);
    await page.reload();
    await expect(dates(page), JSON.stringify(bad)?.slice(0, 80)).toHaveCount(3);
    await expect(map(page).getByRole('button', {name: 'Choose clients'})).toBeVisible();
  }
});

test('the map is in a copy of the device data, and leaves with the account', async ({page}) => {
  await ownMap(page);
  await choose(page, 'Dirk');
  const {key} = (await stored(page))!;
  await page.goto('/#settings/account');
  await page.getByRole('button', {name: /Log out/}).first().click();
  const dialog = page.getByRole('dialog');
  if (await dialog.isVisible()) await dialog.getByRole('button', {name: /Log out/}).click();
  await expect.poll(() => page.evaluate(name => localStorage.getItem(name), key)).toBeNull();
});
