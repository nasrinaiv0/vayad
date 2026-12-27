import {expect, test} from '@playwright/test';

test.use({viewport: {width: 390, height: 844}});

test('switches follow the iOS control and can be tapped, dragged or used from the keyboard', async ({page}) => {
  await page.goto('/#settings/appearance');
  const toggle = page.getByRole('switch', {name: 'Reduce motion'});
  await toggle.scrollIntoViewIfNeeded();
  await expect(toggle).not.toBeChecked();
  const box = (await toggle.boundingBox())!;
  const thumb = (await toggle.locator('.toggle-thumb').boundingBox())!;
  // iOS 26: a 64 × 28 track with a wide thumb, inside a 44px target.
  expect([Math.round(box.width), Math.round(box.height)]).toEqual([64, 44]);
  expect([Math.round(thumb.width), Math.round(thumb.height)]).toEqual([39, 24]);

  const middle = box.y + box.height / 2;
  // Dragging back to the start changes nothing, and does not count as a tap.
  await page.mouse.move(box.x + 18, middle);
  await page.mouse.down();
  await page.mouse.move(box.x + 46, middle, {steps: 4});
  await page.mouse.move(box.x + 18, middle, {steps: 4});
  await page.mouse.up();
  await expect(toggle).not.toBeChecked();
  await page.mouse.down();
  await page.mouse.move(box.x + 52, middle, {steps: 5});
  await page.mouse.up();
  await expect(toggle).toBeChecked();
  await expect(toggle).toHaveCSS('--toggle-on', '#34c759');
  await toggle.focus();
  await page.keyboard.press('Space');
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
});

test('on and off choices inside forms use the same switch', async ({page}) => {
  await page.goto('/#invoices/new');
  await page.getByRole('button', {name: /^Edit line 1/}).click();
  const line = page.getByRole('dialog', {name: 'Line item 1'});
  await line.getByText('Fixed discount and inclusive tax').click();
  const inclusive = line.getByRole('switch', {name: 'Price includes tax'});
  await expect(inclusive).not.toBeChecked();
  // The words are part of the target, as in iOS settings rows.
  await line.getByText('Price includes tax').click();
  await expect(inclusive).toBeChecked();
  await expect(line.getByRole('checkbox')).toHaveCount(0);
});

test('the header capsule is as tall as the profile button beside it', async ({page}) => {
  await page.goto('/#home');
  const header = page.getByRole('banner');
  const search = header.getByRole('button', {name: 'Search'});
  const settings = header.getByRole('button', {name: 'Settings'});
  const capsule = header.locator('.header-actions');
  await expect(capsule).toBeVisible();
  const [a, b, c, profile] = await Promise.all([search, settings, capsule, header.locator('.profile-avatar')].map(item => item.boundingBox()));
  expect(a!.height).toBeGreaterThanOrEqual(44);
  expect(a!.width).toBeGreaterThanOrEqual(44);
  expect(b!.width).toBeGreaterThanOrEqual(44);
  expect(c!.x).toBeLessThanOrEqual(a!.x);
  expect(c!.height).toBe(profile!.height);
  expect(Math.abs(c!.y - profile!.y)).toBeLessThan(2);
  for (const button of [search, settings]) await expect(button.locator('svg.soft-icon')).toHaveCount(1);
});

test('the schedule preview reads as dates, with centered values on iPhone', async ({page}) => {
  await page.goto('/#automation');
  const preview = page.locator('section[aria-labelledby="group-schedule"]');
  await preview.getByText('Advanced').click();
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-01T09:00');
  await preview.getByLabel('Issue date').fill('2027-01-06');
  await preview.getByLabel('Due date').fill('2027-01-20');
  const first = preview.locator('.timeline li').first();
  await expect(first.locator('.date-leaf')).toHaveText(/17\s*Jan/);
  await expect(first).toContainText('3 days before due');
  await expect(first).not.toContainText('UTC');
  await expect(preview.locator('.utc-times')).toContainText('2027-01-17 01:00 UTC');
  await expect(preview.locator('.timeline li').nth(1)).toContainText('On the due date');
  await expect(preview.locator('.timeline li').nth(2)).toContainText('7 days overdue');
  // iOS Safari only centres the value of a date field that is a flex box.
  for (const input of await preview.locator('input').all()) {
    await expect(input).toHaveCSS('display', 'flex');
    await expect(input).toHaveCSS('align-items', 'center');
  }
  // Each date sits on one line with its label, as in an iOS form.
  const label = (await preview.getByText('Issue date').boundingBox())!;
  const value = (await preview.getByLabel('Issue date').boundingBox())!;
  expect(value.x).toBeGreaterThan(label.x + label.width);
  expect(Math.abs(value.y + value.height / 2 - label.y - label.height / 2)).toBeLessThan(3);
  expect(value.height).toBeGreaterThanOrEqual(44);

  const activity = page.locator('.map-follow-up summary');
  await expect(activity).toHaveCSS('list-style-type', 'none');
  await expect(activity.locator('svg').last()).toBeVisible();
  await activity.click();
  await expect(page.getByRole('button', {name: /Day 7 profile/})).toBeVisible();
});
