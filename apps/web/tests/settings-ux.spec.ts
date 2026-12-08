import {expect, test} from '@playwright/test';

/* Regressions from the owner's settings and onboarding review (8 Dec 2026). */
test.use({viewport: {width: 390, height: 844}});

test('automation studio controls stay inside their cards on a phone', async ({page}) => {
  await page.goto('/#settings/automation');
  await expect(page.getByRole('combobox', {name: 'Step 1 before or after'})).toBeVisible();
  const escaping = await page.evaluate(() => [...document.querySelectorAll('.step select, .step input, .clause select')].filter(control => {
    const card = control.closest('.step')!.getBoundingClientRect();
    const box = control.getBoundingClientRect();
    return box.right > card.right + 0.5 || box.left < card.left - 0.5;
  }).map(control => control.getAttribute('aria-label')));
  expect(escaping).toEqual([]);
});

test('selects reserve space for their chevron so long values are never hidden under it', async ({page}) => {
  await page.goto('/#settings/automation');
  const select = page.getByRole('combobox', {name: 'Step 1 condition 1'});
  const style = await select.evaluate(el => ({appearance: getComputedStyle(el).appearance, end: parseFloat(getComputedStyle(el).paddingInlineEnd), overflow: getComputedStyle(el).textOverflow}));
  expect(style).toEqual({appearance: 'none', end: 38, overflow: 'ellipsis'});
});

test('a failed sign-in email is explained next to the field and button, and clears when the address changes', async ({page}) => {
  await page.route('https://vayad-fixture.supabase.co/auth/v1/otp**', route => route.fulfill({status: 500, json: {code: 'unexpected_failure', msg: 'Error sending magic link email'}}));
  await page.goto('/#invoices');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  const dialog = page.getByRole('dialog');
  const email = dialog.getByLabel('Email address');
  await email.fill('owner@example.test');
  await dialog.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('We can');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  const order = await dialog.evaluate(root => {
    const field = root.querySelector('input[name=email]')!.getBoundingClientRect().bottom;
    const error = root.querySelector('#signin-error')!.getBoundingClientRect();
    const button = [...root.querySelectorAll('button')].find(b => b.textContent?.includes('Email me'))!.getBoundingClientRect().top;
    return error.top >= field && error.bottom <= button;
  });
  expect(order).toBe(true);
  await email.fill('owner2@example.test');
  await expect(alert).toBeHidden();
});

test('signed-out private panels share one prompt with a single Sign in action', async ({page}) => {
  for (const section of ['profile', 'business', 'mfa', 'sessions', 'recurring', 'delete']) {
    await page.goto('/#settings/' + section);
    const prompt = page.locator('.signin-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt.getByRole('heading', {level: 2})).toContainText('Sign in to');
    await expect(prompt.getByRole('button')).toHaveText(['Sign in']);
  }
});

test('file choosers are styled buttons that still accept a keyboard focus and a file', async ({page}) => {
  await page.goto('/#settings/backup');
  const chooser = page.getByLabel('Choose a backup to restore');
  await expect(page.locator('.file-picker-button')).toContainText('Choose a backup to restore');
  await chooser.focus();
  await expect(page.locator('.file-picker-button')).toHaveCSS('outline-style', 'solid');
  await chooser.setInputFiles({name: 'not-a-backup.json', mimeType: 'application/json', buffer: Buffer.from('{}')});
  await expect(page.locator('.file-picker-name')).toHaveText('not-a-backup.json');
});
