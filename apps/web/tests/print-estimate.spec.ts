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
    quantity: '1', unit: 'hr', unit_price: index === 0 ? '112.00' : index === 1 ? '100.00' : '25.00',
    discount_percent: '0', tax_percent: index < 2 ? '12' : '0', tax_inclusive: index === 0,
  }));
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    // The premium estimate is the entitled path: simulate a plan that includes premium designs.
    await route.fulfill({response, json: {...await response.json(), demo_fixtures: false, premium_designs: true}});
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
    await expect(page.getByTestId('quote-total')).toHaveText('$1,424.00');
    await expect(page.getByText('Subtotal before tax', {exact: true}).first()).toBeVisible();
    await page.emulateMedia({media: 'print'});
    const paper = page.locator(template === 'premium' ? '.editor-preview article.pi' : '.editor-preview article.paper');
    await expect(paper).toBeVisible();
    await expect(paper.getByRole('row')).toHaveCount(51);
    await expect(paper.getByText('Final fictional note')).toBeVisible();
    await expect(paper.getByText(/Net 30 days/)).toBeVisible();
    await expect(paper.getByText('Subtotal before tax', {exact: true})).toBeVisible();
    // A premium page prints amounts exactly as its PDF does, whatever number style the app uses.
    const currency = template === 'premium' ? 'USD ' : '$';
    await expect(paper.getByText(currency + '1,400.00', {exact: true})).toBeVisible();
    await expect(paper.getByText('Tax (included where marked)', {exact: true})).toBeVisible();
    await expect(paper.getByText(currency + '24.00', {exact: true})).toBeVisible();
    await expect(paper.getByText(template === 'premium' ? /12% tax included/ : /price includes tax/i)).toBeVisible();
    await expect(paper.getByRole('heading', {name: 'Invoice', exact: true})).toBeVisible();
    await expect(paper.getByText('Total due', {exact: true})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Review', exact: true})).toBeHidden();
    const pdf = await page.pdf({format: 'A4', printBackground: true});
    expect(pdf.toString('latin1').match(/\/Type \/Page\b/g)?.length ?? 0).toBeGreaterThan(1);
    await page.emulateMedia({media: 'screen'});
  }
});
