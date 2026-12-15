import {test, expect} from '@playwright/test';
import {editLine, noHorizontalOverflow} from './helpers';

// With liquid glass, pages scroll beneath the floating bar and reserve its height as bottom padding.
// The promise is unchanged: the area content rests in ends above the bar, so nothing stays covered.
const geometry = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const main = document.querySelector('main')!;
  return {
    mainBottom: main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom),
    dockTop: document.querySelector('.bottom')!.getBoundingClientRect().top,
  };
});

for (const width of [320, 390]) {
  test(`content and the last action stay above the dock at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 844});
    await page.goto('/');
    await page.getByRole('article', {name: 'Total collected'}).waitFor();
    const home = await geometry(page);
    expect(home.mainBottom).toBeLessThanOrEqual(home.dockTop);
    await page.getByRole('button', {name: 'New invoice'}).first().click();
    const review = page.getByRole('button', {name: 'Review & finalize'});
    await review.evaluate(el => el.scrollIntoView({block: 'end'}));
    const bounds = await review.boundingBox();
    const editor = await geometry(page);
    expect(editor.mainBottom).toBeLessThanOrEqual(editor.dockTop);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(editor.dockTop + 1);
    await expect(page.getByTestId('quote-total')).toHaveText('₱0.00');
  });
}

test('the separate dock uses progressive frost and respects reduced transparency', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#settings');
  const dock = page.locator('.bottom');
  // Progressive frost (owner reference): a light blur fading in above the composer, then a heavier one
  // behind the dock. Both start feathered, so the bar has no visible top edge or line.
  const frost = () => dock.evaluate(el => (['::before', '::after'] as const).map(part => {
    const style = getComputedStyle(el, part);
    return {filter: style.backdropFilter, mask: style.maskImage};
  }));
  expect(await frost()).toEqual([
    {filter: 'blur(8px) saturate(1.5)', mask: expect.stringMatching(/^linear-gradient\(rgba\(0, 0, 0, 0\)/)},
    {filter: 'blur(22px) saturate(1.4)', mask: expect.stringMatching(/^linear-gradient\(rgba\(0, 0, 0, 0\)/)},
  ]);
  const reach = await dock.evaluate(el => ({frostTop: el.getBoundingClientRect().top + parseFloat(getComputedStyle(el, '::before').top),
    composerTop: el.querySelector('.composer')!.getBoundingClientRect().top}));
  expect(reach.frostTop).toBeLessThan(reach.composerTop - 24); // the frost covers the composer row too
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  expect(await frost()).toEqual([{filter: 'none', mask: 'none'}, {filter: 'none', mask: 'none'}]);
});

test('skip link is hidden after pointer navigation and usable by keyboard', async ({page}) => {
  await page.setViewportSize({width: 320, height: 844});
  await page.goto('/');
  const skip = page.getByRole('link', {name: 'Skip to content'});
  await page.getByRole('navigation', {name: 'Primary'}).getByRole('button', {name: 'Invoices'}).click();
  await expect(page.locator('main')).toBeFocused();
  expect(await skip.evaluate(el => getComputedStyle(el).clipPath)).not.toBe('none');
  await page.goto('/?fresh=1');
  await page.getByText('Total collected').first().waitFor();
  await page.keyboard.press('Tab');
  await expect(skip).toBeFocused();
  expect(await skip.evaluate(el => getComputedStyle(el).clipPath)).toBe('none');
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
});

test('compact portrait keeps 44px targets, readable dock text and no motion under reduced motion', async ({page}) => {
  await page.setViewportSize({width: 320, height: 844});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#invoices/new');
  const action = page.getByRole('button', {name: 'Review & finalize'});
  await expect(action).toBeVisible();
  const layout = await action.evaluate(el => ({button: el.getBoundingClientRect().toJSON(), transition: getComputedStyle(el).transitionDuration}));
  expect(layout.button.height).toBeGreaterThanOrEqual(44);
  expect(layout.transition).toBe('0s');
  const targets = await page.getByRole('navigation', {name: 'Primary'}).getByRole('button').evaluateAll(els => els.map(el => ({
    w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height, font: parseFloat(getComputedStyle(el).fontSize)})));
  expect(targets.every(t => t.w >= 44 && t.h >= 44 && t.font >= 12)).toBe(true);
  const header = await page.getByRole('banner').getByRole('button').evaluateAll(els => els.map(el => el.getBoundingClientRect().height));
  expect(header.every(h => h >= 44)).toBe(true);
});

test('short landscape allows all fields and navigation to be reached', async ({page}) => {
  await page.setViewportSize({width: 667, height: 375});
  await page.goto('/#invoices/new');
  await editLine(page, 1, {quantity: '2', unit_price: '0.25'});
  await expect(page.getByTestId('quote-total')).toHaveText('₱0.50');
  await page.getByRole('button', {name: 'Home', exact: true}).click();
  await expect(page.getByText('Total collected').first()).toBeVisible();
  expect(await noHorizontalOverflow(page)).toBeTruthy();
});

test('the active dock pill is a rimless lens and turns solid without transparency', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#invoices');
  const pill = () => page.locator('.dock-pill').evaluate(el => {
    const style = getComputedStyle(el);
    return {filter: style.backdropFilter, colour: style.backgroundColor, rim: style.boxShadow, image: style.backgroundImage};
  });
  // Chromium bends the backdrop through the edge lens (no blur); about a fifth of the pill is see-through.
  await expect(page.locator('html')).toHaveAttribute('data-lens', 'on');
  await expect.poll(async () => (await pill()).filter).toMatch(/^url\("#lens[^"]+"\) saturate\(1\.3\)$/);
  const glass = await pill();
  expect(glass.colour).toMatch(/0\.8\)$/);
  expect(glass.rim).toBe('none');
  expect(glass.image).toBe('none'); // flat fill, no gradient (owner)
  const lensOf = (selector: string) => page.locator(selector).evaluate(el => {
    const f = document.getElementById(/#([^")]+)/.exec(getComputedStyle(el).backdropFilter)![1]!)!;
    return {image: f.querySelector('feImage')!.getAttribute('href') ?? '', channels: f.querySelectorAll('feDisplacementMap').length};
  });
  const lens = await lensOf('.dock-pill');
  // The whole nav is a second, rimless and gradient-free lens behind the icons (owner: radius 30, no blur).
  const bar = await page.locator('.dock-glass').evaluate(el => {
    const style = getComputedStyle(el);
    return {filter: style.backdropFilter, image: style.backgroundImage, rim: style.boxShadow, border: style.borderTopWidth, radius: style.borderTopLeftRadius};
  });
  expect(bar).toEqual({filter: expect.stringMatching(/^url\("#lens[^"]+"\) saturate\(1\.3\)$/), image: 'none', rim: 'none', border: '0px', radius: '30px'});
  expect((await lensOf('.dock-glass')).channels).toBe(3);
  // A blob: edge map (allowed by the production CSP) and three displacement passes for dispersion.
  expect(lens.image).toMatch(/^blob:/);
  expect(lens.channels).toBe(3);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  expect(await pill()).toEqual({filter: 'none', colour: expect.not.stringMatching(/0\.8\)$/), rim: 'none', image: 'none'});
  await expect(page.locator('.dock-glass')).toBeHidden(); // solid bar: no glass layer
});

test('the composer and quick actions reserve space without covering invoices', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  await page.goto('/#invoices');
  const create = page.getByRole('button', {name: 'Create', exact: true});
  await page.locator('#composer-input').fill('Please create an invoice '.repeat(12));
  await create.click();
  const menu = page.getByRole('menu', {name: 'Create'});
  await expect(menu).toBeInViewport({ratio: 1});
  const expanded = await geometry(page);
  expect(expanded.mainBottom).toBeLessThanOrEqual(expanded.dockTop);
  expect(expanded.dockTop).toBeGreaterThan(140);
  await page.keyboard.press('Escape');
  await page.locator('#composer-input').clear();
  await page.getByRole('button', {name: 'More actions for INV-0047'}).click();
  const row = page.locator('.row-item').filter({hasText:'INV-0047'});
  const actions = row.getByRole('menu');
  await expect(actions).toBeVisible();
  const end = await row.locator('.row').evaluate(el => el.getBoundingClientRect().bottom);
  expect((await actions.boundingBox())!.y).toBeGreaterThanOrEqual(end - 1);
  expect(await noHorizontalOverflow(page)).toBeTruthy();
});

test('large text at phone width keeps titles, controls, client balances and status choices separate', async ({browser}) => {
  const page = await browser.newPage({viewport: {width: 320, height: 568}, hasTouch: true, isMobile: true, reducedMotion: 'reduce'});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: false, textSize: 'larger'})));
  for (const [hash, ready] of [['invoices', '.invoices .row-end'], ['clients', '.money-pair'], ['clients/atlas', '.tab-panel .row-end'], ['home', '.home .page-action button']] as const) {
    await page.goto('/#' + hash);
    await page.locator(ready).first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const issues = await page.evaluate(() => {
      const main = document.querySelector('main')!;
      const problems: string[] = [];
      if (main.scrollWidth > main.clientWidth || document.documentElement.scrollWidth > innerWidth) problems.push('horizontal overflow');
      for (const el of main.querySelectorAll('.page-title, .page-action, .kpi-value, .invoice-filters, .segmented button, .invoice-results, .row-end')) {
        if (el.scrollWidth > el.clientWidth + 1) problems.push(el.className);
      }
      const heading = main.querySelector('h1')?.getBoundingClientRect();
      const action = main.querySelector('.page-action button')?.getBoundingClientRect();
      if (heading && action?.width && heading.bottom > action.top && action.bottom > heading.top && heading.right > action.left && action.right > heading.left) problems.push('header collision');
      return problems;
    });
    expect(issues, hash).toEqual([]);
  }
  await page.close();
});

test('typography scales with the shorter side without shrinking touch targets or overriding large text', async ({page}) => {
  await page.goto('/#home');
  const title = page.getByRole('heading', {name: 'Home', exact: true});
  await expect(page.getByRole('button', {name: 'New invoice', exact: true})).toBeVisible();
  const measure = async (width: number, height: number) => {
    await page.setViewportSize({width, height});
    return title.evaluate(el => ({
      heading: parseFloat(getComputedStyle(el).fontSize),
      body: parseFloat(getComputedStyle(document.body).fontSize),
      // Layout height: the entrance animation's transform can report a sub-pixel box for a moment.
      action: (document.querySelector('.home .page-action .button') as HTMLElement).offsetHeight,
      dock: (document.querySelector('.dock button') as HTMLElement).offsetHeight,
    }));
  };
  const narrow = await measure(320, 700);
  const phone = await measure(390, 844);
  const landscape = await measure(844, 320);
  const desktop = await measure(1440, 1024);
  expect(narrow.heading).toBeLessThan(phone.heading);
  expect(landscape.heading).toBeLessThan(phone.heading);
  expect(phone.heading).toBeLessThan(desktop.heading);
  expect(narrow.body).toBeLessThan(phone.body);
  expect(phone.body).toBeLessThan(desktop.body);
  expect(desktop.body).toBeLessThan(15);
  for (const sample of [narrow, phone, landscape, desktop]) {
    expect(sample.body).toBeGreaterThanOrEqual(13);
    expect(Number(Math.min(sample.action, sample.dock).toFixed(4))).toBeGreaterThanOrEqual(44);
  }
  await page.evaluate(() => { document.documentElement.dataset.textSize = 'larger'; });
  expect((await measure(320, 700)).body).toBeGreaterThan(desktop.body);
});
