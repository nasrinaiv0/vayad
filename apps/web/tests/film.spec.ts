import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {parseRequest} from '../src/features/chat/proposal';
import {CUES, EXAMPLE, LENGTH, MAP, MAP_BOXES, MAP_HEAD, MAP_WIRES, SCENES, type Scene} from '../src/features/film/scenes';
import {ownMap} from './startFixture';
import {emptyAccount} from './helpers';

// The other suites switch the startup animation off. These start as a brand-new device.
test.use({storageState: {cookies: [], origins: []}});

// Port 4174 is the build with sign-in and no sample workspace, so it opens on the public page like the live site.
const PUBLIC = 'http://127.0.0.1:4174/';
const film = (page: Page) => page.getByRole('region', {name: 'Introduction to Vayad'});
const welcome = (page: Page) => page.getByRole('heading', {name: /Invoicing, minus the fuss/});
const title = (page: Page, name: string) => film(page).getByRole('heading', {name});
async function swipe(page: Page, dx: number, dy: number) {
  const {width, height} = page.viewportSize()!;
  await page.mouse.move(width / 2, height / 2);
  await page.mouse.down();
  await page.mouse.move(width / 2 + dx, height / 2 + dy, {steps: 4});
  await page.mouse.up();
}
const mode = (page: Page, wanted: string) => expect(film(page)).toHaveAttribute('data-mode', wanted);
const next = (page: Page) => page.keyboard.press('ArrowRight');
/** Opens the film without any input. film-narration.spec.ts listens to it. */
async function begin(page: Page) {
  // The movements as the film itself found them. Asking again later can miss the ones a held film hasn't come to yet.
  await page.addInitScript(() => {
    const ask = Element.prototype.getAnimations;
    Element.prototype.getAnimations = function (options) {
      const found = ask.call(this, options);
      if (options?.subtree) Object.assign(window, {listed: found});
      return found;
    };
  });
  await page.goto(PUBLIC);
  await expect(film(page)).toBeVisible({timeout: 15_000});
  await mode(page, 'playing');
}
/**
 * Holds the whole picture at one moment, so a test never depends on how fast the machine is. The list is taken once,
 * like in timeline.ts: a browser no longer lists a movement that stands still outside its own time.
 */
async function freeze(page: Page, seconds: number) {
  await film(page).evaluate(async (el, at) => {
    const motions = (Reflect.get(window, 'listed') as Animation[]).filter(motion => {
      const part = motion.effect instanceof KeyframeEffect ? motion.effect.target : null;
      return part && el.contains(part) && part.closest('[data-clock]') && !part.closest('[data-free]');
    });
    for (const motion of motions) { motion.playbackRate = 0; motion.currentTime = at * 1000; }
    // Measured only once it is drawn: a slow machine still had the moment before in place.
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, seconds);
}
/** Where the film's own clock stands, from the bar that fills during the whole scene. */
const clock = (page: Page) => film(page).evaluate(el => Number(el.querySelector('.film-world')?.getAnimations()[0]?.currentTime) / 1000);

test('a first visit plays straight through to the welcome page without controls and never comes back', async ({page}) => {
  test.setTimeout(70_000);
  // Sample the running animation. Seeking to a frame can hide rounding errors in the
  // browser's completed keyframes, leaving an old caption visible under the next one.
  await page.addInitScript(() => {
    const collisions = new Set<string>(), scenes = new Set<string>();
    Object.assign(window, {captions: () => ({collisions: [...collisions], scenes: [...scenes]})});
    const watch = setInterval(() => {
      const reel = document.querySelector<HTMLElement>('.film');
      if (!reel) { if (scenes.size > 0) clearInterval(watch); return; }
      const visible = new Map<string, string>();
      for (const line of reel.querySelectorAll('.film-spoken p')) {
        if (!line.querySelector('span > span')?.checkVisibility({opacityProperty: true, visibilityProperty: true})) continue;
        scenes.add(reel.dataset.scene!);
        const previous = visible.get(line.className);
        if (previous) collisions.add(previous + ' / ' + line.textContent);
        visible.set(line.className, line.textContent!);
      }
    }, 100);
  });
  await page.goto(PUBLIC);
  await expect(film(page)).toBeVisible({timeout: 15_000});
  await mode(page, 'playing');
  await expect(film(page).locator('button, [role="button"]')).toHaveCount(0);
  for (const scene of SCENES) await expect(title(page, scene.title)).toBeVisible({timeout: 21_000});
  await expect(welcome(page)).toBeVisible({timeout: 15_000});
  await expect(film(page)).toHaveCount(0);
  expect(await page.evaluate(() => Reflect.get(window, 'captions')())).toEqual({
    scenes: SCENES.map(scene => scene.id), collisions: [],
  });
  await page.reload();
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
});

test('the example in the film is what Vayad really makes from that message', () => {
  expect(parseRequest(EXAMPLE.message, [])).toMatchObject({kind: 'draft', client: EXAMPLE.client, description: EXAMPLE.item, quantity: '3', unit: 'session', unitPrice: '4500'});
  expect([EXAMPLE.detail, EXAMPLE.total]).toEqual(['3 sessions × 4,500.00', '13,500.00']);
});

test.describe('in an account of one’s own', () => {
  test.use({baseURL: PUBLIC});
  test('the map in the film is the map of a person’s own Automation page', async ({page}) => {
    await page.addInitScript(() => { localStorage.setItem('vayad.film.seen', '1'); localStorage.setItem('vayad.preferences', JSON.stringify({intro: false})); });
    await ownMap(page);
    const boxes = page.locator('[data-box]:not([data-box*="plus"]):not([data-box*="after"])');
    await expect(boxes).toHaveCount(MAP_BOXES.length);
    const real = await boxes.evaluateAll(all => all.map(box => {
      const {left, top} = box.getBoundingClientRect();
      return {words: (box as HTMLElement).innerText.split('\n').map(line => line.trim()).filter(Boolean), left, top};
    }));
    expect(real.map(({words}) => words)).toEqual(MAP_BOXES.map(({label, note, app}) => [label, note, app].filter(line => line !== undefined)));
    // And its boxes stand in the same rows, in the same order.
    const rows = (tops: number[]) => tops.map(top => [...new Set(tops)].sort((a, b) => a - b).indexOf(top));
    expect(rows(real.map(box => Math.round(box.top)))).toEqual(rows(MAP_BOXES.map(box => box.top)));
    const canvas = page.locator('.flow-canvas');
    await expect(canvas.getByRole('heading', {name: MAP_HEAD.name})).toBeVisible();
    await expect(canvas.locator('.flow-title .badge')).toHaveText(MAP_HEAD.badge);
    await expect(canvas.getByRole('button', {name: MAP_HEAD.action})).toBeVisible();
  });
});

test('Swiping up goes straight to the welcome page and is remembered', async ({page}) => {
  await page.goto(PUBLIC);
  await expect(film(page)).toBeVisible({timeout: 15_000});
  await mode(page, 'playing');
  await swipe(page, 0, -120);
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
  await expect(page.getByRole('button', {name: 'Sign in'})).toBeEnabled();
  await page.reload();
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
});

test('arrow keys and horizontal swipes move between scenes, and Escape leaves', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await begin(page);
  await page.keyboard.press('Space');
  await next(page);
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await swipe(page, -120, 0);
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await swipe(page, 120, 0);
  await expect(title(page, SCENES[1].title)).toBeVisible();
  await page.mouse.move(300, 320); await page.mouse.down(); await page.mouse.move(120, 325, {steps: 4}); await page.mouse.up();
  await expect(title(page, SCENES[2].title)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(welcome(page)).toBeVisible();
});

test('a jump winds the same film, without a cut, and plays on from there', async ({page}) => {
  await begin(page);
  const seen = await film(page).evaluate(el => new Promise<number[]>(done => {
    const world = el.querySelector('.film-world'), times: number[] = [];
    window.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
    const step = () => {
      times.push(Number(world?.getAnimations()[0]?.currentTime) / 1000);
      if (times.at(-1)! < 7.2 && times.length < 400) requestAnimationFrame(step); else done(times);
    };
    requestAnimationFrame(step);
  }));
  // It passes through the time between, forwards only, and arrives where the second scene begins.
  expect(seen.filter(time => time > 1 && time < 6.5).length).toBeGreaterThan(0);
  expect(seen).toEqual([...seen].sort((a, b) => a - b));
  await mode(page, 'playing');
  expect(await clock(page)).toBeLessThan(SCENES[2].start);
  await page.keyboard.press('ArrowLeft');
  await expect(title(page, SCENES[0].title)).toBeVisible();
});

test('a late frame during a scene change still shows the transition', async ({page}) => {
  await begin(page);
  const samples = await film(page).evaluate(async el => {
    // Simulate a busy display without blocking the page or sleeping in the test.
    const raf = window.requestAnimationFrame;
    window.requestAnimationFrame = callback => raf(time => callback(time + 800));
    const camera = el.querySelector('.film-world')!.getAnimations()[0]!;
    const times: number[] = [];
    try {
      window.dispatchEvent(new KeyboardEvent('keydown', {key: 'ArrowRight'}));
      do {
        await new Promise(resolve => requestAnimationFrame(resolve));
        times.push(Number(camera.currentTime) / 1000);
      } while (times.at(-1)! < 7.2 && times.length < 200);
      return times;
    } finally {
      window.requestAnimationFrame = raf;
    }
  });
  expect(samples.some(time => time > 1 && time < 6.5)).toBe(true);
  expect(samples.at(-1)).toBeGreaterThanOrEqual(SCENES[1].start);
});

test('Pause holds the moment and Play carries on from it', async ({page}) => {
  await begin(page);
  await expect.poll(() => clock(page)).toBeGreaterThan(.8);
  await page.keyboard.press('Space');
  const held = await clock(page);
  await page.waitForTimeout(900);
  expect(await clock(page)).toBe(held);
  await page.keyboard.press('Space');
  await expect.poll(() => clock(page)).toBeGreaterThan(held + .3);
  expect(await clock(page)).toBeLessThan(held + 5);
});

test('someone who steps through a held film sees each scene finished', async ({page}) => {
  await begin(page);
  await page.keyboard.press('Space');
  for (const scene of SCENES.slice(1)) {
    await next(page);
    await mode(page, 'still');
    await expect(title(page, scene.title)).toHaveCSS('opacity', '1');
    expect(await clock(page), scene.id).toBeCloseTo(scene.still, 2);
  }
  await page.keyboard.press('ArrowLeft');
  // Play starts the scene that is on from its beginning.
  await page.keyboard.press('Space');
  await mode(page, 'playing');
  const plan = SCENES[3];
  expect(await clock(page)).toBeGreaterThanOrEqual(plan.start);
  expect(await clock(page)).toBeLessThan(plan.start + 4);
});

test('the times fit together: words never overlap, and the light waits at every circle', () => {
  const said = SCENES.flatMap(scene => scene.said);
  for (const [at, one] of said.entries()) {
    expect(one.until, one.text).toBeGreaterThan(one.at);
    const after = said[at + 1];
    if (after) expect(after.at, after.text).toBeGreaterThanOrEqual(one.until);
  }
  for (const [at, scene] of SCENES.entries()) {
    const end: number = SCENES[at + 1]?.start ?? LENGTH;
    expect(scene.still).toBeGreaterThan(scene.start);
    expect(scene.still).toBeLessThan(end);
    // Scenes change on a bar of the music.
    expect(Math.abs(scene.start / 2.4 - Math.round(scene.start / 2.4))).toBeLessThan(.001);
  }
  // The light arrives at the moment a row's circles are touched, and leaves when they are full and the icons ring.
  const runs = MAP_WIRES.flatMap(({run}) => run).sort((a, b) => a.from - b.from);
  const hits = [...new Set(MAP_BOXES.flatMap(({hit}) => hit === undefined ? [] : [hit]))].sort((a, b) => a - b);
  expect(hits).toHaveLength(5);
  for (const hit of hits) {
    expect(runs.some(({to}) => to === hit), 'the light arrives at ' + hit).toBe(true);
    const leaves = runs.find(({from}) => from >= hit)?.from;
    if (leaves !== undefined) expect(leaves).toBeGreaterThanOrEqual(hit + MAP.fill);
  }
  for (const box of MAP_BOXES) if (box.hit !== undefined) expect(box.hit).toBeGreaterThan(box.shows + .5);
});

test('the light stands still at each circle until the circle has filled, and then the icon rings', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await begin(page);
  await page.keyboard.press('Space');
  const look = (icon: string) => page.locator(`.map-box[data-box='${icon}']`).evaluate(box => {
    const filled = (part: string) => Number.parseFloat(/circle\((\d+(?:\.\d+)?)%/.exec(getComputedStyle(box.querySelector(part)!).clipPath)?.[1] ?? '-1');
    const lit = box.querySelector('.map-lit'), icon = [...box.querySelectorAll('.map-icon > span')].at(-1)!;
    const {a, b} = new DOMMatrix(getComputedStyle(icon).transform);
    return {top: box.getBoundingClientRect().top, filled: filled(lit ? '.map-lit' : box.querySelector('.map-wash') ? '.map-wash' : '.map-fill'), turned: Math.round(Math.atan2(b, a) * 180 / Math.PI)};
  });
  /** The lowest point of the lights that can be seen. */
  const light = () => page.locator('.map-run em').evaluateAll(all => Math.max(...all.filter(one => one.checkVisibility({opacityProperty: true})).map(one => one.getBoundingClientRect()).map(box => (box.top + box.bottom) / 2)));
  for (const {icon, hit} of MAP_BOXES) {
    if (hit === undefined) continue;
    const full = icon === 'check' ? 80 : icon === 'paid' || icon === 'mail' ? 130 : 102;
    await freeze(page, hit - .3);
    const before = await look(icon);
    expect(before.filled, icon + ' is empty until the light is there').toBe(0);
    expect(before.top - await light(), icon + ': the light is on its way').toBeGreaterThan(3);
    await freeze(page, hit);
    expect(Math.abs((await look(icon)).top - await light()), icon + ' is touched').toBeLessThan(3);
    await freeze(page, hit + MAP.fill / 2);
    const filling = (await look(icon)).filled;
    expect(filling, icon).toBeGreaterThan(5);
    expect(filling, icon).toBeLessThan(full - 5);
    if (icon === 'check') continue;
    await freeze(page, hit + MAP.ring + .117);
    expect((await look(icon)).turned, icon + ' rings').toBe(17);
    await freeze(page, hit + MAP.ring + .95);
    expect(await look(icon), icon + ' is full and at rest').toMatchObject({filled: icon === 'paid' || icon === 'mail' ? full : expect.any(Number), turned: 0});
  }
});

test('a payment ends the reminders', async ({page}) => {
  await begin(page);
  await page.keyboard.press('Space');
  const seen = (icon: string, part: string) => page.locator(`.map-box[data-box='${icon}'] ${part}`).first().evaluate(el => Number(getComputedStyle(el).opacity));
  await freeze(page, CUES.money + .05);
  await expect(page.locator('.film-paid')).toHaveCSS('opacity', '1');
  expect(await seen('before', '.map-face')).toBe(1);
  await freeze(page, CUES.far);
  expect(await seen('mail', '.map-lit')).toBe(0);
  for (const icon of ['before', 'due', 'overdue', 'mail']) expect(await seen(icon, '.map-face'), icon).toBeLessThan(.5);
  for (const icon of ['person', 'paid']) expect(await seen(icon, '.map-face'), icon).toBe(1);
});

test('the film only moves what a phone can move at full speed, and stays flat', async ({page}) => {
  await begin(page);
  const found = await film(page).evaluate(el => ({
    moved: [...new Set(el.getAnimations({subtree: true}).flatMap(motion => motion.effect instanceof KeyframeEffect ? motion.effect.getKeyframes() : []).flatMap(Object.keys))]
      .filter(key => !['offset', 'computedOffset', 'easing', 'composite', 'transform', 'translate', 'scale', 'rotate', 'opacity', 'clipPath'].includes(key)),
    drawn: [...new Set([el, ...el.querySelectorAll('*')].flatMap(part => {
      const {backgroundImage, boxShadow, filter} = getComputedStyle(part);
      const soft = /(\d+(?:\.\d+)?)px \d+(?:\.\d+)?px(?: inset)?$/.exec(boxShadow)?.[1] ?? '0';
      // Vayad's own plane has a second, sharp colour behind it. The map has the dots and the soft edge it has in the app.
      const own = part.closest('.dispatch-art, .app-map');
      return !own && (backgroundImage !== 'none' || Number(soft) > 0 || filter !== 'none') ? [part.className] : [];
    }))],
  }));
  expect(found).toEqual({moved: [], drawn: []});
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
  await page.keyboard.press('Escape');
  await expect(film(page)).toHaveCount(0);
  expect(await colours()).toEqual({bar: ['#f4f4f4', '#000000'], page: ['rgb(244, 244, 244)', 'rgb(244, 244, 244)']});
});

test('reduced motion keeps a still picture for each scene and supports stepping', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.goto(PUBLIC);
  await expect(title(page, SCENES[0].title)).toBeVisible();
  await expect(film(page).getByRole('button')).toHaveCount(0);
  // Every movement stands at one moment, also the ones that live by themselves.
  const moving = () => film(page).evaluate(el => el.getAnimations({subtree: true}).filter(motion => motion.playState === 'running' && motion.playbackRate !== 0).length);
  expect(await moving()).toBe(0);
  await page.waitForTimeout(1500);
  expect(await clock(page)).toBeCloseTo(SCENES[0].still, 2);
  for (const scene of SCENES.slice(1)) {
    await next(page);
    await expect(title(page, scene.title)).toBeVisible();
    expect(await moving()).toBe(0);
    expect(await clock(page)).toBeCloseTo(scene.still, 2);
    // The map has the stage to itself: the page around it has gone, and so has the sheet.
    if (scene.id === 'plan') for (const gone of ['.app-page', '.film-sheet']) await expect(page.locator(gone)).toHaveCSS('opacity', '0');
  }
  await page.keyboard.press('ArrowLeft');
  await expect(title(page, SCENES[3].title)).toBeVisible();
  await next(page);
  await next(page);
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
  // Measure the fox fallback from the request, separate from loading the app on a cold server.
  const requested = slow.waitForRequest('**/fox/welcome.webp');
  await slow.goto(PUBLIC, {waitUntil: 'commit'});
  await requested;
  await expect(title(slow, SCENES[0].title)).toBeVisible();
});

test('while the film is still on its way, the logo stands in the middle of the window', async ({page}) => {
  // What the film brings with it, its styles too, comes late on a slow connection.
  await page.route(/\/film\/Film\.tsx/, () => undefined);
  await page.goto(PUBLIC);
  const wait = page.locator('.film-wait'), {width, height} = page.viewportSize()!;
  await expect(wait).toBeAttached();
  expect(await wait.boundingBox()).toEqual({x: 0, y: 0, width, height});
  await expect(wait.locator('.boot-logo')).toBeInViewport({ratio: 1});
  // Even a module request that never completes must eventually release the sign-in page.
  await expect(welcome(page)).toBeVisible({timeout: 12_000});
  await expect(wait).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('vayad.film.seen'))).toBeNull();
});

test('a keyboard and a screen reader start inside the film', async ({page}) => {
  await page.goto(PUBLIC);
  await expect(film(page)).toBeFocused();
  await expect(film(page)).toHaveCSS('outline-style', 'none');
  await expect(film(page)).toHaveAccessibleDescription(/Escape to skip/);
  // Assistive software can activate the focused region without pointer events.
  await film(page).dispatchEvent('click', {detail: 0});
  await mode(page, 'held');
  await film(page).dispatchEvent('click', {detail: 0});
  await mode(page, 'playing');
  await page.keyboard.press('Space');
  await mode(page, 'held');
  await page.keyboard.press('Enter');
  await mode(page, 'playing');
  await page.keyboard.press('Escape');
  await expect(welcome(page)).toBeVisible();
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

test('the Android Back gesture closes the introduction before leaving the app', {tag: '@packaged'}, async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.addInitScript(() => {
    const VayadBars = {setDark: async ({dark}: {dark: boolean}) => { Reflect.set(window, 'darkSurface', dark); }};
    const SystemBars = {
      setStyle: async () => {},
      hide: async () => { Reflect.set(window, 'immersive', true); },
      show: async () => {},
    };
    Object.assign(window, {Capacitor: {getPlatform: () => 'android', Plugins: {SystemBars, VayadBars}}});
  });
  const dark = () => page.evaluate(() => Reflect.get(window, 'darkSurface'));
  await begin(page);
  await expect(film(page).getByRole('progressbar', {name: 'Vayad introduction, scene 1 of 5'})).toBeVisible();
  await expect.poll(dark).toBe(true);
  // Android puts a "Viewing full screen" confirmation over the first immersive
  // screen. Keep system navigation available all the way through playback.
  expect(await page.evaluate(() => Reflect.get(window, 'immersive'))).toBeUndefined();
  expect(await page.evaluate(() => window.vayadBack?.())).toBe(true);
  await expect(welcome(page)).toBeVisible();
  await expect(film(page)).toHaveCount(0);
  await expect.poll(dark).toBe(false);
  expect(await page.evaluate(() => window.vayadBack?.())).toBe(false);
});

test('tap pauses and resumes anywhere on the picture without exposing a toolbar', async ({page}) => {
  await begin(page);
  await page.mouse.click(220, 244);
  await mode(page, 'held');
  await expect(film(page).locator('button')).toHaveCount(0);
  await page.mouse.click(104, 256);
  await mode(page, 'playing');
});

for (const [plan, premium] of [['free', false], ['paid', true]] as const) {
  test(`a new ${plan} account that signs in from a link, without having seen the film, gets it before setup`, async ({page}) => {
    const user = {id: '11111111-1111-4111-8111-111111111111', email: 'owner@example.test', aud: 'authenticated', role: 'authenticated', user_metadata: {}, app_metadata: {}};
    const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: user.id, aal: 'aal1', exp: 2147483647})).toString('base64url'), 'fixture'].join('.');
    await page.route('**/api/v1/capabilities', async route => {
      const response = await route.fetch();
      await route.fulfill({response, json: {...await response.json() as object, verified_identity: true, premium_designs: premium}});
    });
    await emptyAccount(page);
    await page.route('https://vayad-fixture.supabase.co/**', route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {access_token: token, refresh_token: 'fixture', expires_in: 3600, token_type: 'bearer', user}});
      if (path === '/rest/v1/rpc/account_deletion_status') return route.fulfill({json: {status:'active',ready:false,can_reactivate:false,delete_at:null,request_id:null}});
      return route.fulfill({json: path === '/auth/v1/user' ? user : path.startsWith('/rest/') ? [] : {}});
    });
    await page.goto(PUBLIC + '#signin');
    await page.getByLabel('Email address').fill(user.email);
    await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
    await page.getByLabel('Sign-in code').fill('123456');
    const setup = page.getByRole('button', {name: 'Continue', exact: true});
    await expect(title(page, SCENES[0].title)).toBeVisible({timeout: 15_000});
    await expect(setup).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(setup).toBeVisible();
    await expect(film(page)).toHaveCount(0);
  });
}

/** Whether the words, the picture and the gesture hint all have their own place on the screen. */
const layout = (page: Page, shown: string) => film(page).evaluate(async (el, shown) => {
  await document.fonts.ready;
  const box = (selector: string) => el.querySelector(selector)!.getBoundingClientRect();
  const parts = ['.film-copy', '.film-view', '.film-top', '.film-hint'].map(box);
  const [copy, view, , go] = parts as [DOMRect, DOMRect, DOMRect, DOMRect];
  const words = [...el.querySelectorAll('.film[data-mode="still"] .film-text > *, .film-spoken > p')].filter(part => part.checkVisibility({opacityProperty: true, visibilityProperty: true})).map(part => part.getBoundingClientRect()).filter(one => one.width > 2);
  return {
    inside: [...parts, ...words].every(r => r.left >= 0 && r.top >= 0 && r.right <= innerWidth + .5 && r.bottom <= innerHeight + .5),
    apart: Math.max(copy.bottom, ...words.map(r => r.bottom)) <= go.top + .5 && (copy.right <= view.left + .5 || view.bottom <= copy.top + .5),
    // The picture may lean out of its frame, but nothing in it is cut off or lies over the words.
    whole: [...el.querySelectorAll(shown)].flatMap(part => {
      const r = part.getBoundingClientRect(), top = Math.min(copy.top, ...words.map(one => one.top));
      return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && (r.bottom <= top + 1 || r.left >= copy.right - 1) ? [] : [`${part.className} ${[r.left, r.top, r.right, r.bottom].map(Math.round).join(' ')}, words from ${Math.round(top)}`];
    }),
    sideways: (() => { el.scrollLeft = 99; return el.scrollLeft; })(),
    controls: el.querySelectorAll('button, [role=button]').length,
    stage: Math.round(view.height),
  };
}, shown);
/** What the picture shows when it is at a place, not on its way: the app at a distance, the map close, and what comes after. */
const PLACES = [[2, '.film-fox'], [5.6, '.film-fox'], [9.4, '.film-sheet, .film-bar'], [13.5, '.film-sheet'], [18, '.film-sheet'], [24.7, '.app-page'], [27.4, '.app-map'], [29.4, '.app-map'],
  [33.9, '.app-map'], [36, '.app-map'], [37.6, '.app-page'], [39.4, '.film-sheet, .film-pdf'], [44.6, '.film-fox']] as const;
const STILLS = ['.film-fox', '.film-sheet', '.film-sheet', '.app-map', '.film-fox'] as const;

for (const [width, height, size] of [[320, 568, 'larger'], [390, 844, 'default'], [430, 932, 'default'], [568, 320, 'default'], [834, 1194, 'default'], [1440, 900, 'default']] as const) {
  test(`every scene fits ${width}×${height} with ${size} text`, async ({page, context}) => {
    await page.setViewportSize({width, height});
    await context.addInitScript(textSize => localStorage.setItem('vayad.preferences', JSON.stringify({textSize})), size);
    await begin(page);
    await page.keyboard.press('Space');
    const stages = new Set<number>();
    for (const [time, shown] of PLACES) {
      await freeze(page, time);
      const found = await layout(page, shown);
      expect(found, `${time} s`).toMatchObject({inside: true, apart: true, whole: [], sideways: 0, controls: 0});
      expect(found.stage, `${time} s`).toBeGreaterThan(120);
      stages.add(found.stage);
    }
    const still = await context.newPage();
    await still.emulateMedia({reducedMotion: 'reduce'});
    await still.setViewportSize({width, height});
    await still.addInitScript(() => localStorage.removeItem('vayad.film.seen'));
    await still.goto(PUBLIC);
    for (const [index, scene] of SCENES.entries()) {
      await expect(title(still, scene.title)).toBeVisible();
      expect(await layout(still, STILLS[index]!), scene.id).toMatchObject({inside: true, apart: true, whole: [], sideways: 0, controls: 0});
      if (index < SCENES.length - 1) await next(still);
    }
    expect([...stages], 'the picture keeps its size from scene to scene').toHaveLength(1);
  });
}

test('a pause while a caption appears or leaves keeps every visible word legible', async ({page}) => {
  await begin(page);
  await page.keyboard.press('Space');
  await mode(page, 'held');
  // A visible gray word needs opacity >= .63 over black to keep contrast above 4.5:1.
  for (const at of [.84, 1.285, 2.13, 4.65]) {
    await freeze(page, at);
    const visible = await page.locator('.film-spoken p > span > span').evaluateAll(words => words.map(word =>
      Number(getComputedStyle(word).opacity) * Number(getComputedStyle(word.closest('p')!).opacity)
    ).filter(light => light > 0));
    expect(visible.length).toBeGreaterThan(0);
    expect(Math.min(...visible), 'word contrast at ' + at).toBeGreaterThanOrEqual(.63);
  }
});

test('the film has no accessibility violations and can be watched again from Settings', async ({page}) => {
  test.slow(); // A full check of the page on each of the five scenes.
  const check = async (what: string) => expect((await new AxeBuilder({page}).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations, what).toEqual([]);
  await page.goto('/#settings/motion');
  const again = page.getByRole('button', {name: 'Watch the introduction'});
  await again.click();
  await expect(title(page, SCENES[0].title)).toBeVisible();
  await page.waitForTimeout(1200);
  await check('start');
  await page.keyboard.press('Space');
  for (const scene of SCENES.slice(1) as Scene[]) {
    await next(page);
    await expect(title(page, scene.title)).toBeVisible();
    await check(scene.id);
  }
  await next(page);
  await expect(film(page)).toHaveCount(0);
  await expect(again).toBeFocused();
});
