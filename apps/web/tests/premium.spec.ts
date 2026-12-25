import AxeBuilder from '@axe-core/playwright';
import {expect, test} from '@playwright/test';

/* Vayad Premium previews the offer while billing is not connected: plans can be compared, nothing can
   be bought, and no review or rating is claimed. */
test.use({viewport: {width: 390, height: 844}});

test('premium opens from Plan & Usage, compares plans and cannot start a purchase', async ({page}) => {
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/#settings/plan');
  await page.getByRole('button', {name: 'See Vayad Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
  await expect(page.getByRole('heading', {name: /Vayad\s*Premium/, level: 1})).toBeVisible();
  await expect(page.locator('.premium-light')).toHaveCSS('animation-iteration-count','infinite');
  const plans = page.getByRole('radiogroup', {name: 'Choose a plan'});
  await expect(plans.getByRole('radio', {name: /Annual/})).toBeChecked();
  await plans.getByRole('radio', {name: /Monthly/}).click();
  await expect(plans.getByRole('radio', {name: /Monthly/})).toBeChecked();
  await expect(page.locator('.premium')).toHaveAttribute('data-plan','monthly');
  await page.keyboard.press('ArrowLeft');
  await expect(plans.getByRole('radio', {name: /Annual/})).toBeChecked();
  await expect(page.getByRole('button', {name: /subscribe|subscriptions|start trial/i})).toHaveCount(0);
  await expect(page.getByText('Prices will appear here when subscriptions open.')).toBeVisible();
  // The gallery renders the real built-in premium collection with empty invoice layouts.
  const gallery = page.getByRole('region', {name: 'Premium invoice designs'});
  await expect(gallery.getByRole('article')).toHaveCount(8);
  await expect(gallery.getByRole('article', {name: 'Imperial Navy invoice design preview'})).toBeVisible();
  await expect(gallery).toContainText('Amounts appear when you add items.');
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
    await expect(page.locator('.premium-light')).toHaveCSS('animation-name', 'none');
    await expect(page.getByRole('region', {name: 'Premium invoice designs'}).getByRole('article')).toHaveCount(8);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const result = await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map(v => v.id)).toEqual([]);
  });
}

test('plan lighting respects app preferences and plans remain usable when the gallery is offline', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro:false,reduceMotion:true,glass:false,textSize:'larger'})));
  await page.route('**/api/v1/designs/collection', r => r.fulfill({status:503,body:''}));
  await page.goto('/#premium');
  await expect(page.getByText(/Design previews are unavailable/)).toBeVisible();
  await expect(page.locator('.plan-glass').first()).toHaveCSS('backdrop-filter', 'none');
  await expect(page.locator('.premium-light')).toHaveCSS('animation-name','none');
  for (const [width,height] of [[320,568],[667,320],[1440,900]] as const) {
    await page.setViewportSize({width,height});
    await page.getByRole('radio',{name:/Monthly/}).click();
    await expect(page.getByRole('radio',{name:/Monthly/})).toBeChecked();
    expect(await page.locator('main').evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await page.locator('.premium-plan').evaluateAll(els => els.every(el=>el.scrollWidth<=el.clientWidth))).toBe(true);
  }
});
