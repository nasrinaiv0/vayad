import {test, expect} from '@playwright/test';

const token = 'a'.repeat(43);
const invoice = {business_name:'River Lane Studio', invoice_number:'INV-1024', due_date:'2030-02-01',
  currency:'PHP', outstanding_minor:'12850050', expires_at:'2099-02-15T00:00:00Z'};

test('the client sees only the current sandbox balance and the link disappears from history', async ({page}, testInfo) => {
  const unexpected:string[] = [];
  page.on('request', request => {
    if (request.url().includes(token) || (/\/(api|auth|rest)\//.test(request.url()) && !request.url().endsWith('/payment-portal/lookup'))) unexpected.push(request.url());
  });
  await page.route('**/api/v1/payment-portal/lookup', async route => {
    expect(route.request().postDataJSON()).toEqual({token});
    expect(route.request().headers().authorization).toBeUndefined();
    await route.fulfill({json:invoice});
  });
  await page.setViewportSize({width:320, height:640});
  await page.goto('/pay#' + token);
  await expect(page.getByRole('heading',{name:'Balance due'})).toBeVisible();
  await expect(page.getByText('₱128,500.50')).toBeVisible();
  await expect(page.getByText('River Lane Studio')).toBeVisible();
  await expect(page.getByText(/INV-1024/)).toBeVisible();
  await expect(page).toHaveURL(/\/pay$/);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  expect(await page.evaluate(t => JSON.stringify([localStorage,sessionStorage]).includes(t),token)).toBe(false);
  await page.screenshot({path:testInfo.outputPath('balance-320.png')});
  await page.reload();
  await expect(page.getByText('This link is no longer open')).toBeVisible();
  expect(unexpected).toEqual([]);
});

test('a revoked or expired link exposes no invoice', async ({page}) => {
  await page.route('**/api/v1/payment-portal/lookup', route => route.fulfill({status:404,json:{detail:'private'}}));
  await page.goto('/pay#' + token);
  await expect(page.getByText('This link is no longer open')).toBeVisible();
  await expect(page.getByText(/private|River Lane Studio/)).toHaveCount(0);
});

test('a client can retry a failed lookup without starting a payment', async ({page}) => {
  let retry = false;
  await page.route('**/api/v1/payment-portal/lookup', route => route.fulfill(retry
    ? {json:{...invoice,currency:'JPY',outstanding_minor:'1250'}} : {status:503,json:{detail:'private'}}));
  await page.goto('/pay#' + token);
  await expect(page.getByRole('button',{name:'Try again'})).toBeVisible();
  retry = true;
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByText('¥1,250')).toBeVisible();
});

test('an expired response and a malformed amount never show invoice details', async ({page}) => {
  let expired = false;
  await page.route('**/api/v1/payment-portal/lookup', route => route.fulfill({json:expired
    ? {...invoice,expires_at:'2020-01-01T00:00:00Z'} : {...invoice,outstanding_minor:'100.50'}}));
  await page.goto('/pay#' + token);
  await expect(page.getByText('The balance is unavailable')).toBeVisible();
  await expect(page.getByText(invoice.business_name)).toHaveCount(0);
  expired = true;
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByText('This link is no longer open')).toBeVisible();
  await expect(page.getByText(invoice.business_name)).toHaveCount(0);
});
