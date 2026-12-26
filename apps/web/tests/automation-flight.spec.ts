import {expect, test, type Page} from '@playwright/test';

const STOPS = ['Schedule', 'Invoice template', 'Client', 'Email preview'] as const;
/** When the plane stands over each stop, in milliseconds. The last one is the start of the next lap. */
const ARRIVALS = [0, 2050, 4650, 6700, 10_150] as const;

async function open(page: Page) {
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  await page.goto('/#signin');
  await page.getByLabel('Email address').fill('studio@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  const flight = page.locator('.automation-flight');
  await expect(flight).toBeAttached();
  return {
    flight,
    motions: () => flight.evaluate(el => el.getAnimations({subtree: true}).map(motion => ({state: motion.playState, at: Number(motion.currentTime)}))),
    /** Holds the whole drawing at one moment, so a test never depends on how fast the machine is. */
    hold: (at: number) => flight.evaluate((el, time) => {
      for (const motion of el.getAnimations({subtree: true})) { motion.pause(); motion.currentTime = time; }
    }, at),
    look: () => flight.evaluate(el => {
      const middle = (box: DOMRect) => ({x: box.x + box.width / 2, y: box.y + box.height / 2});
      const lights = [...el.querySelectorAll('.flight-lit')].map(light => Number(getComputedStyle(light).opacity));
      return {plane: middle(el.querySelector('.flight-paper')!.getBoundingClientRect()), lights,
        icons: [...el.querySelectorAll('li > span')].map(icon => middle(icon.getBoundingClientRect()))};
    }),
  };
}

for (const width of [320, 1440]) test(`the plane stops over each automation step and flies back to the first at ${width}`, async ({page}) => {
  await page.setViewportSize({width, height: 800});
  const {flight, hold, look} = await open(page);
  await expect(flight.getByRole('listitem')).toHaveText([...STOPS]);
  for (const [lap, arrival] of ARRIVALS.entries()) {
    const stop = lap % STOPS.length;
    await hold(arrival);
    const {plane, lights, icons} = await look();
    expect(Math.abs(plane.x - icons[stop]!.x), STOPS[stop]).toBeLessThan(3);
    expect(plane.y).toBeLessThan(icons[stop]!.y);
    expect(lights, STOPS[stop]).toEqual(STOPS.map((_, at) => at === stop ? 1 : 0));
    // It comes to a full stop there: the frames beside this one show it in nearly the same place over its icon.
    // The card around it may still be sliding in, so the window is no measure.
    await hold(arrival + 60);
    const later = await look();
    expect(Math.abs((later.plane.x - later.icons[stop]!.x) - (plane.x - icons[stop]!.x))).toBeLessThan(.5);
  }
  // Between two stops it is up in the air, and the stop it left stays lit until it reaches the next.
  await hold(1025);
  const between = await look();
  expect(between.plane.x).toBeGreaterThan(between.icons[0]!.x + 20);
  expect(between.plane.x).toBeLessThan(between.icons[1]!.x - 20);
  expect(between.lights).toEqual([1, 0, 0, 0]);
});

test('the plane flies by itself on the graphics chip, rests off screen, and never holds up the code', async ({page}) => {
  await page.setViewportSize({width: 320, height: 640});
  const {flight, motions, look} = await open(page);
  await flight.scrollIntoViewIfNeeded();
  const start = (await look()).plane;
  await expect.poll(async () => Math.abs((await look()).plane.x - start.x)).toBeGreaterThan(10);
  const used = await flight.evaluate(el => [...new Set(el.getAnimations({subtree: true})
    .flatMap(motion => motion.effect instanceof KeyframeEffect ? motion.effect.getKeyframes() : []).flatMap(Object.keys))].sort());
  expect(used).toEqual(['composite', 'computedOffset', 'easing', 'offset', 'opacity', 'scale', 'transform']);

  await page.getByLabel('Sign-in code').fill('123');
  await expect(page.getByLabel('Sign-in code')).toHaveValue('123');
  await expect(flight.getByRole('button')).toHaveCount(0);

  await page.setViewportSize({width: 320, height: 240});
  await page.getByLabel('Sign-in code').evaluate(field => field.scrollIntoView({block: 'start'}));
  await expect(flight).not.toBeInViewport();
  await expect.poll(async () => [...new Set((await motions()).map(motion => motion.state))]).toEqual(['paused']);
  const [resting] = await motions();
  await flight.scrollIntoViewIfNeeded();
  await expect.poll(async () => [...new Set((await motions()).map(motion => motion.state))]).toEqual(['running']);
  const all = await motions();
  expect(all[0]!.at).toBeGreaterThanOrEqual(resting!.at);
  // Every part goes on from the same moment, so the lights stay in step with the plane.
  expect(Math.max(...all.map(motion => motion.at)) - Math.min(...all.map(motion => motion.at))).toBeLessThan(1);

  await page.getByRole('button', {name: 'Use a different email'}).click();
  await expect(page.getByLabel('Email address')).toBeFocused();
});

test('with reduced motion the plane waits over the first step', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  const {motions, look} = await open(page);
  expect(await motions()).toEqual([]);
  const {plane, lights, icons} = await look();
  expect(Math.abs(plane.x - icons[0]!.x)).toBeLessThan(3);
  expect(lights).toEqual([1, 0, 0, 0]);
  await expect(page.locator('.flight-dot')).toHaveCount(0);
  await page.emulateMedia({reducedMotion: 'no-preference'});
  await expect.poll(async () => (await motions()).length).toBeGreaterThan(0);
});
