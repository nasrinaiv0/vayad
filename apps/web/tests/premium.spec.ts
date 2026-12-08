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
  await expect(plans.getByRole('radio', {name: /Annual/})).toHaveAttribute('aria-checked', 'true');
  await plans.getByRole('radio', {name: /Monthly/}).click();
  await expect(plans.getByRole('radio', {name: /Monthly/})).toHaveAttribute('aria-checked', 'true');
  await expect(page.getByRole('button', {name: 'Subscriptions open soon'})).toBeDisabled();
  // The gallery renders the real built-in premium collection with fictional sample content.
  const gallery = page.getByRole('region', {name: 'Premium invoice designs'});
  await expect(gallery.getByRole('article')).toHaveCount(8);
  await expect(gallery.getByRole('article', {name: 'Imperial Navy invoice design, sample'})).toBeVisible();
  await expect(gallery).toContainText('Previews use a fictional business.');
  await expect(page.getByRole('switch', {name: 'Free trial reminder'})).toBeDisabled();
  await expect(page.getByText('No payment is taken.', {exact: false})).toBeVisible();
  // No invented social proof.
  await expect(page.locator('body')).not.toContainText(/★|\bstars?\b|\brated\b|customer reviews|best .*app/i);
  await page.getByRole('button', {name: 'Close'}).click();
  await expect(page).toHaveURL(/#settings\/plan$/);
});

// Contrast is judged at rest: with reduced motion the entrance fade and the masked chip marquee are static.
for (const theme of ['light', 'dark'] as const) {
  test(`premium is accessible and fits a 320 px phone (${theme})`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width: 320, height: 700});
    await page.addInitScript(value => localStorage.setItem('vayad.appearance', value), theme);
    await page.goto('/#premium');
    await expect(page.getByRole('button', {name: 'Subscriptions open soon'})).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    // The hero backdrop is decorative (aria-hidden, inert) miniatures whose 2 px text axe cannot judge; the
    // same designs pass colour contrast at full size, and the gallery below is checked here.
    const result = await new AxeBuilder({page}).exclude('.premium-backdrop').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(result.violations.map(v => v.id)).toEqual([]);
  });
}
