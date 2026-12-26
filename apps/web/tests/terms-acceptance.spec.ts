import {readFileSync} from 'node:fs';
import {expect, test} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const documents: unknown = JSON.parse(readFileSync('contracts/policies/documents.json', 'utf8'));

test('the agreed version is stored once, after sign-in, and again only when storing it failed', async ({page}) => {
  const sent: unknown[] = [];
  let answer = 503;
  await page.route('**/rest/v1/rpc/accept_terms', route => {
    expect(route.request().headers().authorization).toMatch(/^Bearer /);
    sent.push(route.request().postDataJSON());
    return route.fulfill(answer === 204 ? {status: 204, body: ''} : {status: answer, json: {message: 'later'}});
  });
  const session = await prepare(page);
  await expect(page.getByText('By continuing you agree to the Terms of Service.')).toBeVisible();
  expect(sent).toEqual([]);
  await session.login();
  await page.getByText('Skip for now').click();
  await expect.poll(() => sent.length).toBe(1);
  answer = 204;
  await page.reload();
  await expect.poll(() => sent.length).toBe(2);
  expect(sent[1]).toEqual({p_version: (documents as {'terms-of-service': {version: string}})['terms-of-service'].version, p_platform: 'web'});
  await expect.poll(() => page.evaluate(() => localStorage.getItem('vayad.terms.shown'))).toBeNull();
  await page.reload();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  expect(sent).toHaveLength(2);
});

test('nothing is stored when the device can’t remember that the sentence was shown', async ({page}) => {
  let sent = 0;
  await page.route('**/rest/v1/rpc/accept_terms', route => { sent++; return route.fulfill({status: 204, body: ''}); });
  await page.addInitScript(() => {
    const keep = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === 'vayad.terms.shown') throw new DOMException('full', 'QuotaExceededError');
      keep.call(this, key, value);
    };
  });
  const session = await prepare(page);
  await session.login();
  await page.getByText('Skip for now').click();
  await expect(page.getByRole('navigation').first()).toBeVisible();
  expect(sent).toBe(0);
});
