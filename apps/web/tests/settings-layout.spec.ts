import {expect, test} from '@playwright/test';

test.beforeEach(async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({textSize: 'larger', intro: false})));
});

test('settings and policy links stay below the back button, including in landscape', async ({page}) => {
  await page.setViewportSize({width: 320, height: 568});
  await page.goto('/#settings');
  await page.getByRole('button', {name: 'Help', exact: true}).click();
  const body = page.locator('.settings-scroll');
  await expect(page.locator('#settings-help-about')).toBeInViewport();
  await expect(page.getByRole('button', {name: 'Privacy Policy'})).toBeVisible();
  await page.getByRole('button', {name: 'Privacy Policy'}).click();
  await page.setViewportSize({width: 640, height: 320});
  const contents = page.locator('.policy-index summary');
  await contents.click();
  await page.locator('.policy-index button').nth(1).click();
  const heading = page.locator('.policy-reader section h2').nth(1);
  await expect(heading).toBeFocused();
  await expect(heading).toBeInViewport({ratio: 1});
  const position = await body.evaluate(el => {
    const bar = document.querySelector('.back-header')!.getBoundingClientRect();
    return {scroll: el.scrollTop, gap: document.activeElement!.getBoundingClientRect().top - bar.bottom, overflow: el.scrollWidth - el.clientWidth};
  });
  expect(position.scroll).toBeGreaterThan(0);
  expect(position.gap).toBeGreaterThanOrEqual(0);
  expect(position.overflow).toBe(0);
  await page.getByRole('button', {name: 'Back to contents'}).click();
  await expect(contents).toBeFocused();
  await expect(contents).toBeInViewport({ratio: 1});
});

test('expanded text keeps settings choices, automation scenarios and outcomes readable at 320px', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  for (const route of ['settings/range', 'settings/terms', 'settings/automation', 'automation']) {
    await page.goto('/#' + route);
    const content = page.locator('main');
    await content.locator('.segmented button:visible').first().waitFor();
    if (route.endsWith('automation')) await content.locator('.sim-list li:visible').first().waitFor();
    await page.evaluate(() => document.fonts.ready);
    const problems = await content.evaluate(el => [el, ...el.querySelectorAll<HTMLElement>(
      '.settings-scroll, .segmented button, .field-row, .clause, .sim-list li, .sim-list .row-main > *, .flow-node, .flow-node strong'
    )].filter(node => node.clientWidth > 0 && node.scrollWidth > node.clientWidth + 1)
      .map(node => node.className + ' ' + node.textContent?.slice(0, 45)));
    expect(problems, route).toEqual([]);
  }
});
