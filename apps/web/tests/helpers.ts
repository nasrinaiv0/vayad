import {expect, type Locator, type Page} from '@playwright/test';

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
  if (values.client !== undefined) await setClient(page, values.client);
  if (values.currency === undefined) return;
  await page.getByRole('button', {name: 'Dates and currency'}).click();
  const dialog = page.getByRole('dialog', {name: 'Dates and currency'});
  await dialog.getByRole('button', {name: /^Currency/}).click();
  const list = page.getByRole('dialog', {name: 'Currency', exact: true});
  await list.getByRole('searchbox').fill(values.currency);
  await list.getByRole('button', {name: new RegExp('^' + values.currency + '\\b')}).click();
  await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(dialog).toBeHidden();
}

/** Opens the client sheet and names the client: one from the list, a new name, or an earlier one changed in place. */
export async function setClient(page: Page, name: string) {
  await page.locator('.bill-to').click();
  const dialog = page.getByRole('dialog', {name: 'Bill to'}), current = dialog.getByLabel('Client name');
  const search = dialog.getByRole('searchbox', {name: 'Find or add a client'});
  await expect(search.or(current)).toBeVisible();
  if (await current.isVisible()) await current.fill(name);
  else {
    await search.fill(name);
    await search.press('Enter');
    await expect(search).toBeHidden();
  }
  // A client from the list needs nothing more, so the sheet is closed already.
  if (await dialog.isVisible()) await dialog.getByRole('button', {name: 'Done'}).click();
  await expect(dialog).toBeHidden();
}

export const noHorizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

/** Finite, time-based entrance animations (step turns, cards dealing in) blend colours mid-flight;
 * wait them out. Infinite loops and scroll-driven animations never finish, so they are skipped. */
export async function settled(page: Page) {
  // A scroll starts the title's fade a frame or two later, so the page has to be still twice in a row.
  for (let still = 0; still < 2;) {
    const moving = await page.evaluate(async () => {
      const running = document.getAnimations().filter(a => a.playState === 'running' && a.timeline === document.timeline && a.effect?.getComputedTiming().iterations !== Infinity);
      await Promise.all(running.map(a => a.finished.catch(() => undefined)));
      return running.length;
    });
    still = moving ? 0 : still + 1;
    await page.waitForTimeout(40);
  }
}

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

/** The page that shows the invoice as the client gets it, and what waits in its menu. */
export const reviewPage = (page: Page) => page.getByRole('region', {name: 'Review', exact: true});
export async function fromReviewMenu(page: Page, name: string) {
  await page.getByRole('button', {name: 'More for this invoice'}).click();
  await page.getByRole('menuitem', {name, exact: true}).click();
}
export async function backToEditor(page: Page) {
  await page.getByRole('banner').getByRole('button', {name: 'Back to your invoice'}).click();
  await expect(reviewPage(page)).toHaveCount(0);
}

/** The pill that slides between the buttons of a group (components/ui/Glide.tsx). */
export const slow = (page: Page, time = '6s') => page.evaluate(value => document.documentElement.style.setProperty('--dur-slow', value), time);
export const layer = (group: Locator) => group.locator(':scope > .glide');

/** What the pill shows right now, and how far its middle is from the button's. */
export async function state(group: Locator, button: Locator) {
  return group.evaluate((element, target) => {
    const glide = element.querySelector(':scope > .glide');
    if (!glide || !target) throw new Error('No pill to look at');
    const style = getComputedStyle(glide), box = glide.getBoundingClientRect(), at = target.getBoundingClientRect();
    // inset(top right bottom left round radius), with CSS's own shorthand
    const sides = style.clipPath.replace(/ round.*/, '').match(/-?[\d.]+(?=px)/g)?.map(Number) ?? [];
    const top = sides[0] ?? 0, right = sides[1] ?? top, bottom = sides[2] ?? top, left = sides[3] ?? right;
    const across = [box.left + left, box.right - right] as const, down = [box.top + top, box.bottom - bottom] as const;
    return {
      seen: Number(style.opacity), fill: style.backgroundColor,
      moving: glide.getAnimations().some(animation => animation instanceof CSSTransition && animation.transitionProperty === 'clip-path'),
      off: Math.round(Math.max(Math.abs(across[0] + across[1] - at.left - at.right), Math.abs(down[0] + down[1] - at.top - at.bottom)) / 2),
      spare: Math.min(across[0] - at.left, at.right - across[1], down[0] - at.top, at.bottom - down[1]),
    };
  }, await button.elementHandle());
}

/** Presses `next` and checks the slide, then that the button takes over the pill's colour when it lands. */
export async function slides(page: Page, group: Locator, next: Locator) {
  await expect(layer(group)).toHaveCSS('opacity', '0');
  await slow(page);
  await next.click();
  const flight = await state(group, next);
  expect(flight).toMatchObject({seen: 1, moving: true});
  expect(flight.off).toBeGreaterThan(8);
  await expect(next).toHaveCSS('background-color', 'rgba(0, 0, 0, 0)');
  await layer(group).evaluate(element => element.getAnimations().forEach(animation => animation.finish()));
  await expect(layer(group)).toHaveCSS('opacity', '0');
  const landed = await state(group, next);
  expect(landed.off).toBe(0);
  await expect(next).toHaveCSS('background-color', landed.fill);
  await slow(page, '280ms');
}

/**
 * The test service knows no accounts. It refuses every private report, and a refusal locks the app in the middle of a test.
 * So a page with a made-up sign-in calls this first: an account without anything saved. What a test answers itself comes before it.
 */
export async function emptyAccount(page: Page) {
  const answer = (path: string, json: unknown) => page.context().route('**/api/v1/personal/' + path, route => route.fulfill({json}));
  await page.context().route('**/api/v1/personal/**', route => route.fulfill({status: 503, json: {detail: 'Unavailable'}}));
  await answer('receivables/alerts*', {alerts: [], more: 0});
  await answer('receivables?*', {money: [], clients: []});
  await answer('messages?*', []);
  await answer('invoices?*', {invoices: [], next: null});
  await answer('invoices/next-number', {number: 'INV-0001'});
}
