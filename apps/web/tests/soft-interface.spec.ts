import {expect, test} from '@playwright/test';
import {noHorizontalOverflow} from './helpers';

test('the original icon-only dock animates the layers of only the current destination', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.emulateMedia({colorScheme:'dark', reducedMotion:'no-preference'});
  await page.goto('/#home');
  const dock = page.getByRole('navigation', {name:'Primary'});
  await expect(dock.locator('button')).toHaveCount(5);
  for (const [name, part, motion] of [
    ['Home','.home-roof','home-settle'], ['Invoices','.invoice-back','layer-hop'],
    ['Templates','.template-face','sheet-flip'], ['Automation','.flow-pulse','pass-signal'],
    ['Clients','.client-front','layer-hop'],
  ] as const) {
    const tab = dock.getByRole('button',{name});
    await tab.click();
    await expect(tab).toHaveAttribute('aria-current','page');
    await expect(tab).toHaveText('');
    await expect(tab.locator(part)).toHaveCSS('animation-name',motion);
    await expect(tab.locator(part)).toHaveCSS('animation-iteration-count','1');
    expect(await dock.locator('button:not([aria-current]) .soft-icon').evaluateAll(nodes =>
      nodes.every(icon => icon.getAnimations({subtree:true}).length === 0))).toBe(true);
    if (name === 'Invoices') {
      await expect(tab.locator('.invoice-front')).toHaveCSS('animation-delay', '0.095s');
      await expect(tab).toHaveCSS('color', 'rgb(242, 234, 78)');
    }
  }
});

test('email verification explains automation, pauses on demand and keeps the address for editing', async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json:{}}));
  await page.goto('/#start');
  const enter = page.getByRole('link',{name:'Sign in', exact:true});
  await expect(enter.locator('svg')).toHaveCount(0);
  await enter.click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await page.getByRole('button',{name:'Email me a sign-in code'}).click();
  const flight = page.locator('.automation-flight');
  await expect(flight.getByRole('listitem')).toHaveText(['Schedule','Invoice template','Client','Email preview']);
  const faces = flight.locator('.flight-paper path');
  await expect(faces.first()).toBeAttached();
  const geometry = () => faces.evaluateAll(nodes => nodes.map(node => node.getAttribute('d')).join(''));
  const start = await geometry();
  await expect.poll(geometry).not.toBe(start);
  await page.getByLabel('Sign-in code').fill('123');
  await flight.getByRole('button',{name:/Pause/}).click();
  await expect(flight.getByRole('button',{name:/Play/})).toBeVisible();
  const paused = await geometry();
  await page.evaluate(() => new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await geometry()).toBe(paused);
  await flight.getByRole('button',{name:/Play/}).click();
  await expect.poll(geometry).not.toBe(paused);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(flight.getByRole('button',{name:/Play/})).toBeVisible();
  expect(await flight.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  await expect(page.getByLabel('Sign-in code')).toHaveValue('123');
  await page.getByRole('button',{name:'Use a different email'}).click();
  await expect(page.getByLabel('Email address')).toHaveValue('studio@example.test');
  await expect(page.getByLabel('Email address')).toBeFocused();
});

test('system type and extra large text keep the dock and money usable without animation', async ({page}) => {
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({font:'system',intro:false,textSize:'larger',reduceMotion:true})));
  await page.setViewportSize({width: 320, height: 660});
  await page.goto('/#home');
  await expect(page.locator('.total-value')).toBeVisible();
  await expect(page.locator('h1').first()).toHaveCSS('font-family', /system-ui/);
  await expect(page.locator('.total-value')).toHaveCSS('font-variant-numeric', 'tabular-nums');
  expect(await noHorizontalOverflow(page)).toBeTruthy();
  const dock = page.locator('.dock');
  await expect(dock.locator('button')).toHaveCount(5);
  await dock.getByRole('button',{name:'Invoices'}).click();
  await expect(page.locator('main h1').first()).toHaveText('Invoices');
  expect(await dock.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  expect(await noHorizontalOverflow(page)).toBeTruthy();
});

test('headings stay rounded and relaxed across public pages and plan selection', async ({page}) => {
  for (const route of ['start','signin','premium']) {
    await page.goto('/#'+route);
    const title = page.locator('main h1').first();
    await expect(title).toBeVisible();
    const {weight, spacing} = await title.evaluate(el => {
      const css = getComputedStyle(el);
      return {weight:Number(css.fontWeight), spacing:parseFloat(css.letterSpacing) / parseFloat(css.fontSize)};
    });
    expect(weight).toBeLessThanOrEqual(700);
    expect(spacing).toBeGreaterThanOrEqual(-.035);
  }
});
