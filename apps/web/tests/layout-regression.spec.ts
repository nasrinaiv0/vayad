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
    const review = page.getByRole('button', {name: 'Review', exact: true});
    await review.evaluate(el => el.scrollIntoView({block: 'end'}));
    const bounds = await review.boundingBox();
    const editor = await geometry(page);
    expect(editor.mainBottom).toBeLessThanOrEqual(editor.dockTop);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(editor.dockTop + 1);
    await expect(page.getByTestId('quote-total')).toHaveText('₱0.00');
  });
}

// Owner direction (23 December): like iOS, pages blur gradually as they pass beneath either bar. No band, no line.
const edges = (page: import('@playwright/test').Page, bar: string) => page.locator(bar).evaluate(el => {
  const edge = el.querySelector('.edge-blur')!;
  return {
    display: getComputedStyle(edge).position, background: getComputedStyle(el).backgroundColor, border: getComputedStyle(el).borderBottomWidth,
    layers: [...edge.querySelectorAll('i')].map(layer => {
      const style = getComputedStyle(layer);
      return {blur: parseFloat(style.backdropFilter.replace('blur(', '')) || 0, feathered: style.maskImage.startsWith('linear-gradient(') && style.maskImage.includes('rgba(0, 0, 0, 0)')};
    }),
    veil: Number(getComputedStyle(edge, '::after').backgroundImage.match(/[\d.]+(?=\) 84px)/)?.[0]),
    bar: el.getBoundingClientRect().toJSON() as DOMRect, edge: edge.getBoundingClientRect().toJSON() as DOMRect,
  };
});

test('pages blur gradually beneath the header and the bottom bar', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  for (const bar of ['.app-header', '.bottom']) {
    const at = await edges(page, bar);
    expect(at.background, bar).toBe('rgba(0, 0, 0, 0)');
    expect(at.border, bar).toBe('0px');
    const strengths = at.layers.map(layer => layer.blur);
    expect(strengths.length).toBeGreaterThanOrEqual(3);
    expect(strengths).toEqual([...strengths].sort((a, b) => a - b));
    expect(strengths[0]).toBeLessThan(3);
    expect(at.layers.every(layer => layer.feathered), bar).toBe(true);
    expect(at.edge.width).toBe(390);
  }
  const top = await edges(page, '.app-header'), bottom = await edges(page, '.bottom');
  expect(top.edge.bottom).toBeGreaterThan(top.bar.bottom + 12);   // it starts before the bar, softly
  // Owner direction (24 December): a light blur below, from the top of the message bar to the end of the screen.
  const composer = (await page.locator('.composer').boundingBox())!;
  expect(composer.y - bottom.edge.top).toBeGreaterThan(0);
  expect(composer.y - bottom.edge.top).toBeLessThanOrEqual(16);
  expect(bottom.edge.bottom).toBe(844);
  expect(bottom.layers.at(-1)!.blur).toBeLessThanOrEqual(6);
  expect(bottom.veil).toBeLessThanOrEqual(.1);
  expect(top.layers.at(-1)!.blur).toBeGreaterThan(12);
  // Pages really run beneath the header, and still open clear of it.
  const main = await page.locator('main').evaluate(el => ({top: el.getBoundingClientRect().top, first: el.querySelector('h1')!.getBoundingClientRect().top}));
  expect(main.top).toBeLessThan(top.bar.top + 1);
  expect(main.first).toBeGreaterThanOrEqual(top.edge.bottom - 1);

  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  await expect.poll(async () => (await edges(page, '.bottom')).layers.map(layer => layer.blur)).toEqual([0, 0, 0, 0]);
  expect((await edges(page, '.app-header')).bar.bottom).toBeLessThanOrEqual(await page.locator('main').evaluate(el => el.getBoundingClientRect().top) + 1);
});

test('iPhones get the glass although Safari cannot answer the reduced transparency question', async ({page}) => {
  // Safari drops any style wrapped in a media feature it does not know, so none may be.
  const wrapped = async () => page.evaluate(() => {
    const found: string[] = [];
    const walk = (rules: CSSRuleList) => { for (const rule of rules) {
      if (rule instanceof CSSMediaRule && /reduced-transparency: *no-preference/.test(rule.conditionText)) found.push(rule.conditionText);
      if ('cssRules' in rule && rule.cssRules instanceof CSSRuleList) walk(rule.cssRules);
    } };
    for (const sheet of document.styleSheets) walk(sheet.cssRules);
    return found;
  });
  await page.addInitScript(() => {
    const ask = window.matchMedia.bind(window);
    window.matchMedia = query => ask(query.replace(/\(prefers-reduced-transparency: reduce\)/g, 'not all'));
  });
  await page.goto('/#invoices');
  await page.locator('.row-item').first().waitFor();
  expect(await wrapped()).toEqual([]);
  await expect(page.locator('html')).toHaveAttribute('data-glass', 'on');
  expect((await edges(page, '.bottom')).layers.at(-1)!.blur).toBe(6);
  await page.goto('/#premium');
  await page.locator('.plan-comparison').waitFor();
  expect(await wrapped()).toEqual([]);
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
  const action = page.getByRole('button', {name: 'Review', exact: true});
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

test('a request for more contrast strengthens the lines and quiet text of both themes', async ({page}) => {
  await page.goto('/#home');
  const token = (name: string) => page.evaluate(n => getComputedStyle(document.documentElement).getPropertyValue(n).trim(), name);
  await page.emulateMedia({colorScheme: 'light', contrast: 'more'});
  await expect.poll(() => token('--muted')).toBe('#3a3a3a');
  await page.emulateMedia({colorScheme: 'dark', contrast: 'more'});
  await expect.poll(() => token('--muted')).toBe('#d0d0d4');
  // The same when dark was chosen in Settings on a light device.
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark'; });
  await page.emulateMedia({colorScheme: 'light', contrast: 'more'});
  await expect.poll(() => token('--hairline-strong')).toBe('rgba(255, 255, 255, .65)');
});

/** A phone's scale leaves 43.99998 for 44, which is not a smaller target. */
const pixels = (value: number) => Math.round(value * 100) / 100;

test('fingers get 44px on the period choice and the button that clears a search', async ({browser}) => {
  const page = await browser.newPage({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true});
  await page.goto('/#home');
  const height = (target: ReturnType<typeof page.locator>) => target.evaluate(el => el.getBoundingClientRect().height).then(pixels);
  expect(await height(page.locator('.period select').first())).toBeGreaterThanOrEqual(44);
  await page.goto('/#invoices');
  const search = page.getByRole('searchbox', {name: 'Search invoices'});
  await search.fill('Atlas');
  expect(await height(page.locator('.search-field .clear'))).toBeGreaterThanOrEqual(44);
  await search.clear();
  expect(await search.evaluate(el => getComputedStyle(el, '::placeholder').opacity)).toBe('1');
  await page.close();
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

test('sideways, Back and the five tabs stay on screen while the message bar waits at the end of the page', async ({page}) => {
  await page.setViewportSize({width: 667, height: 375});
  await page.goto('/#invoices');
  await page.goto('/#invoices/new');
  const back = page.getByRole('button', {name: 'Back to Invoices'});
  const tabs = page.getByRole('navigation', {name: 'Primary'}).getByRole('button');
  const composer = page.locator('.composer');
  // The page grows when the editor has loaded, so a scroll to its end has to wait for that.
  await expect(page.getByRole('button', {name: /^Review/})).toBeVisible();
  await expect(composer).not.toBeInViewport();
  for (const top of [0, 200, 9999]) {
    await page.evaluate(y => window.scrollTo(0, y), top);
    await expect(back).toBeInViewport({ratio: 1});
    await expect(tabs).toHaveCount(5);
    for (const tab of await tabs.all()) await expect(tab).toBeInViewport({ratio: 1});
  }
  await expect(composer).toBeInViewport({ratio: 1});
  const review = await page.getByRole('button', {name: /^Review/}).boundingBox();
  const bar = await composer.boundingBox();
  if (!review || !bar) throw new Error('Expected both on the page.');
  expect(review.y + review.height).toBeLessThanOrEqual(bar.y);
  // As at 400% zoom on a laptop, where pinned bars would leave no room for the page.
  await page.setViewportSize({width: 400, height: 300});
  await page.evaluate(() => window.scrollTo(0, 200));
  await expect(back).not.toBeInViewport();
});

test('the active dock pill is flat frost without a graphics chip and solid without transparency', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'no-preference'}]});
  await page.goto('/#invoices');
  const pill = () => page.locator('.dock-pill').evaluate(el => {
    const style = getComputedStyle(el);
    return {colour: style.backgroundColor, rim: style.boxShadow, image: style.backgroundImage};
  });
  await expect.poll(async () => (await pill()).colour).toMatch(/0\.8\)$/);
  expect(await pill()).toMatchObject({rim: 'none', image: 'none'});
  await cdp.send('Emulation.setEmulatedMedia', {features: [{name: 'prefers-reduced-transparency', value: 'reduce'}]});
  // The page answers the media change event, one frame after the browser reports the new setting.
  await expect.poll(pill).toEqual({colour: expect.not.stringMatching(/0\.8\)$/), rim: 'none', image: 'none'});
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
  expect(desktop.body).toBeLessThanOrEqual(15);
  for (const sample of [narrow, phone, landscape, desktop]) {
    expect(sample.body).toBeGreaterThanOrEqual(13);
    expect(Number(Math.min(sample.action, sample.dock).toFixed(4))).toBeGreaterThanOrEqual(44);
  }
  await page.evaluate(() => { document.documentElement.dataset.textSize = 'larger'; });
  expect((await measure(320, 700)).body).toBeGreaterThan(desktop.body);
});
