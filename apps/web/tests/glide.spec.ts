import {expect, test, type Locator} from '@playwright/test';
import {continueSteps, drawn, graphicsChip, layer, slides, slow, state} from './helpers';
import {prepare} from './sessionFixture';

// Owner direction (24 December): one soft pill slides between the buttons of a group.
test.describe('pointed at', () => {
  test('one pill slides across the header capsule and leaves with the pointer', async ({page}) => {
    await page.goto('/#home');
    const capsule = page.locator('.header-actions');
    const [search, bell, settings] = ['Search', 'Notifications', 'Settings'].map(name => capsule.getByRole('button', {name})) as [Locator, Locator, Locator];
    await expect(layer(capsule)).toHaveCSS('opacity', '0');
    await search.hover();
    await expect(layer(capsule)).toHaveCSS('opacity', '1');
    await expect.poll(() => state(capsule, search)).toMatchObject({off: 0, moving: false});
    await slow(page);
    await settings.hover();
    expect(await state(capsule, settings)).toMatchObject({seen: 1, moving: true});
    await slow(page, '1ms');
    await bell.hover();
    await expect.poll(() => state(capsule, bell)).toMatchObject({off: 0, moving: false});
    expect((await state(capsule, bell)).spare).toBeGreaterThanOrEqual(2); // clear of the capsule's edge
    await page.mouse.move(100, 500);
    await expect(layer(capsule)).toHaveCSS('opacity', '0');
  });

  test('the pill follows the keyboard, and a tap leaves nothing behind', async ({browser, baseURL}) => {
    const context = await browser.newContext({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}, ...(baseURL ? {baseURL} : {})});
    const page = await context.newPage();
    await page.goto('/#home');
    const capsule = page.locator('.header-actions'), bell = capsule.getByRole('button', {name: 'Notifications'});
    await capsule.getByRole('button', {name: 'Search'}).focus();
    await page.keyboard.press('Tab');
    await expect(bell).toBeFocused();
    await expect(layer(capsule)).toHaveCSS('opacity', '1');
    await expect.poll(() => state(capsule, bell)).toMatchObject({off: 0});
    // The focus moves on, as it does for a person. Taking it away by script leaves it nowhere, and the page then gives it back to the button.
    await page.locator('#content').focus();
    await expect(layer(capsule)).toHaveCSS('opacity', '0');
    await bell.tap();
    await expect(page.getByRole('region', {name: 'Notifications'})).toBeVisible();
    await page.getByRole('button', {name: 'Back to Home'}).tap();
    await expect(bell).toBeVisible();
    await expect(layer(capsule)).toHaveCSS('opacity', '0');
    await context.close();
  });

  test('the chat sheet uses the same pill for new chat and history', async ({page}) => {
    await page.goto('/#home');
    await page.getByLabel('Ask AI or create an invoice').fill('Hello');
    await page.getByRole('button', {name: 'Send'}).click();
    const sheet = page.getByRole('dialog', {name: 'Chat with Aries'}), tools = sheet.locator('.chat-tools').last();
    await expect(tools.getByRole('button')).toHaveCount(2);
    await sheet.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished))); // it slides in under the pointer
    for (const button of await tools.getByRole('button').all()) {
      await button.hover();
      await expect.poll(() => state(tools, button)).toMatchObject({off: 0, seen: 1, moving: false});
      await expect(button).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
    }
  });

  test('menu rows share one pill, above the drawn glass', async ({page}) => {
    await graphicsChip(page);
    await page.goto('/#home');
    await page.getByRole('button', {name: 'Create'}).click();
    await drawn(page, '.quick-menu');
    const menu = page.getByRole('menu', {name: 'Create'});
    const rows = menu.getByRole('menuitem');
    await rows.first().hover();
    await expect.poll(() => state(menu, rows.first())).toMatchObject({off: 0, seen: 1});
    await rows.nth(1).hover();
    await expect.poll(() => state(menu, rows.nth(1))).toMatchObject({off: 0, seen: 1});
    await expect(rows.nth(1)).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  });
});

test.describe('chosen', () => {
  test('tabs slide, also when they wrap onto two rows', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/#automation');
    const kinds = page.getByRole('radiogroup', {name: 'Test scenario'});
    await slides(page, kinds, kinds.getByRole('radio').last());
    await page.goto('/#clients');
    await page.locator('main .row').first().click();
    const sections = page.getByRole('radiogroup', {name: 'Client sections'}), last = sections.getByRole('radio').last();
    await last.scrollIntoViewIfNeeded();
    expect((await last.boundingBox())!.y).toBeGreaterThan((await sections.getByRole('radio').first().boundingBox())!.y + 20);
    await slides(page, sections, last);
  });

  test('a second choice turns the pill around midway, and it lands on the last one', async ({page}) => {
    await page.goto('/#settings/appearance');
    const themes = page.getByRole('radiogroup', {name: 'Theme'});
    const dark = themes.getByRole('radio', {name: 'Dark'}), light = themes.getByRole('radio', {name: 'Light'});
    await slides(page, themes, dark);
    await slow(page, '900ms');
    await light.click();
    await page.waitForTimeout(150);
    await dark.click();
    expect((await state(themes, dark)).moving).toBe(true);
    await expect(themes).not.toHaveAttribute('data-gliding');
    await expect(dark).toBeChecked();
    expect((await state(themes, dark)).off).toBe(0);
  });

  test('the pill is right in right-to-left layouts', async ({page}) => {
    await page.goto('/#automation');
    await page.evaluate(() => { document.documentElement.dir = 'rtl'; });
    const kinds = page.getByRole('radiogroup', {name: 'Test scenario'});
    await slides(page, kinds, kinds.getByRole('radio').last());
  });

  test('policy tabs slide', async ({page}) => {
    await page.goto('/#settings/privacy-policy');
    const tabs = page.getByRole('navigation', {name: 'Policy documents'});
    const retention = tabs.getByRole('button', {name: 'Retention'});
    await slides(page, tabs, retention);
    await expect(page).toHaveURL(/#settings\/retention$/);
  });

  test('with reduced motion nothing slides and the choice still shows', async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.goto('/#automation');
    const kinds = page.getByRole('radiogroup', {name: 'Test scenario'}), next = kinds.getByRole('radio').last();
    await next.click();
    expect(await state(kinds, next)).toMatchObject({seen: 0, moving: false});
    await expect(kinds).not.toHaveAttribute('data-gliding');
    await expect(next).toHaveCSS('background-color', (await state(kinds, next)).fill);
  });

  test('high contrast outlines the choice instead', async ({page}) => {
    await page.emulateMedia({forcedColors: 'active'});
    await page.goto('/#automation');
    const kinds = page.getByRole('radiogroup', {name: 'Test scenario'}), next = kinds.getByRole('radio').last();
    await next.click();
    await expect(next).toHaveCSS('outline-style', 'solid');
    await expect(layer(kinds)).toBeHidden();
  });

  test('the days a client can choose from slide', async ({page}) => {
    await page.route('**/api/v1/pay-date/lookup', route => route.fulfill({json: {business: 'River Lane Studio', label: 'EST-7', amount: 'PHP 1,250.00',
      due_date: '2027-01-10', pay_on: null, choices_left: 3, earliest: '2027-01-08', latest: '2027-03-08'}}));
    await page.goto('/#pay-date/' + 'aB'.repeat(21) + '_');
    const dates = page.getByRole('radiogroup', {name: 'Choose when to pay'});
    await dates.getByRole('radio').first().click();
    await slides(page, dates, dates.getByRole('radio', {name: /In 14 days/}));
  });
});

test.describe('chosen in setup', () => {
  test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}});

  test('payment days slide', async ({page}) => {
    const {login} = await prepare(page);
    await login();
    await page.getByLabel('Your name').fill('River Lane');
    await continueSteps(page);
    const terms = page.getByRole('group', {name: 'Payment terms'});
    await slides(page, terms, terms.getByRole('button').first());
  });

  test('business or personal slides', async ({page}) => {
    const {login} = await prepare(page, true);
    await login();
    const uses = page.getByRole('radiogroup', {name: 'How you will use Vayad'});
    await uses.getByRole('radio', {name: /business/i}).click();
    await slides(page, uses, uses.getByRole('radio', {name: /personal/i}));
  });
});
