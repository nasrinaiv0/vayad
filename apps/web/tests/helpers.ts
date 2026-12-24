import {expect, type Page} from '@playwright/test';

/** Opens a line editor dialog and fills the given fields, then closes it. */
export async function editLine(page: Page, n: number, values: {description?: string; quantity?: string; unit_price?: string}) {
  await page.getByRole('button', {name: new RegExp('^Edit line ' + n + ':')}).click();
  const dialog = page.getByRole('dialog', {name: 'Line item ' + n});
  await expect(dialog).toBeVisible();
  if (values.description !== undefined) await dialog.getByLabel('Description ' + n).fill(values.description);
  if (values.quantity !== undefined) await dialog.getByLabel('Quantity ' + n).fill(values.quantity);
  if (values.unit_price !== undefined) await dialog.getByLabel('Unit price ' + n).fill(values.unit_price);
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(dialog).toBeHidden();
}

export async function setDetails(page: Page, values: {client?: string; currency?: string}) {
  await page.getByRole('button', {name: /^Invoice details/}).click();
  const dialog = page.getByRole('dialog', {name: 'Invoice details'});
  if (values.client !== undefined) await dialog.getByLabel('Bill to', {exact: true}).fill(values.client);
  if (values.currency !== undefined) await dialog.getByLabel('Currency').selectOption(values.currency);
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(dialog).toBeHidden();
}

export const noHorizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Passwordless email sign-in against mocked Supabase (/auth/v1/otp then /auth/v1/verify). */
export async function completeEmailSignIn(page: Page, {onboarding = true}: {onboarding?: boolean} = {}) {
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', {name: 'Email me a sign-in code'}).click();
  // A full code submits itself.
  await dialog.getByLabel('Sign-in code').fill('123456');
  // A first sign-in with no business profile opens onboarding; these tests skip it.
  if (!onboarding) return;
  await page.getByRole('heading', {name: 'How will you use Vayad?'}).waitFor();
  await page.getByRole('button', {name: 'Skip for now'}).click();
}

/** Onboarding: one screen per step, advanced by the floating Continue button. */
export async function continueSteps(page: Page, steps = 1) {
  for (let i = 0; i < steps; i++) await page.getByRole('button', {name: 'Continue', exact: true}).click();
}

/** Test machines draw in software, where Vayad keeps its plain frost. Tests of the drawn glass hide that. */
export const graphicsChip = (page: Page) => page.addInitScript(() => {
  const get = WebGL2RenderingContext.prototype.getParameter;
  WebGL2RenderingContext.prototype.getParameter = function (name) { return name === 0x9246 ? 'Graphics chip' : get.call(this, name); };
});
export const drawn = (page: Page, selector: string) =>
  expect(page.locator(selector)).toHaveAttribute('data-lg-shown', /.*/, {timeout: 25_000});

/** These accounts have no logo or name yet, so the first review asks who the invoice is from. */
export async function answerSender(page: Page, name = 'River Lane') {
  const ask = page.getByRole('dialog', {name: 'Who is this invoice from?'});
  await ask.getByLabel('Business name or your name').fill(name);
  await ask.getByRole('button', {name: 'Continue'}).click();
  await expect(ask).toBeHidden();
}
