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
