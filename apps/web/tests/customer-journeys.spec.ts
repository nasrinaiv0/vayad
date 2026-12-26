import {test, expect} from '@playwright/test';
import {setDetails, noHorizontalOverflow} from './helpers';

test('Home opens the matching balance, even with a shorter default range', async ({page}) => {
  await page.setViewportSize({width: 320, height: 700});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({invoiceRange: '30', intro: false})));
  await page.goto('/#home');
  await expect(page.getByRole('button', {name: 'New invoice', exact: true})).toBeInViewport();
  await expect(page.locator('.home .button.primary')).toHaveCount(1);
  const home = page.getByRole('navigation').getByRole('button', {name: 'Home'});
  const rows = page.getByRole('region', {name: 'Invoices', exact: true}).getByRole('listitem');
  for (const [label, status, count] of [['Overdue', 'overdue', 1], ['Outstanding', 'outstanding', 3], ['Invoiced', 'issued', 17]] as const) {
    await page.locator('.kpis').getByRole('button', {name: new RegExp(label)}).click();
    await expect(page).toHaveURL(new RegExp('#invoices\\?status=' + status + '$'));
    await expect(page.getByLabel('Invoice date range')).toHaveValue('all');
    await expect(page.getByLabel('Invoice status')).toHaveValue(status);
    await expect(page.getByLabel('Invoice status')).toBeInViewport({ratio: 1});
    await expect(rows).toHaveCount(count);
    await expect(rows.filter({hasText: 'INV-0045'})).toHaveCount(0);
    await expect(rows.filter({hasText: 'INV-0047'})).toHaveCount(1);
    if (status === 'outstanding') await expect(rows.filter({hasText: 'INV-0044'})).toHaveCount(1);
    expect(await noHorizontalOverflow(page)).toBeTruthy();
    await home.click();
  }
  await page.getByRole('button', {name: /Overdue invoices/}).click();
  await expect(rows).toHaveCount(1);
  await home.click();
  await page.getByRole('button', {name: /Active clients/}).click();
  await expect(page).toHaveURL(/#clients$/);
});

test('review an invoice and return to the same results without saving typed text to history', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#invoices');
  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await search.fill('Atlas');
  await page.getByLabel('Invoice date range').selectOption('90');
  await page.getByLabel('Invoice status').selectOption('overdue');
  const row = page.getByRole('button', {name: /^Atlas Hotel/});
  await row.click();
  await expect(page.getByRole('region', {name: 'Payment'})).toContainText('Overdue');
  await page.getByRole('button', {name: 'Back to invoices'}).click();
  await expect(search).toHaveValue('Atlas');
  await expect(page.getByLabel('Invoice date range')).toHaveValue('90');
  expect(await page.evaluate(() => location.href + JSON.stringify(history.state))).not.toContain('Atlas');
  await row.click();
  await page.goBack();
  await expect(search).toHaveValue('Atlas');
  await page.getByLabel('Invoice date range').selectOption('30');
  await expect(page.getByLabel('Invoice status')).toHaveValue('overdue');
  await page.getByRole('button', {name: 'Clear filters'}).click();
  await expect(search).toHaveValue('');
  await expect(page.getByLabel('Invoice status')).toHaveValue('all');
  await expect(page.locator('.invoice-results')).toContainText('18 invoices');
});

test('Home and search keep guest drafts accessible and protected', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), demo_fixtures: false}});
  });
  await page.goto('/#home');
  await page.getByRole('button', {name: 'New invoice'}).click();
  await setDetails(page, {client: 'Current studio'});
  await page.getByRole('navigation').getByRole('button', {name: 'Home'}).click();
  const resume = page.getByRole('button', {name: /Continue your draft.*Current studio/});
  await expect(resume).toBeInViewport();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('searchbox', {name: 'Search Vayad'});
  // The sample business's invoices are never a guest's.
  await box.fill('INV-');
  await expect(page.getByText(/No results/)).toBeVisible();
  await box.fill('new invoice');
  await box.press('Enter');
  await page.getByRole('button', {name: 'Keep current draft'}).click();
  await resume.click();
  await expect(page.getByRole('button', {name: /^Invoice details: bill to Current studio/})).toBeVisible();
});

test('search supports keyboard selection and single destinations for common tasks', async ({page}) => {
  await page.goto('/#home');
  await page.getByRole('article', {name: 'Total collected'}).waitFor();
  await page.keyboard.press('Control+k');
  const box = page.getByRole('searchbox', {name: 'Search Vayad'});
  await box.fill('reminders');
  const matches = page.locator('.search-results button');
  await expect(matches).toHaveCount(1);
  await box.fill('invoice');
  await box.press('ArrowDown');
  await expect(matches.first()).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await expect(matches.nth(1)).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(matches.first()).toBeFocused();
  await page.keyboard.press('ArrowUp');
  await expect(box).toBeFocused();
  await box.fill('overdue');
  await box.press('Enter');
  await expect(page).toHaveURL(/#invoices\?status=overdue$/);
  await expect(page.getByRole('button', {name: /^Atlas Hotel/})).toBeVisible();
});

test('a global invoice shortcut clears unrelated filters even on the same page', async ({page}) => {
  await page.goto('/#invoices?status=overdue');
  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await search.fill('Nova');
  await page.getByLabel('Invoice date range').selectOption('30');
  await expect(page.getByText('No matching invoices')).toBeVisible();
  await page.getByRole('banner').getByRole('button', {name: 'Search'}).click();
  const box = page.getByRole('searchbox', {name: 'Search Vayad'});
  await box.fill('overdue');
  await box.press('Enter');
  await expect(search).toHaveValue('');
  await expect(page.getByLabel('Invoice date range')).toHaveValue('all');
  await expect(page.getByRole('button', {name: /^Atlas Hotel/})).toBeVisible();
});

test('partly paid invoices that are late appear under both payment filters', async ({page}) => {
  await page.route('**/api/v1/demo/workspace', async route => {
    const response = await route.fetch();
    const data = await response.json();
    const partial = data.invoices.find((item: {id: string}) => item.id === 'i44');
    Object.assign(partial, {overdue: true, status: 'overdue'});
    await route.fulfill({response, json: data});
  });
  await page.goto('/#invoices?status=overdue');
  const summit = page.getByRole('button', {name: /^Summit Services.*INV-0044/});
  await expect(summit).toBeVisible();
  await page.getByLabel('Invoice status').selectOption('partially_paid');
  await expect(summit).toBeVisible();
  await expect(summit).toContainText('Overdue');
});
