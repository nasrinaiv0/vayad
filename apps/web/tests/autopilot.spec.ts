import {test, expect} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test('composer quick-create menu and tab motion are keyboard reachable', async ({page}) => {
  await page.goto('/');
  const create = page.getByRole('button', {name: 'Create', exact: true});
  await create.click();
  const menu = page.getByRole('menu', {name: 'Create'});
  await expect(menu.getByRole('menuitem', {name: /Scan document/})).toHaveCount(0);
  await expect(menu.getByRole('menuitem', {disabled: false})).toHaveCount(3);
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();
  await expect(create).toBeFocused();
  await create.click();
  await menu.getByRole('menuitem', {name: 'New invoice'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  const nav = page.getByRole('navigation', {name: 'Primary'});
  await nav.getByRole('button', {name: 'Templates'}).click();
  const icon = nav.locator('button[aria-current="page"] .dock-icon');
  expect(await icon.evaluate(el => getComputedStyle(el).animationName)).toBe('tab-pop');
});

test('composer expands for typing and never swallows the next tap', async ({page}) => {
  await page.goto('/');
  const field = page.getByLabel('Ask AI or create an invoice');
  await field.click();
  await expect(page.locator('form.composer')).toHaveClass(/expanded/);
  await expect(page.getByText('Assistant Offline')).toBeVisible();
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Clients'}).click();
  await expect(page).toHaveURL(/#clients$/);
  await expect(page.locator('form.composer')).not.toHaveClass(/expanded/);
  await field.click();
  await page.getByRole('button', {name: 'Create', exact: true}).click();
  await expect(page.getByRole('menu', {name: 'Create'})).toBeVisible();
});

test('overview figures come from the API, not the design mock-ups', async ({page}) => {
  await page.goto('/');
  const card = page.getByRole('article', {name: 'Total collected'});
  await expect(card).toBeVisible();
  await expect(card).not.toContainText('128,450');
  // Demo figures stay marked as sample data, inside the card rather than in a header row.
  await expect(card.locator('.sample-tag')).toHaveText(/Sample/);
  await expect(card.locator('.sample-tag')).toBeVisible();
  const api = await (await page.request.get('/api/v1/demo/workspace')).json();
  const collected = api.totals[0].collected_minor / 100;
  await expect(card).toContainText('₱' + collected.toLocaleString('en-US', {minimumFractionDigits: 2}));
  await card.getByLabel('Period').selectOption('30d');
  await expect(card).toContainText('₱' + (api.totals[0].collected_30d_minor / 100).toLocaleString('en-US', {minimumFractionDigits: 2}));
});

test('automation studio previews the 3-days-before schedule and dry-runs safely', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#settings/automation');
  const preview = page.locator('section[aria-labelledby="group-schedule"]');
  await expect(preview.getByText('Courtesy reminder').first()).toBeVisible();
  await preview.getByText('Advanced').click();
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-01T09:00');
  await preview.getByLabel('Issue date').fill('2027-01-06');
  await preview.getByLabel('Due date').fill('2027-01-20');
  await expect(preview).toContainText(/17 JanCourtesy reminder3 days before dueSun 09:00/);
  await expect(preview).toContainText('2027-01-17 01:00 UTC');
  const dryRun = page.locator('section[aria-labelledby="group-test"]');
  await dryRun.getByRole('radio', {name: 'Paid', exact: true}).click();
  await expect(dryRun.getByText('Would send')).toHaveCount(0);
  await dryRun.getByRole('radio', {name: 'Unpaid', exact: true}).click();
  await expect(dryRun.getByText('Would send').first()).toBeVisible();
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-19T00:00');
  await expect(dryRun.getByText(/missed run/)).toHaveCount(1);
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-01T09:00');
  await page.getByRole('button', {name: /^3 days before/}).click();
  await page.getByLabel('Days', {exact: true}).fill('5');
  await page.getByRole('button', {name: 'Save changes'}).click();
  await expect(preview).toContainText(/15 JanCourtesy reminder5 days before dueFri 09:00/);
  // Nothing can be switched on from a preview, so no button pretends to.
  await expect(page.getByRole('button', {name: /Approve|enable/i})).toHaveCount(0);
  await expect(page.getByText('Preview only. This plan doesn’t send reminders yet.')).toBeVisible();
  expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa']).analyze()).violations).toEqual([]);
});

test('assistant proposal needs approval and fills the editor only after Review draft', async ({page}) => {
  await page.goto('/');
  await page.getByLabel('Ask AI or create an invoice').fill('Create a consulting invoice for Horizon Studio. 3 hours × ₱1,500');
  await page.getByRole('button', {name: 'Send'}).click();
  const dialog = page.getByRole('dialog', {name: 'Chat with Aries'});
  await expect(dialog.getByText('I prepared a draft for your review.')).toBeVisible();
  await expect(dialog).toContainText('₱4,500.00');
  await dialog.getByRole('button', {name: 'Decline'}).click();
  await expect(dialog).toContainText('Nothing was changed');
  await dialog.getByRole('textbox', {name: 'Message'}).fill('Create a consulting invoice for Horizon Studio. 3 hours × ₱1,500');
  await dialog.getByRole('button', {name: 'Send'}).click();
  await dialog.getByRole('button', {name: 'Review draft'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
  await expect(page.getByRole('button', {name: /^Invoice details: bill to Horizon Studio/})).toBeVisible();
  await expect(page.getByTestId('quote-total')).toHaveText('₱4,500.00');
});

test('invoice detail separates payment, delivery and automation evidence', async ({page}) => {
  await page.goto('/#invoices/i44');
  await expect(page.getByRole('heading', {name: 'INV-0044', level: 1})).toBeVisible();
  const payment = page.locator('section[aria-labelledby="pay-title"]');
  await expect(payment).toContainText('Partly paid');
  await expect(payment).toContainText('Paid (verified)');
  await expect(page.locator('section[aria-labelledby="auto-title"]')).toContainText('Scheduled');
  await page.getByRole('button', {name: 'Share invoice'}).click();
  await expect(page.getByRole('dialog', {name: 'Share invoice'})).toContainText('INV-0044.pdf');
});

test('client detail tabs show engine activity with certainty labels', async ({page}) => {
  await page.goto('/#clients/atlas');
  await expect(page.getByRole('heading', {name: 'Atlas Hotel', level: 1})).toBeVisible();
  await page.getByRole('radio', {name: 'Activity'}).click();
  await expect(page.getByRole('region', {name: 'Activity'})).toContainText('Provider reported');
  await page.getByRole('radio', {name: 'Payments'}).click();
  await expect(page.getByRole('region', {name: 'Payments'})).toContainText('Verified');
});

test('workspace errors are recoverable and unknown records are explained', async ({page}) => {
  let fail = true;
  await page.route('**/api/v1/demo/workspace', route => fail ? route.fulfill({status: 503, json: {detail: 'Service warming up'}}) : route.continue());
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Service warming up');
  fail = false;
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(page.getByText('Total collected').first()).toBeVisible();
  await page.goto('/#invoices/does-not-exist');
  await expect(page.getByText('Invoice not found')).toBeVisible();
});

test('without demo fixtures the app shows honest empty states', async ({page}) => {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), demo_fixtures: false}});
  });
  await page.goto('/');
  // Without sample data a guest lands on the one-screen public page.
  await expect(page.getByRole('heading', {level: 1, name: /Invoicing, minus the fuss/})).toBeVisible();
  await expect(page.getByText('Total collected')).toHaveCount(0);
  await page.goto('/#invoices');
  await expect(page.getByText('No issued invoices yet')).toBeVisible();
});
