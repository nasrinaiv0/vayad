import {expect, test} from '@playwright/test';
import type {components} from '../src/schema';

test('standard and premium estimates paginate without printing editor controls', async ({page}) => {
  const result = await page.request.post('/api/v1/designs/generate', {data: {
    use: 'business', category: 'consulting', style: 'classic', palette_hint: [], count: 1,
  }});
  expect(result.ok()).toBe(true);
  const designs: components['schemas']['DesignSet'] = await result.json();
  expect(designs.source).toBe('built_in');
  const design = designs.designs[0]!;
  const lines = Array.from({length: 50}, (_, index) => ({
    description: `Fictional line ${index + 1} with a long explanation about the example service completed for this appointment`,
    quantity: '1', unit: 'hr', unit_price: '25.00', discount_percent: '0', tax_percent: '0',
  }));
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), demo_fixtures: false}});
  });
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(draft => localStorage.setItem('vayad.draft.guest', JSON.stringify(draft)), {
    currency: 'USD', clientName: 'Fictional Client', issueDate: '2026-12-07', termsDays: 30, notes: 'Final fictional note', lines,
  });
  await page.goto('/#invoices/new');
  for (const template of ['standard', 'premium'] as const) {
    if (template === 'premium') {
      await page.evaluate(profile => localStorage.setItem('vayad.profile.guest', JSON.stringify(profile)),
        {use: 'business', name: 'Fictional Studio', category: 'consulting', design});
      await page.reload();
    }
    await expect(page.getByTestId('quote-total')).toHaveText('$1,250.00');
    await page.emulateMedia({media: 'print'});
    const paper = page.locator(template === 'premium' ? '.editor-preview article.pi' : '.editor-preview article.paper');
    await expect(paper).toBeVisible();
    await expect(paper.getByRole('row')).toHaveCount(51);
    await expect(paper.getByText('Final fictional note')).toBeVisible();
    await expect(page.getByRole('button', {name: 'Review & finalize'})).toBeHidden();
    const pdf = await page.pdf({format: 'A4', printBackground: true});
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0).toBeGreaterThan(1);
    await page.emulateMedia({media: 'screen'});
  }
});
