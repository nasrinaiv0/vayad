import {expect, test} from '@playwright/test';

/* Regressions from the owner's settings and onboarding review (8 Dec 2026). */
test.use({viewport: {width: 390, height: 844}});

test('the controls of every automation step stay inside its sheet on a phone', async ({page}) => {
  await page.goto('/#settings/automation');
  const cards = page.locator('.map-step, [data-outcome=outstanding]');
  await expect(cards).toHaveCount(4);
  for (const card of await cards.all()) {
    await card.click();
    const sheet = page.getByRole('dialog');
    await expect(sheet.getByLabel('Before or after')).toBeVisible();
    expect(await sheet.evaluate(el => [...el.querySelectorAll('select,input')].filter(control => {
      const box = control.getBoundingClientRect(), frame = el.getBoundingClientRect();
      return box.right > frame.right - 12 || box.left < frame.left + 12;
    }).map(control => control.getAttribute('aria-label')))).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
  }
});

test('selects reserve space for their chevron so long values are never hidden under it', async ({page}) => {
  await page.goto('/#settings/automation');
  await page.getByRole('button', {name: /^Due today/}).click();
  const select = page.getByRole('combobox', {name: 'Check 1', exact: true});
  const style = await select.evaluate(el => ({appearance: getComputedStyle(el).appearance, end: parseFloat(getComputedStyle(el).paddingInlineEnd),
    overflow: getComputedStyle(el).textOverflow, chevron: getComputedStyle(el).backgroundImage.includes('linear-gradient')}));
  expect(style).toEqual({appearance: 'none', end: 38, overflow: 'ellipsis', chevron: true});
});

test('a failed sign-in email is explained next to the field and button, and clears when the address changes', async ({page}) => {
  let reply: {status: number; json: Record<string, string>} = {status: 500, json: {error_code: 'unexpected_failure', msg: 'Error sending magic link email'}};
  await page.route('https://vayad-fixture.supabase.co/auth/v1/otp**', route => route.fulfill(reply));
  await page.goto('/#invoices');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  const dialog = page.getByRole('dialog');
  const email = dialog.getByLabel('Email address');
  await email.fill('owner@example.test');
  await dialog.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const alert = dialog.getByRole('alert');
  await expect(alert).toContainText('We can');
  // A delivery problem is not the address's fault: the field is not marked invalid.
  await expect(email).not.toHaveAttribute('aria-invalid', 'true');
  const order = await dialog.evaluate(root => {
    const field = root.querySelector('input[name=email]')!.getBoundingClientRect().bottom;
    const error = root.querySelector('#signin-error')!.getBoundingClientRect();
    const button = [...root.querySelectorAll('button')].find(b => b.textContent?.includes('Email me'))!.getBoundingClientRect().top;
    return error.top >= field && error.bottom <= button;
  });
  expect(order).toBe(true);
  await email.fill('owner2@example.test');
  await expect(alert).toBeHidden();
  reply = {status: 400, json: {error_code: 'email_address_invalid', msg: 'Email address is invalid'}} as typeof reply;
  await dialog.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await expect(dialog.getByRole('alert')).toContainText('isn');
  await expect(email).toHaveAttribute('aria-invalid', 'true');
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
  const picker = page.locator('.file-picker-button');
  await expect(picker).toContainText('Choose a backup to restore');
  const [prompt] = await Promise.all([page.waitForEvent('filechooser'), picker.click()]);
  await prompt.setFiles([]);
  await chooser.focus();
  await expect(picker).toHaveCSS('outline-style', 'none');
  await expect(picker).toHaveCSS('box-shadow', 'none');
  // Tab back to the hidden input. The visible button must show focus in
  // regular colors and in forced colors where shadows are suppressed.
  await chooser.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(chooser).toBeFocused();
  await expect(picker).toHaveCSS('box-shadow', /-[23]px.*inset/);
  await expect(picker).toHaveCSS('outline-style', 'none');
  await page.emulateMedia({forcedColors:'active'});
  await expect(picker).toHaveCSS('outline-style', 'solid');
  await page.emulateMedia({forcedColors:'none'});
  // A rejected file is never shown as chosen.
  await chooser.setInputFiles({name: 'not-a-backup.json', mimeType: 'application/json', buffer: Buffer.from('{}')});
  await expect(page.getByText('Choose a valid Vayad draft backup under 512 KB.')).toBeVisible();
  await expect(page.locator('.file-picker-name')).not.toHaveText('not-a-backup.json');
  // A real backup from this app is accepted and named.
  const download = page.waitForEvent('download');
  await page.getByRole('button', {name: 'Download draft backup'}).click();
  const file = await download;
  const {readFile} = await import('node:fs/promises');
  await chooser.setInputFiles({name: file.suggestedFilename(), mimeType: 'application/json', buffer: await readFile(await file.path())});
  await expect(page.locator('.file-picker-name')).toHaveText(file.suggestedFilename());
});

test('the picker opens on its search field with the current choice first', async ({page}) => {
  await page.goto('/#settings/region');
  await page.getByRole('button', {name: /^Country or territory/}).click();
  const sheet = page.getByRole('dialog', {name: 'Country or territory'});
  await expect(sheet.getByRole('searchbox', {name: 'Search country or territory'})).toBeFocused();
  await expect(sheet.locator('.picker-option').first()).toContainText('Philippines');
  await expect(sheet.locator('.picker-option').first()).toHaveAttribute('aria-current', 'true');
});

test('sharing from the invoice list opens that invoice to save it, never printing another one', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await page.goto('/#invoices');
  await page.getByRole('button', {name: 'More actions for INV-0045'}).click();
  await page.getByRole('menuitem', {name: 'Share'}).click();
  const share = page.getByRole('dialog', {name: 'Share invoice'});
  await expect(share).toContainText('INV-0045.pdf');
  await expect(share.getByRole('button', {name: 'Save as PDF or print'})).toHaveCount(0);
  await share.getByRole('button', {name: 'Open to save as PDF'}).click();
  await expect(page).toHaveURL(/#invoices\/i45$/);
  await expect(page.getByRole('heading', {name: 'INV-0045', level: 1})).toBeVisible();
});
