import {test, expect, type Page} from '@playwright/test';
import {continueSteps} from './helpers';

// Intercept the same modules both on the Vite dev server and in a production build.
const entryModule = /\/(?:main\.tsx|assets\/index-[\w-]+\.js)(?:\?.*)?$/;
const introModule = /\/(?:IntroScene\.tsx|assets\/IntroScene-[\w-]+\.js)(?:\?.*)?$/;

// The startup intro is a preference the default storage state turns off; these tests turn it on.
const withIntro = (page: Page) => page.addInitScript(() => {
  if (!sessionStorage.getItem('vayad.test.prefs')) {
    localStorage.setItem('vayad.preferences', JSON.stringify({intro: true}));
    sessionStorage.setItem('vayad.test.prefs', '1');
  }
});

for (const [width, height] of [[390, 844], [568, 320]] as const) {
  test(`startup at ${width}×${height} keeps the brand, mascot and skip action separate`, async ({page}) => {
    await withIntro(page);
    await page.setViewportSize({width, height});
    await page.goto('/#home', {waitUntil: 'domcontentloaded'});
    const intro = page.locator('.intro');
    await expect(intro.locator('.intro-mascot')).toBeVisible();
    const layout = await intro.evaluate(el => {
      document.documentElement.dataset.textSize = 'larger';
      const box = (s: string) => el.querySelector(s)!.getBoundingClientRect();
      const mascot = box('.intro-mascot'), logo = box('.boot-logo'), wordmark = box('strong');
      const track = box('.boot-track'), skip = box('button');
      return {
        singleScreen: !document.querySelector('.app-header, .bottom, .content'),
        visible: [mascot, logo, wordmark, track, skip].every(r =>
          r.width > 0 && r.height > 0 && r.top >= 0 && r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight),
        separate: mascot.bottom <= Math.min(logo.top, wordmark.top) && logo.right <= wordmark.left &&
          Math.max(logo.bottom, wordmark.bottom) <= track.top && track.bottom <= skip.top,
        centred: Math.abs(mascot.x + mascot.width / 2 - innerWidth / 2) < 1.5,
        scroll: el.scrollHeight - el.clientHeight,
      };
    });
    expect(layout).toEqual({singleScreen: true, visible: true, separate: true, centred: true, scroll: 0});
    await expect(page.getByRole('status').filter({hasText: 'Opening Vayad'})).toHaveCount(1);
    await expect(intro).toHaveCount(0, {timeout: 6000});
    await expect(page.getByRole('heading', {name: 'Home'})).toBeVisible();
    await page.reload();
    await expect(page.getByRole('heading', {name: 'Home'})).toBeVisible();
    await expect(page.locator('.intro')).toHaveCount(0);
  });
}

test('a slow app launch shows the same readable brand before and after React starts', async ({page}) => {
  await page.setViewportSize({width: 320, height: 568});
  await page.emulateMedia({reducedMotion: 'reduce'});
  let release!: () => void;
  const hold = new Promise<void>(resolve => { release = resolve; });
  await page.route(entryModule, async route => { await hold; await route.continue(); });
  let releaseApi!: () => void;
  const delayed = new Promise<void>(resolve => { releaseApi = resolve; });
  await page.route('**/api/v1/capabilities', async route => { await delayed; await route.continue(); });
  await page.goto('/', {waitUntil: 'commit'});
  const startup = page.locator('.boot');
  try {
    await expect(startup.locator('.boot-logo')).toBeInViewport({ratio: 1});
    await expect(startup.locator('.boot-logo')).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
    await expect(startup.locator('strong')).toHaveText('Vayad');
    const initial = await startup.locator('.boot-track').boundingBox();
    const ready = page.waitForRequest('**/api/v1/capabilities');
    release();
    await ready;
    await expect(startup.locator('.boot-track')).toBeInViewport({ratio: 1});
    const mounted = await startup.locator('.boot-track').boundingBox();
    expect(Math.abs(initial!.y - mounted!.y)).toBeLessThan(2);
    expect(await startup.evaluate(el => el.getAnimations({subtree:true}).length)).toBe(0);
  } finally { release(); releaseApi(); }
  await expect(page.getByRole('heading', {name: 'Home'})).toBeVisible();
});

test.describe('script-free startup', () => {
  test.use({javaScriptEnabled: false});
  test('explains the requirement in view without a perpetual loading state', async ({page}) => {
    await page.setViewportSize({width: 320, height: 568});
    await page.goto('/');
    await expect(page.locator('.boot-note')).toHaveText('Enable JavaScript to use the invoice workspace.');
    await expect(page.locator('.boot-note')).toBeInViewport({ratio: 1});
    await expect(page.locator('.boot-track')).toBeHidden();
  });
});

test('system reduced motion bypasses optional startup art', async ({page}) => {
  await withIntro(page);
  await page.emulateMedia({reducedMotion:'reduce'});
  const scenes: string[] = [];
  page.on('request', request => { if (introModule.test(request.url())) scenes.push(request.url()); });
  await page.goto('/#home');
  await expect(page.getByRole('heading', {name:'Home'})).toBeVisible();
  expect(scenes).toEqual([]);
});

test('a tap skips the intro, and Settings can turn it off', async ({page}) => {
  await withIntro(page);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/#home');
  // A tap anywhere on the intro must only skip it, never reach the next screen.
  await expect(page.locator('.intro')).toBeVisible();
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

test('the fox stays centered above the first setup heading, including with reduced motion', async ({page})=>{
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#welcome');
  const chase=page.locator('.ob-chase .fox-chase');
  await expect(chase).toBeVisible();
  for (const [width,height] of [[320,568],[390,844],[834,1194],[1440,900]] as const) {
    await page.setViewportSize({width,height});
    const layout=await chase.evaluate(async el=>{
      await document.fonts.ready;
      const stage=el.getBoundingClientRect();
      const title=document.querySelector('.ob-heading')!.getBoundingClientRect();
      return {center:Math.abs(stage.x+stage.width/2-innerWidth/2),gap:title.top-stage.bottom};
    });
    expect(layout.center,'fox centered at '+width).toBeLessThan(1.5);
    expect(layout.gap,'clear of the heading at '+width).toBeGreaterThanOrEqual(4);
  }
});

for(const online of [true,false]) test('a larger text size keeps the last business field clear of the guide on short phones '+(online?'online':'offline'), async ({page})=>{
  await page.addInitScript(value=>Object.defineProperty(navigator,'onLine',{value}),online);
  await page.setViewportSize({width:320,height:568});
  await page.goto('/#welcome');
  await expect(page.locator('.offline')).toHaveCount(online?0:1);
  await page.getByRole('radio',{name:/For a business/}).click();
  await continueSteps(page);
  await page.getByLabel('Business name').fill('Studio');
  await expect(page.locator('.logo-empty')).toHaveCSS('border-top-width','0px');
  if(!online){
    await page.evaluate(()=>{window.speechSynthesis.speak=()=>{throw new Error('No voice available');};});
    await page.getByRole('button',{name:'Read steps aloud'}).click();
    await expect(page.locator('.step-guide')).toContainText('Voice unavailable');
  }
  const stage=page.locator('.ob-stage');
  for(const size of ['large','larger']){
    await page.evaluate(async value=>{
      document.documentElement.dataset.textSize=value;
      await document.fonts.ready;
    },size);
    await expect.poll(()=>stage.evaluate(el=>el.scrollHeight-el.clientHeight),size).toBe(0);
    await expect(page.getByLabel('Category')).toBeInViewport({ratio:1});
    await expect(page.getByRole('button',{name:'Continue',exact:true})).toBeInViewport({ratio:1});
    expect(await page.evaluate(()=>document.querySelector('.ob-pair')!.getBoundingClientRect().bottom <=
      document.querySelector('.step-guide')!.getBoundingClientRect().top),size).toBe(true);
  }
});

for (const [width, height] of [[320, 568], [390, 844], [834, 1194], [1440, 900]] as const) {
  test(`every onboarding step fits one screen at ${width}×${height} with a fixed floating Continue`, async ({page}) => {
    await page.setViewportSize({width, height});
    await page.goto('/#welcome');
    const seen: Array<{y: number; h: number}> = [];
    const check = async (label: string) => {
      // A cold route may still be loading on a busy worker. Measure only the mounted step.
      await expect(page.locator('.ob-continue')).toBeVisible();
      await page.locator('.ob-stage').evaluate(async stage => {
        await Promise.all(stage.getAnimations({subtree: true})
          .filter(animation => animation.effect?.getTiming().iterations === 1)
          .map(animation => animation.finished.catch(() => undefined)));
      });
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
    await page.getByRole('button', {name: 'Use name'}).click();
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

test('the code of Home arrives while the opening animation plays', async ({page}) => {
  await withIntro(page);
  // Home may only start once the cover is there, so the request itself says whether it was.
  let covered: boolean | null = null;
  await page.route('**/features/home/Home.tsx*', async route => {
    covered ??= await page.locator('.intro').isVisible();
    await route.continue();
  });
  await page.goto('/#home', {waitUntil: 'domcontentloaded'});
  await expect(page.getByRole('heading', {name: 'Home', level: 1})).toBeVisible();
  expect(covered).toBe(true);
});

for (const input of ['tap', 'keyboard']) {
  test('startup cover accepts one '+input+' before the scene loads', async ({page}) => {
    await withIntro(page);
    let release!: () => void;
    const deferred = new Promise<void>(resolve => { release = resolve; });
    await page.route(introModule, async route => { await deferred; await route.continue(); });
    await page.goto('/#home', {waitUntil:'domcontentloaded'});
    const cover = page.getByRole('button', {name: 'Skip opening animation'});
    try {
      await expect(cover).toBeInViewport({ratio: 1});
      await expect(page.locator('.intro .boot-logo')).toBeInViewport({ratio: 1});
      await expect(page.locator('.intro-mascot, .app-header, .bottom')).toHaveCount(0);
      if (input === 'tap') await page.mouse.click(195,300);
      else await page.keyboard.press('Enter');
      await expect(cover).toHaveCount(0,{timeout:1500});
    } finally { release(); }
    await page.waitForLoadState('networkidle');
    await expect(page.locator('.intro, dialog[open]')).toHaveCount(0);
    await expect(page).toHaveURL(/#home$/);
  });
}
