import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {EXAMPLE, PLAN, PLAN_STOPS, SCENES} from '../src/features/film/scenes';
import {parseRequest} from '../src/features/chat/proposal';

// The other suites switch the startup animation off. These start as a brand-new device.
test.use({storageState: {cookies: [], origins: []}});

// Port 4174 is the build with sign-in and no sample workspace, so it opens on the public page like the live site.
const PUBLIC = 'http://127.0.0.1:4174/';
const film = (page: Page) => page.getByRole('region', {name: 'Introduction to Vayad'});
const welcome = (page: Page) => page.getByRole('heading', {name: /Invoicing, minus the fuss/});
const title = (page: Page, name: string) => film(page).getByRole('heading', {name});
/** Hold the film still, so a slow test machine can't run past the scene being checked. */
const hold = (page: Page) => page.getByRole('button', {name: 'Pause'}).click();
const next = (page: Page) => page.getByRole('button', {name: 'Next'}).click();
/** Stops every movement at one moment of the scene, so a test never depends on how fast the machine is. */
const freeze = (page: Page, seconds: number) => film(page).evaluate((el, at) => {
  for (const motion of el.getAnimations({subtree: true})) { motion.pause(); motion.currentTime = at * 1000; }
}, seconds);

test('a first visit plays the film once, and it ends on the welcome page by itself', async ({page}) => {
  test.setTimeout(75_000);
  await page.goto(PUBLIC);
  for (const scene of SCENES) await expect(title(page, scene.title)).toBeVisible({timeout: 15_000});
  await expect(welcome(page)).toBeVisible({timeout: 15_000});
  await expect(film(page)).toHaveCount(0);
  await page.reload();
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
});

test('the example in the film is what Vayad really makes from that message', () => {
  expect(parseRequest(EXAMPLE.message, [])).toMatchObject({kind: 'draft', client: EXAMPLE.client, description: EXAMPLE.item, quantity: '3', unit: 'session', unitPrice: '4500'});
  expect([EXAMPLE.detail, EXAMPLE.total]).toEqual(['3 sessions × 4,500.00', '13,500.00']);
});

test('Skip goes straight to the welcome page and is remembered', async ({page}) => {
  await page.goto(PUBLIC);
  await page.getByRole('button', {name: 'Skip'}).click();
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Sign in'})).toBeEnabled();
  await page.reload();
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
});

test('Next, the arrow keys, a tap and a swipe move between scenes, and Escape leaves', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(PUBLIC);
  await hold(page);
  await page.getByRole('button', {name: 'Next'}).click();
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await page.mouse.click(300, 300);
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await page.mouse.click(40, 300);
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await page.mouse.move(300, 320); await page.mouse.down(); await page.mouse.move(120, 325, {steps: 4}); await page.mouse.up();
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(welcome(page)).toBeVisible();
});

test('Pause holds the scene and Play carries on', async ({page}) => {
  await page.goto(PUBLIC);
  await hold(page);
  await page.waitForTimeout(SCENES[0].seconds * 1000 + 800);
  await expect(title(page, SCENES[0].title)).toBeVisible();
  await page.getByRole('button', {name: 'Play'}).click();
  await expect(title(page, SCENES[1].title)).toBeVisible({timeout: 10_000});
});

test('someone who steps through a paused film sees each scene finished', async ({page}) => {
  await page.goto(PUBLIC);
  await hold(page);
  for (const scene of SCENES.slice(1)) {
    await next(page);
    await expect(title(page, scene.title)).toHaveCSS('opacity', '1');
    // The outermost parts of the scene, and everything they contain, are really there.
    const faded = () => film(page).evaluate(el => el.getAnimations({subtree: true}).filter(motion => motion.playState === 'paused').length);
    expect(await faded(), scene.id).toBe(0);
  }
  await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.plan-paid')).toHaveCSS('clip-path', 'none');
  // Play starts the scene that is on from its beginning.
  await page.getByRole('button', {name: 'Play'}).click();
  await expect(page.locator('.plan-paid')).not.toHaveCSS('clip-path', 'none');
  await expect(title(page, SCENES[4].title)).toBeVisible({timeout: 15_000});
});

test('the light stands still at each circle until the circle has filled', async ({page}) => {
  const runs = PLAN_STOPS.flatMap(({id, run}) => run ? [{id, leaves: run[0], arrives: run[1]}] : []);
  expect(runs.map(({id}) => id)).toEqual(['before', 'due', 'paid']);
  for (const [at, {leaves, arrives}] of runs.entries()) {
    expect(arrives).toBeGreaterThan(leaves);
    expect(leaves).toBeGreaterThanOrEqual(at === 0 ? PLAN.preview : (runs[at - 1]?.arrives ?? 0) + PLAN.fill + .2);
  }
  await page.setViewportSize({width: 390, height: 844});
  await page.goto(PUBLIC);
  await hold(page);
  for (let at = 0; at < 3; at++) await next(page);
  await page.getByRole('button', {name: 'Play'}).click();
  const look = () => page.locator('.film-plan').evaluate(plan => Object.fromEntries([...plan.querySelectorAll<HTMLElement>('.plan-stop:has(.plan-fill)')].map(stop => {
    const box = (part: string) => stop.querySelector(part)!.getBoundingClientRect();
    const light = box('.plan-light'), ring = box('.plan-ring');
    const filled = Number.parseFloat(/circle\((\d+(?:\.\d+)?)%/.exec(getComputedStyle(stop.querySelector('.plan-fill')!).clipPath)?.[1] ?? '102');
    return [stop.dataset.stop, {gap: ring.top - light.bottom, size: ring.height, filled, text: Number(getComputedStyle(stop.querySelector('b')!).opacity)}];
  })));
  for (const {id, leaves, arrives} of runs) {
    await freeze(page, leaves + .1);
    const before = (await look())[id]!;
    expect(before.gap, id + ' is still on its way').toBeGreaterThan(before.size / 2);
    expect(before).toMatchObject({filled: 0, text: .5});
    await freeze(page, arrives);
    const touch = (await look())[id]!;
    expect(Math.abs(touch.gap), id + ' touches the circle').toBeLessThan(3);
    expect(touch.filled).toBe(0);
    await freeze(page, arrives + PLAN.fill / 2);
    const filling = (await look())[id]!;
    expect(filling.filled).toBeGreaterThan(20);
    expect(filling.filled).toBeLessThan(90);
    await freeze(page, arrives + PLAN.fill + .2);
    expect((await look())[id], id + ' is full').toMatchObject({filled: 102, text: 1});
  }
  // The money came before the last step, so nothing is planned after it.
  await freeze(page, SCENES[3].seconds);
  const after = page.locator('[data-stop=after]');
  await expect(after.locator('.plan-cancelled')).toHaveCSS('opacity', '1');
  await expect(after.locator('small > span').first()).toHaveCSS('opacity', '0');
});

test('each bell rings once its circle is full, and comes to rest before the light is far', async ({page}) => {
  await page.goto(PUBLIC);
  await hold(page);
  for (let at = 0; at < 3; at++) await next(page);
  await page.getByRole('button', {name: 'Play'}).click();
  const swings = () => page.locator('.plan-icon .soft-icon').evaluateAll(bells => bells.map(bell => {
    const {a, b} = new DOMMatrix(getComputedStyle(bell).transform);
    return Math.round(Math.atan2(b, a) * 180 / Math.PI);
  }));
  // The payment has a tick instead. Time only goes forward here: a browser forgets a movement that is over.
  const bells = PLAN_STOPS.filter(({id, run}) => run && id !== 'paid');
  expect(bells).toHaveLength(2);
  for (const [bell, {run}] of bells.entries()) {
    const turned: number[] = [];
    for (const later of [0, .13, .32, 1.02]) { await freeze(page, run![1] + PLAN.ring + later); turned.push((await swings())[bell]!); }
    expect(turned, 'bell ' + bell).toEqual([0, 17, -14, 0]);
  }
});

test('the stage is flat and only moves what a phone can move at full speed', async ({page}) => {
  await page.goto(PUBLIC);
  for (const [index, scene] of SCENES.entries()) {
    await expect(title(page, scene.title)).toBeVisible();
    const found = await film(page).evaluate(el => ({
      moved: [...new Set(el.getAnimations({subtree: true}).flatMap(motion => motion.effect instanceof KeyframeEffect ? motion.effect.getKeyframes() : []).flatMap(Object.keys))]
        .filter(key => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'translate', 'scale', 'rotate', 'opacity', 'clipPath'].includes(key)),
      drawn: [el, ...el.querySelectorAll('*')].flatMap(part => {
        const {backgroundImage, boxShadow, filter} = getComputedStyle(part);
        const soft = /(\d+(?:\.\d+)?)px \d+(?:\.\d+)?px(?: inset)?$/.exec(boxShadow)?.[1] ?? '0';
        // Vayad's own plane has a second, sharp colour behind it. Nothing else has a filter.
        const plane = part.classList.contains('dispatch-art');
        return backgroundImage !== 'none' || Number(soft) > 0 || filter !== 'none' && !plane ? [part.className] : [];
      }),
    }));
    expect(found, scene.id).toEqual({moved: [], drawn: []});
    if (index < SCENES.length - 1) await next(page);
  }
});

test('the page and the phone\'s status bar are black for as long as the film is on', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.goto(PUBLIC);
  const colours = () => page.evaluate(() => ({
    bar: [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(tag => tag.content),
    page: [document.documentElement, document.body].map(part => getComputedStyle(part).backgroundColor),
  }));
  await expect(title(page, SCENES[0].title)).toBeVisible();
  expect(await colours()).toEqual({bar: ['#000000', '#000000'], page: ['rgb(0, 0, 0)', 'rgb(0, 0, 0)']});
  await page.getByRole('button', {name: 'Skip'}).click();
  await expect(film(page)).toHaveCount(0);
  expect(await colours()).toEqual({bar: ['#f4f4f4', '#000000'], page: ['rgb(244, 244, 244)', 'rgb(244, 244, 244)']});
});

test('reduced motion shows still scenes that only move when asked', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto(PUBLIC);
  await expect(title(page, SCENES[0].title)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Pause'})).toBeHidden();
  const moving = () => film(page).evaluate(el => el.getAnimations({subtree: true}).flatMap(a => a.effect instanceof KeyframeEffect ? a.effect.getKeyframes() : [])
    .flatMap(Object.keys).filter(key => ['transform', 'clipPath', 'translate', 'scale', 'rotate'].includes(key)));
  expect(await moving()).toEqual([]);
  await page.waitForTimeout(SCENES[0].seconds * 1000 + 500);
  await expect(title(page, SCENES[0].title)).toBeVisible();
  for (const scene of SCENES.slice(1)) {
    await page.getByRole('button', {name: 'Next'}).click();
    expect(await moving()).toEqual([]);
    await expect(title(page, scene.title)).toBeVisible();
  }
  await page.getByRole('button', {name: 'Get started'}).click();
  await expect(welcome(page)).toBeVisible();
});

test('the film opens with its fox, and a fox that never comes doesn\'t hold it up', async ({page, context}) => {
  await page.route('**/fox/welcome.webp', async route => { await new Promise(done => setTimeout(done, 600)); await route.continue(); });
  await page.goto(PUBLIC);
  await film(page).waitFor();
  expect(await page.locator('img.film-fox').evaluate(fox => fox instanceof HTMLImageElement && fox.complete && fox.naturalWidth > 0)).toBe(true);

  const slow = await context.newPage();
  await slow.addInitScript(() => localStorage.removeItem('vayad.film.seen'));
  await slow.route('**/fox/welcome.webp', () => undefined);
  await slow.goto(PUBLIC, {waitUntil: 'commit'});
  await expect(title(slow, SCENES[0].title)).toBeVisible();
});

test('a sign-in link, a switched-off startup animation or a failed download never waits for the film', async ({page, context}) => {
  await page.goto(PUBLIC + '#signin');
  await expect(page.getByRole('heading', {name: 'Sign in to Vayad'})).toBeVisible();
  await expect(film(page)).toHaveCount(0);

  const broken = await context.newPage();
  await broken.route(/\/film\/Film\.tsx/, route => route.abort());
  await broken.goto(PUBLIC);
  await expect(welcome(broken)).toBeVisible();

  const off = await context.newPage();
  await off.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro: false})));
  await off.goto(PUBLIC);
  await expect(welcome(off)).toBeVisible();
  await expect(film(off)).toHaveCount(0);
});

test('the pause and play icons are solid, not outlines', async ({page}) => {
  await page.goto(PUBLIC);
  const solid = (name: string) => page.getByRole('button', {name}).locator('svg').evaluate(svg =>
    [...svg.querySelectorAll('rect, path')].map(shape => getComputedStyle(shape)).every(look => look.fill !== 'none' && look.stroke === 'none'));
  expect(await solid('Pause')).toBe(true);
  await hold(page);
  expect(await solid('Play')).toBe(true);
});

for (const [plan, premium] of [['free', false], ['paid', true]] as const) {
  test(`a new ${plan} account that signs in from a link, without having seen the film, gets it before setup`, async ({page}) => {
    const user = {id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.test', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {}};
    const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: user.id, aal: 'aal1', exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
    await page.route('**/api/v1/capabilities', async route => {
      const response = await route.fetch();
      await route.fulfill({response, json: {...await response.json() as object, verified_identity: true, premium_designs: premium}});
    });
    await page.route('https://vayad-fixture.supabase.co/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {access_token: token, refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer', user}});
      return route.fulfill({json: path === '/auth/v1/user' ? user : path.startsWith('/rest/') ? [] : {}});
    });
    await page.goto(PUBLIC + '#signin');
    await page.getByLabel('Email address').fill(user.email);
    await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
    await page.getByLabel('Sign-in code').fill('123456');
    const setup = page.getByRole('button', {name: 'Continue', exact: true});
    await expect(title(page, SCENES[0].title)).toBeVisible({timeout: 15_000});
    await expect(setup).toHaveCount(0);
    await page.getByRole('button', {name: 'Skip'}).click();
    await expect(setup).toBeVisible();
    await expect(film(page)).toHaveCount(0);
  });
}

for (const [width, height, size] of [[320, 568, 'larger'], [390, 844, 'default'], [568, 320, 'default'], [834, 1194, 'default'], [1440, 900, 'default']] as const) {
  test(`every scene fits ${width}×${height} with ${size} text`, async ({page}) => {
    await page.emulateMedia({reducedMotion: 'reduce'});
    await page.setViewportSize({width, height});
    await page.addInitScript(textSize => localStorage.setItem('vayad.preferences', JSON.stringify({textSize})), size);
    await page.goto(PUBLIC);
    const stages = new Set<number>();
    for (const [index, scene] of SCENES.entries()) {
      await expect(title(page, scene.title)).toBeVisible();
      const layout = await film(page).evaluate(async el => {
        await document.fonts.ready;
        const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
        const parts = ['.film-copy', '.film-view', '.film-skip', '.film-next'].map(box);
        const [copy, view, , next] = parts as [DOMRect, DOMRect, DOMRect, DOMRect];
        return {
          inside: parts.every(r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth + .5 && r.bottom <= innerHeight + .5),
          apart: copy.bottom <= next.top + .5 && (copy.right <= view.left + .5 || view.bottom <= copy.top + .5),
          // The picture may lean out of its frame, but nothing in it is cut off or lies over the words.
          whole: [...el.querySelectorAll('.film-fox, .leaf, .film-bar, .plan-stop p, .film-pdf')].filter(part => part.checkVisibility({opacityProperty: true})).map(part => part.getBoundingClientRect())
            .every(r => r.left >= 0 && r.right <= innerWidth && r.top >= 0 && (r.bottom <= copy.top + 1 || r.left >= copy.right - 1)),
          sideways: (() => { el.scrollLeft = 99; return el.scrollLeft; })(), targets: [...el.querySelectorAll('button')].filter(b => b.checkVisibility()).every(b => b.getBoundingClientRect().height >= 44),
          stage: view.height,
        };
      });
      expect(layout, scene.id).toMatchObject({inside: true, apart: true, whole: true, sideways: 0, targets: true});
      expect(layout.stage, scene.id).toBeGreaterThan(120);
      stages.add(Math.round(layout.stage));
      if (index < SCENES.length - 1) await page.getByRole('button', {name: 'Next'}).click();
    }
    expect([...stages], 'the picture keeps its size from scene to scene').toHaveLength(1);
  });
}

test('the film has no accessibility violations and can be watched again from Settings', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto('/#settings/motion');
  const again = page.getByRole('button', {name: 'Watch the introduction'});
  await again.click();
  for (const scene of SCENES) {
    await expect(title(page, scene.title)).toBeVisible();
    expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations).toEqual([]);
    await page.getByRole('button', {name: /Next|Get started/}).click();
  }
  await expect(film(page)).toHaveCount(0);
  await expect(again).toBeFocused();
});
