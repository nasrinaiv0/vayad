import {test, expect, type Page} from '@playwright/test';
import {continueSteps} from './helpers';

// The startup intro is a preference the default storage state turns off; these tests turn it on.
const withIntro = (page: Page) => page.addInitScript(() => {
  if (!sessionStorage.getItem('vayad.test.prefs')) {
    localStorage.setItem('vayad.preferences', JSON.stringify({intro: true}));
    sessionStorage.setItem('vayad.test.prefs', '1');
  }
});

test('the startup intro centres Aries on the Vayad logo and pops in every channel, then hands off', async ({page}) => {
  await withIntro(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  const intro = page.locator('.intro');
  await expect(intro).toBeVisible();
  await expect(page.getByRole('status').filter({hasText: 'Opening Vayad'})).toHaveCount(1);
  await expect(intro.locator('.intro-ring')).toHaveCount(0);
  await expect(intro.locator('.intro-chip svg')).toHaveCount(10);
  const centre = await intro.evaluate(el => {
    const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
    const hero = box('.intro-hero'), logo = box('.intro-logo'), mascot = box('.intro-mascot');
    return {hero: hero.x + hero.width / 2, logo: logo.x + logo.width / 2, mascot: mascot.x + mascot.width / 2};
  });
  expect(Math.abs(centre.logo - centre.hero)).toBeLessThan(1.5);
  expect(Math.abs(centre.mascot - centre.hero)).toBeLessThan(1.5);
  await expect(intro).toHaveCount(0, {timeout: 6000});
  // Once per session: a reload goes straight to the app.
  await page.reload();
  await expect(page.locator('.intro')).toHaveCount(0);
});

test('a tap skips the intro, and Settings can turn it off', async ({page}) => {
  await withIntro(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  // Tap where a Home control sits underneath: it must only skip the intro, never reach the app.
  await page.mouse.click(195, 300);
  await expect(page.locator('.intro')).toHaveCount(0, {timeout: 1500});
  await expect(page).toHaveURL(/#home$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goto('/#settings/motion');
  const toggle = page.getByRole('switch', {name: 'Startup animation'});
  await expect(toggle).toBeChecked();
  await toggle.click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole('switch', {name: 'Sound effects'})).toBeVisible();
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(page.locator('.intro')).toHaveCount(0);
});

for (const [width, height] of [[320, 568], [390, 844], [834, 1194], [1440, 900]] as const) {
  test(`every onboarding step fits one screen at ${width}×${height} with a fixed floating Continue`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.goto('/#welcome');
    const seen: Array<{y: number; h: number}> = [];
    const check = async (label: string) => {
      await page.waitForTimeout(450); // let the step's entrance settle
      const m = await page.evaluate(() => {
        const stage = document.querySelector('.ob-stage')!;
        const button = document.querySelector('.ob-continue')!.getBoundingClientRect();
        return {overflow: stage.scrollHeight - stage.clientHeight, page: document.documentElement.scrollHeight - innerHeight, y: Math.round(button.y), h: Math.round(button.height), bottom: Math.round(innerHeight - button.bottom)};
      });
      expect(m.overflow, `${label}: no vertical scrolling`).toBeLessThanOrEqual(0);
      expect(m.page, `${label}: page does not scroll`).toBeLessThanOrEqual(0);
      expect(m.h, `${label}: Continue stays a fixed size`).toBeGreaterThanOrEqual(48);
      expect(m.bottom, `${label}: Continue floats above the bottom edge`).toBeGreaterThanOrEqual(12);
      seen.push({y: m.y, h: m.h});
    };
    await check('use');
    await page.getByRole('radio', {name: /For a business/}).click();
    await continueSteps(page);
    await page.getByLabel('Business name').fill('Altavera Consulting Group');
    await check('identity');
    for (const label of ['contact', 'details', 'payment']) { await continueSteps(page); await check(label); }
    await continueSteps(page); await check('clients');
    await page.getByRole('button', {name: 'Choose later'}).click();
    await page.getByRole('radiogroup', {name: 'Invoice designs'}).waitFor();
    await check('design');
    await page.getByRole('button', {name: 'Use this design'}).click();
    await expect(page.getByRole('heading', {name: "You're all set!"})).toBeVisible();
    await check('done');
    expect(new Set(seen.map(s => `${s.y}:${s.h}`)).size, 'Continue never moves between steps').toBe(1);
  });
}

test('Aries renders once wherever it appears (no duplicate still image under the animation)', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#welcome');
  const hero = page.locator('.ob-hero .aries');
  await expect(hero).toHaveCount(1);
  await page.waitForTimeout(1200);
  const visible = await hero.evaluate(el => [...el.querySelectorAll('img, canvas')].filter(n => getComputedStyle(n).display !== 'none').length);
  expect(visible).toBe(1);
});

for (const input of ['tap', 'keyboard']) {
  test('startup cover accepts one '+input+' before the scene loads', async ({page}) => {
    await withIntro(page);
    let release!: () => void;
    const deferred = new Promise<void>(resolve => { release = resolve; });
    await page.route('**/IntroScene.tsx*', async route => { await deferred; await route.continue(); });
    await page.goto('/#home', {waitUntil:'domcontentloaded'});
    const cover = page.locator('.intro-cover');
    try {
      await expect(cover).toBeVisible();
      if (input === 'tap') await page.mouse.click(195,300);
      else await page.keyboard.press('Enter');
      await expect(cover).toHaveCount(0,{timeout:1500});
    } finally { release(); }
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.intro, .intro-cover, dialog[open]')).toHaveCount(0);
    await expect(page).toHaveURL(/#home$/);
  });
}
