import {expect, test, type Page} from '@playwright/test';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

const waiting = 'You haven’t saved this yet.';
const unsaved = (page: Page) => page.evaluate(() => Object.entries(localStorage).filter(([key]) => key.startsWith('vayad.unsaved.')).map(([, value]) => value).join());

async function opened(page: Page, premium: boolean, section: string) {
  const {login} = await prepare(page, premium);
  let profile: Record<string, unknown> = {use: 'business', name: 'Haven Coffee', policies: 'Pay within 15 days.'};
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: [{profile}]});
    profile = route.request().postDataJSON().profile;
    return route.fulfill({status: 201, json: []});
  });
  await login();
  if (!premium) await page.getByText('Skip for now').click();
  await expect(page.getByRole('banner')).toBeVisible();
  await page.goto('/#settings');
  await page.goto('/#settings/' + section);
}

test('terms that were typed and not saved are still there after Back and after a reload', async ({page}) => {
  await opened(page, true, 'terms-policies');
  const terms = page.getByLabel('Terms and policies on your invoices');
  await terms.fill('Pay within 7 days.');
  await expect(page.getByText(waiting)).toHaveCount(0);
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await page.goto('/#settings/terms-policies');
  await expect(terms).toHaveValue('Pay within 7 days.');
  await expect(page.getByText(waiting)).toBeVisible();
  await page.reload();
  await expect(terms).toHaveValue('Pay within 7 days.');
  await page.getByRole('button', {name: 'Save terms'}).click();
  await expect(page.getByText('Terms saved.')).toBeVisible();
  expect(await unsaved(page)).toBe('');
  // Typing the saved words again leaves nothing to save.
  await terms.fill('Pay within 7 days');
  expect(await unsaved(page)).toContain('Pay within 7 days');
  await terms.fill('Pay within 7 days.');
  expect(await unsaved(page)).toBe('');
});

test('a sender name that wasn’t saved waits on the page, and goes with the account at logout', async ({page}) => {
  await opened(page, false, 'invoice-defaults');
  const sender = page.getByLabel('Sender name').first();
  await sender.fill('Haven Coffee');
  await page.goto('/#home');
  await page.goto('/#settings/invoice-defaults');
  await expect(sender).toHaveValue('Haven Coffee');
  await page.goto('/#home');
  await page.getByRole('banner').getByRole('button', {name: /Your account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Log out'}).click();
  // Nothing else has these words, so logging out names them first.
  const question = page.getByRole('dialog', {name: 'Log out and clear device data?'});
  await expect(question.getByRole('listitem')).toHaveText(['What you wrote and didn’t save yet']);
  expect(await unsaved(page)).toContain('Haven Coffee');
  await question.getByRole('button', {name: 'Log out and clear'}).click();
  await expect.poll(() => unsaved(page)).toBe('');
});
