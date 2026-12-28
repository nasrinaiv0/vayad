import {expect, test} from '@playwright/test';

test('larger text fits the sign-in page and email code step', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({textSize: 'larger', intro: false})));
  await page.route('https://vayad-fixture.supabase.co/**', route => route.fulfill({json: {}}));
  const sizes = [[320, 568], [844, 390], [1440, 1024]] as const;
  const checkWidth = async () => {
    const overflow = await page.locator('main').evaluate(main => [main, ...main.querySelectorAll('.arrival, .arrival-head, .access-panel, .signin-step, .otp-step, .automation-flight')]
      .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
    expect(overflow).toEqual([]);
  };

  await page.goto('/#signin');
  const email = page.getByLabel('Email address');
  await email.waitFor();
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkWidth();
    const mascot = await page.locator('.access-aries').boundingBox();
    const card = await page.locator('.access-panel').boundingBox();
    if (mascot) expect(mascot.y).toBeGreaterThanOrEqual(card!.y);
  }
  await page.setViewportSize({width:1024, height:600});
  const scene = await page.locator('.access-art').boundingBox();
  const sky = await page.locator('.access-sky').boundingBox();
  expect(sky!.width).toBeGreaterThan(scene!.width * .6);
  expect(sky!.width).toBeLessThanOrEqual(scene!.width);
  await email.fill('long-studio-name-for-a-compact-screen@example.test');
  await page.getByRole('button', {name: 'Email me a sign-in code'}).click();
  await page.getByLabel('Sign-in code').fill('123');
  for (const [width, height] of sizes) {
    await page.setViewportSize({width, height});
    await checkWidth();
    await page.getByRole('button', {name: 'Privacy Policy'}).scrollIntoViewIfNeeded();
    await expect(page.getByRole('button', {name: 'Privacy Policy'})).toBeInViewport({ratio: 1});
  }
});

test('short phones keep both legal links visible with larger text', async ({page}) => {
  await page.setViewportSize({width: 390, height: 664});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({textSize: 'larger', intro: false})));
  await page.goto('/#signin');
  await page.getByLabel('Email address').waitFor();
  await page.evaluate(() => document.fonts.ready);
  for (const name of ['Terms of Service', 'Privacy Policy']) {
    await expect(page.getByRole('button', {name, exact: true})).toBeInViewport({ratio: 1});
  }
  const logo = await page.getByRole('button', {name: 'Vayad home'}).boundingBox();
  const heading = await page.getByRole('heading', {name: 'Sign in to Vayad'}).boundingBox();
  expect(logo!.width).toBeGreaterThanOrEqual(44);
  expect(logo!.x + logo!.width).toBeLessThanOrEqual(heading!.x);
  expect(Math.abs(logo!.y - heading!.y)).toBeLessThan(2);
  await page.getByRole('button', {name:'Use a password'}).click();
  await page.getByLabel('Password', {exact:true}).waitFor();
  const mark = await page.getByRole('button', {name:'Vayad home'}).boundingBox();
  const title = await page.getByRole('heading', {name:'Sign in to Vayad'}).boundingBox();
  expect(Math.abs(mark!.y - title!.y)).toBeLessThan(2);
});

for (const [width,height] of [[320,568],[390,664],[430,764],[844,390],[834,1112],[1280,720],[1440,900]] as const) {
  test(`sign-in controls fit at ${width}×${height}`, async ({page})=>{
    await page.setViewportSize({width,height});
    await page.goto('/#signin');
    await page.getByLabel('Email address').waitFor();
    await page.evaluate(()=>document.fonts.ready);
    expect(await page.locator('main').evaluate(main=>main.scrollWidth<=main.clientWidth)).toBe(true);
    for (const name of ['Continue with Apple','Continue with Google','Email me a sign-in code','Privacy Policy']) {
      const button=page.getByRole('button',{name,exact:true});
      if(height<660) await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ratio:1});
    }
    await expect(page.getByText(/guest|sample draft/i)).toHaveCount(0);
  });
}
