import {test, expect} from '@playwright/test';

// While data loads, every screen shows a layout-matched skeleton with one status label, never a
// bare "Loading…"/"Checking…" line or an empty screen.
for (const [route, label] of [
  ['#home', 'Loading your overview'],
  ['#invoices', 'Loading invoices'],
  ['#clients', 'Loading clients'],
  ['#templates', 'Loading templates'],
  ['#settings/connected', 'Checking provider availability'],
  ['#settings/status', 'Checking service status'],
] as const) {
  test(`${route} shows a skeleton while it loads`, async ({page}) => {
    await page.route('**/api/v1/**', async r => { await new Promise(res => setTimeout(res, 3000)); await r.continue().catch(() => undefined); });
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/' + route);
    const region = page.getByRole('status').filter({hasText: label});
    await expect(region).toHaveCount(1);
    await expect(region).toHaveAttribute('aria-busy', 'true');
    expect(await region.locator('.bone').count()).toBeGreaterThan(3);
    if (route === '#home') {
      const gaps = await region.locator('.skel-total .bone').evaluateAll(bones => bones.slice(1).map((bone, i) =>
        bone.getBoundingClientRect().top - bones[i]!.getBoundingClientRect().bottom));
      expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
    }
    await expect(page.locator('p[role="status"]').filter({hasText: /^(Loading|Checking)/})).toHaveCount(0);
  });
}
