import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';

/* Vayad Premium previews the offer while billing is not connected: plans can be compared, nothing can
   be bought, and no review or rating is claimed. */
test.use({viewport: {width: 390, height: 844}});

test('premium opens from Plan & Usage, compares plans and cannot start a purchase', async ({page}) => {
  await page.goto('/#settings/plan');
  await page.getByRole('button', {name: 'See Vayad Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
  await expect(page.getByRole('heading', {name: /Vayad\s*Premium/, level: 1})).toBeVisible();
  const plans = page.getByRole('radiogroup', {name: 'Choose a plan'});
  await expect(plans.getByRole('radio', {name: /Annual/})).toBeChecked();
  await plans.getByRole('radio', {name: /Monthly/}).click();
  await expect(plans.getByRole('radio', {name: /Monthly/})).toBeChecked();
  await expect(page.locator('.premium')).toHaveAttribute('data-plan','monthly');
  await page.keyboard.press('ArrowLeft');
  await expect(plans.getByRole('radio', {name: /Annual/})).toBeChecked();
  const row = (feature: string) => page.getByRole('table', {name: 'Compare plans'}).getByRole('row').filter({has: page.getByRole('rowheader', {name: feature, exact: true})}).getByRole('cell');
  await expect(row('Payment methods and QR codes')).toHaveText(['—Not included', 'Up to 3']);
  await expect(row('Customize your template')).toHaveText(['—Not included', 'Included']);
  await expect(page.getByRole('button', {name: /subscribe|subscriptions|start trial/i})).toHaveCount(0);
  await expect(page.getByText('Prices will appear here when subscriptions open.')).toBeVisible();
  // The gallery renders the real built-in premium collection with empty invoice layouts.
  const gallery = page.getByRole('region', {name: 'Premium invoice designs'});
  await expect(gallery.getByRole('article')).toHaveCount(8);
  await expect(gallery.getByRole('article', {name: 'Imperial Navy invoice design preview'})).toBeVisible();
  await expect(gallery).toContainText('Amounts appear when you add items.');
  // The page's own headings never resize the invoice inside a small preview.
  expect(await gallery.locator('.pi').evaluateAll(all => all.map(el => {
    const title = el.querySelector('.pi-title h2');
    return title ? Math.round(parseFloat(getComputedStyle(title).fontSize) / el.clientWidth * 1000) : 0;
  }))).toEqual(Array(8).fill(42));
  await expect(page.getByRole('switch', {name: 'Free trial reminder'})).toHaveCount(0);
  await expect(page.getByText('No payment is taken.', {exact: false})).toBeVisible();
  // No invented social proof.
  await expect(page.locator('body')).not.toContainText(/★|\bstars?\b|\brated\b|customer reviews|best .*app/i);
  await page.getByRole('button', {name: 'Back to settings'}).click();
  await expect(page).toHaveURL(/#settings\/plan$/);
});

// Check the plan cards at rest, including the simulated devices without glass.
for (const theme of ['light', 'dark'] as const) {
  test(`premium is accessible and fits a 320 px phone (${theme})`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width: 320, height: 700});
    await page.addInitScript(value => localStorage.setItem('vayad.appearance', value), theme);
    await page.goto('/#premium');
    await expect(page.getByRole('radiogroup')).toBeInViewport({ratio:1});
    // Flat surfaces: no gradients, no glass and no moving light behind the plans.
    expect(await page.locator('.premium *:not(.back-header *, .fox-chase *, .pi *)').evaluateAll(all => all.filter(el => {
      const style = getComputedStyle(el);
      return style.backgroundImage !== 'none' || style.backdropFilter !== 'none' || style.boxShadow !== 'none';
    }).map(el => el.className))).toEqual([]);
    await expect(page.getByRole('region', {name: 'Premium invoice designs'}).getByRole('article')).toHaveCount(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // Every cell of the comparison fits its column.
    expect(await page.locator('.plan-comparison :is(th, td)').evaluateAll(all => all.filter(el => el.scrollWidth > el.clientWidth).map(el => el.textContent))).toEqual([]);
    const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map(v => v.id)).toEqual([]);
  });
}

test('plans remain usable with larger text and while the gallery is offline', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro:false,reduceMotion:true,glass:false,textSize:'larger'})));
  await page.route('**/api/v1/designs/collection', r => r.fulfill({status:503,body:''}));
  await page.goto('/#premium');
  await expect(page.getByText(/Design previews are unavailable/)).toBeVisible();
  for (const [width,height] of [[320,568],[667,320],[1440,900]] as const) {
    await page.setViewportSize({width,height});
    await page.getByRole('radio',{name:/Monthly/}).click();
    await expect(page.getByRole('radio',{name:/Monthly/})).toBeChecked();
    expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.locator('.premium-plan').evaluateAll(els => els.every(el=>el.scrollWidth<=el.clientWidth))).toBe(true);
  }
});

test('store billing stays with the original store, even on Free or after expiry', async ({page}) => {
  await page.setViewportSize({width: 320, height: 680});
  for (const route of ['#settings/plan', '#premium']) {
    await page.goto('/' + route);
    const billing = page.locator('details.store-billing');
    await billing.locator('summary').click({timeout: 4000});
    const links = billing.getByRole('link');
    await expect(links).toHaveCount(4);
    expect(await links.evaluateAll(nodes => nodes.map(a => a.getAttribute('href')))).toEqual([
      'https://apps.apple.com/account/subscriptions',
      'https://reportaproblem.apple.com/',
      'https://play.google.com/store/account/subscriptions',
      'https://support.google.com/googleplay/workflow/9813244',
    ]);
    expect(await links.evaluateAll(nodes => nodes.every(a => a.getAttribute('rel')?.includes('noreferrer') &&
      a.getBoundingClientRect().height >= 44 && a.getBoundingClientRect().right <= innerWidth))).toBe(true);
    await expect(billing).toContainText('Deleting Vayad doesn’t cancel a subscription');
    await billing.scrollIntoViewIfNeeded();
    await page.screenshot({path:test.info().outputPath(route === '#premium' ? 'premium.png' : 'plan.png')});
  }
});
