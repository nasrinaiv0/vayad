import {expect, test, type Page} from '@playwright/test';

// Owner direction (14 December): the 30-template catalog is retired. Templates shows the free standard
// invoice and every premium design; only a plan that includes them can apply one.
async function collectionSize(page: Page): Promise<number> {
  const body: {designs: unknown[]} = await (await page.request.get('/api/v1/designs/collection')).json();
  return body.designs.length;
}

async function premiumPlan(page: Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...(await response.json()), premium_designs: true}});
  });
}

test('Templates shows the standard invoice and every premium design, locked without a plan', async ({page}) => {
  const size = await collectionSize(page);
  await page.goto('/#templates');
  const grid = page.getByRole('list', {name: 'Invoice designs'});
  await expect(grid.getByRole('listitem')).toHaveCount(size + 1);
  await expect(grid.getByRole('button', {name: /^Standard\s*Included$/})).toBeVisible();
  await expect(grid.getByRole('button', {name: /Premium\W*locked$/})).toHaveCount(size);
  await expect(page.getByText('Every design, with Premium.')).toBeVisible();
  await expect(page.locator('.catalog, [data-template]')).toHaveCount(0);

  await grid.getByRole('button', {name: /Premium\W*locked$/}).first().click();
  const preview = page.getByRole('dialog');
  await expect(preview).toContainText('Premium design · unlocks with a plan');
  await preview.getByRole('button', {name: 'Unlock with Premium'}).click();
  await expect(page).toHaveURL(/#premium$/);
});

test('the standard design is free and starts an invoice', async ({page}) => {
  await page.goto('/#templates');
  await page.getByRole('list', {name: 'Invoice designs'}).getByRole('button', {name: /^Standard/}).click();
  const preview = page.getByRole('dialog', {name: 'Standard'});
  await expect(preview).toContainText('Included with every account');
  await preview.getByRole('button', {name: 'Create an invoice'}).click();
  await expect(page).toHaveURL(/#invoices\/new$/);
});

test('a plan that includes premium designs unlocks them', async ({page}) => {
  await premiumPlan(page);
  await page.goto('/#templates');
  const grid = page.getByRole('list', {name: 'Invoice designs'});
  await expect(grid.getByRole('button', {name: /Premium$/}).first()).toBeVisible();
  await expect(grid.getByRole('button', {name: /locked$/})).toHaveCount(0);
  await expect(page.getByText('Every design, with Premium.')).toHaveCount(0);
  await grid.getByRole('button', {name: /Premium$/}).first().click();
  const preview = page.getByRole('dialog');
  await expect(preview).toContainText('Included in your plan');
  // A design belongs to the business profile; a guest without one is taken to set it up.
  await preview.getByRole('button', {name: 'Use for my invoices'}).click();
  await expect(page).toHaveURL(/#welcome$/);
});

test('a failed design load is explained and can be retried', async ({page}) => {
  let fail = true;
  await page.route('**/api/v1/designs/collection', route => fail ? route.fulfill({status: 503, body: '{}'}) : route.fallback());
  await page.goto('/#templates');
  await expect(page.getByText('Designs couldn’t load.')).toBeVisible();
  fail = false;
  await page.getByRole('button', {name: /Retry|Try again/}).click();
  await expect(page.getByRole('list', {name: 'Invoice designs'}).getByRole('listitem').nth(1)).toBeVisible();
});

for (const width of [320, 390, 834, 1440]) {
  for (const theme of ['light', 'dark'] as const) {
    test(`designs fit without sideways scrolling at ${width} ${theme}`, async ({page}) => {
      await page.emulateMedia({colorScheme: theme});
      await page.setViewportSize({width, height: 900});
      await page.goto('/#templates');
      const grid = page.getByRole('list', {name: 'Invoice designs'});
      await expect(grid.getByRole('listitem').nth(1)).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      const tiles = await grid.locator('.design-frame').evaluateAll(frames => frames.map(f => f.getBoundingClientRect().width));
      expect(Math.min(...tiles)).toBeGreaterThan(120);
    });
  }
}

test('only locked previews are gray and every premium thumbnail carries a glowing gold crown',async ({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.setViewportSize({width:390,height:844});
  const count=await collectionSize(page);
  await page.goto('/#templates');
  const grid=page.locator('.designs-grid');
  await expect(grid.locator('.premium-seal svg')).toHaveCount(count);
  const locked=grid.locator('[data-locked=true] .design-frame > .pi');
  await expect(locked).toHaveCount(count);
  expect(await locked.evaluateAll(items=>items.every(el=>getComputedStyle(el).filter.includes('grayscale(1)')))).toBe(true);
  await expect(grid.locator('.is-standard > .paper')).toHaveCSS('filter','none');
  const seal=grid.locator('.premium-seal').first();
  await expect(seal).not.toHaveCSS('box-shadow','none');
  await expect(seal).toHaveCSS('animation-name','none');
  await grid.getByRole('button',{name:/Premium\W*locked$/}).first().click();
  await expect(page.getByRole('dialog').locator('.pi')).toHaveCSS('filter',/grayscale/);
  await expect(page.getByRole('button',{name:'Use for my invoices'})).toHaveCount(0);
  await premiumPlan(page);
  await page.reload();
  await expect(grid.locator('.premium-seal')).toHaveCount(count);
  await expect(grid.locator('.design-frame > .pi').first()).toHaveCSS('filter','none');
  await expect(grid.locator('[data-locked=true]')).toHaveCount(0);
});
