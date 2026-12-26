import {expect, test} from '@playwright/test';
import documents from '../../../contracts/policies/documents.json' with {type: 'json'};
import {POLICIES} from '../src/features/settings/policyNames';

test('the short names of the policies match the documents', () => {
  for (const {id, title} of POLICIES) expect(documents[id].title).toBe(title);
});

test('the legal texts load only when one is opened', async ({page}) => {
  const texts: string[] = [];
  page.on('request', request => { if (request.url().includes('policies/documents.json')) texts.push(request.url()); });
  await page.goto('http://127.0.0.1:4174/');
  await expect(page.getByRole('button', {name: 'Privacy Policy', exact: true})).toBeVisible();
  await page.waitForLoadState('networkidle');
  expect(texts).toEqual([]);
  await page.getByRole('button', {name: 'Privacy Policy', exact: true}).click();
  await expect(page.getByRole('article', {name: 'Privacy Policy'})).toBeVisible();
  expect(texts).toHaveLength(1);
});

for (const [online, title] of [[true, 'This didn’t load'], [false, 'You’re offline']] as const) {
  test(`a policy that can’t load offers the public page when the device is ${online ? 'online' : 'offline'}`, async ({page}) => {
    // The browser reports the network of the machine that runs the test, and the checks run without one.
    await page.addInitScript(value => Object.defineProperty(navigator, 'onLine', {get: () => value}), online);
    await page.route('**/policies/documents.json*', route => route.abort());
    await page.goto('http://127.0.0.1:4174/');
    await page.getByRole('button', {name: 'Terms of Service', exact: true}).click();
    const failed = page.getByRole('dialog', {name: title});
    await expect(failed.getByRole('link', {name: 'Read it on the website'})).toHaveAttribute('href', '/terms');
    await failed.getByRole('button', {name: 'Close', exact: true}).last().click();
    await expect(failed).toBeHidden();
  });
}

test('an amount in pesos doesn’t fetch every accented letter', async ({page}) => {
  const fonts: string[] = [];
  page.on('request', request => { if (request.resourceType() === 'font') fonts.push(request.url()); });
  await page.goto('/#invoices');
  await expect(page.getByText('₱').first()).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(fonts.filter(url => url.includes('nunito-currency'))).toHaveLength(1);
  expect(fonts.filter(url => url.includes('nunito-latin-ext'))).toEqual([]);
});
