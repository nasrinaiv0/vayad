import {test,expect} from '@playwright/test';

test.use({viewport:{width:390,height:844}});
test('back returns to the initiating workflow without adding a Settings loop',async ({page})=>{
  await page.goto('/#home');
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Automation'}).click();
  await page.getByRole('button',{name:'Recurring invoices'}).click();
  const back = page.locator('.back-header .back-button');
  await back.hover();
  await expect(back).toHaveCSS('background-color','rgba(0, 0, 0, 0)');
  await back.click();
  await expect(page).toHaveURL(/#automation$/);
  await page.goBack();
  await expect(page).toHaveURL(/#home$/);
});

test('plan policy returns to the plan comparison, including after refresh',async ({page})=>{
  await page.goto('/#premium');
  await page.getByRole('button',{name:'Privacy',exact:true}).click();
  await page.reload();
  await page.locator('.back-header .back-button').click();
  await expect(page).toHaveURL(/#premium$/);
  await expect(page.getByRole('table',{name:'Compare plans'})).toContainText('Free');
});

test('weather is opt-in, coarse, reversible and independent of invoice data',async ({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:14.60342,longitude:120.98239});
  const queries:string[]=[];
  await page.route('https://api.met.no/**',route=>{
    queries.push(route.request().url());
    return route.fulfill({json:{properties:{timeseries:[{data:{next_1_hours:{summary:{symbol_code:'rain'}}}}]}}});
  });
  await page.goto('/#settings/theme');
  const toggle=page.getByRole('switch',{name:'Local weather'});
  await expect(toggle).not.toBeChecked();
  expect(queries).toHaveLength(0);
  await toggle.click();
  await expect(page.locator('.weather-scene')).toHaveAttribute('data-sky','rain');
  expect(queries).toEqual(['https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=14.6&lon=121.0']);
  await toggle.click();
  await expect(page.locator('.weather-scene')).toHaveCount(0);
});

test('location refusal leaves the default background and the rest of Settings usable',async ({page})=>{
  await page.addInitScript(()=>Object.defineProperty(navigator,'geolocation',{value:{
    getCurrentPosition:(_:unknown,deny:(error:{code:number})=>void)=>deny({code:1})
  }}));
  await page.goto('/#settings/theme');
  const toggle=page.getByRole('switch',{name:'Local weather'});
  await toggle.click();
  await expect(page.getByText(/Location access is off/)).toBeVisible();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.weather-scene')).toHaveCount(0);
  await page.getByRole('radio',{name:'Dark'}).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme','dark');
});

test('automation dates reject a backwards range and recover without a stale timeline',async ({page})=>{
  await page.goto('/#automation');
  const preview=page.locator('#group-preview');
  await preview.getByLabel('Issue date').fill('2027-01-06');
  await preview.getByLabel('Due date').fill('2027-01-05');
  await expect(preview.getByText('Due date must be on or after the issue date.')).toBeVisible();
  await expect(preview.locator('.timeline')).toHaveCount(0);
  await preview.getByLabel('Due date').fill('2027-01-20');
  await expect(preview.locator('.timeline')).toContainText('17 Jan');
});

test('opening recurring invoices and returning preserves a plan in progress',async ({page})=>{
  await page.goto('/#automation');
  await page.getByRole('button',{name:/^Details/}).click();
  await page.getByLabel('Workflow name').fill('Overdue follow-up');
  await page.getByRole('button',{name:'Save changes'}).click();
  await page.getByRole('button',{name:'Recurring invoices'}).click();
  await page.locator('.back-header .back-button').click();
  await expect(page.getByRole('heading',{name:'Overdue follow-up'})).toBeVisible();
  await page.getByRole('button',{name:'Undo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Group Invoice Collection'})).toBeVisible();
});

test('the comparison updates and an enlarged invoice can be dismissed',async ({page})=>{
  await page.goto('/#premium');
  await page.getByRole('radio',{name:/Monthly/}).click();
  await expect(page.getByRole('table',{name:'Compare plans'})).toContainText('Monthly');
  await page.getByRole('button',{name:'Enlarge Imperial Navy'}).click();
  await expect(page.getByRole('dialog',{name:'Imperial Navy'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Enlarge Imperial Navy'})).toBeFocused();
});

test('malformed schedule times cannot be shown as a valid plan',async ({page})=>{
  await page.route('**/api/v1/automation/group-collection/template',r=>r.fulfill({json:{
    name:'Draft',timezone:'UTC',steps:[{name:'First',schedule:{anchor:'due_date',offset_days:3,local_time:'27:30'}}]
  }}));
  await page.goto('/#automation');
  await expect(page.locator('.automation-page').getByRole('alert')).toContainText('Could not load the collection schedule');
  await page.unroute('**/api/v1/automation/group-collection/template');
  await page.getByRole('button',{name:'Try again'}).click();
  await expect(page.getByRole('group',{name:'Invoice workflow'})).toBeVisible();
});

test('dock stays flat while the held icon grows and a switch has a full touch target', async ({page})=>{
  await page.goto('/#home');
  const dock=page.locator('.dock');
  await expect(dock).toBeVisible();
  const style=await dock.locator('.dock-pill').evaluate(el=>{
    const pill=getComputedStyle(el);
    return [pill.backgroundImage,pill.boxShadow];
  });
  expect(style).toEqual(['none','none']);
  const automation=dock.getByRole('button',{name:'Automation'});
  await automation.hover();
  const width=await automation.locator('.dock-icon').evaluate(el=>el.getBoundingClientRect().width);
  await page.mouse.down();
  await expect.poll(()=>automation.locator('.dock-icon').evaluate(el=>el.getBoundingClientRect().width)).toBeGreaterThan(width*1.08);
  await page.mouse.up();
  await page.goto('/#settings/theme');
  const toggle=page.getByRole('switch',{name:'Local weather'});
  expect((await toggle.boundingBox())?.height).toBeGreaterThanOrEqual(44);
});

test('vertical scrollbars stay hidden while pages, settings and dialogs scroll normally',async ({page})=>{
  await page.setViewportSize({width:375,height:480});
  await page.goto('/#premium');
  await expect(page.getByRole('heading',{name:'Compare plans'})).toBeVisible();
  const content = page.locator('main.content');
  await expect(content).toHaveCSS('scrollbar-width','none');
  await expect(page.locator('html')).toHaveCSS('scrollbar-width','none');
  await page.mouse.move(240,300);
  await page.mouse.wheel(0,600);
  await expect.poll(()=>content.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await page.goto('/#settings');
  const settings = page.locator('.settings-scroll');
  await expect(settings).toHaveCSS('scrollbar-width','none');
  await settings.focus();
  await page.keyboard.press('End');
  await expect.poll(()=>settings.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop)).toBeLessThan(2);
  await page.goto('/#premium');
  await page.getByRole('button',{name:/Enlarge/}).first().click();
  const sheet=page.locator('dialog[open]');
  await expect(sheet).toHaveCSS('scrollbar-width','none');
  await expect.poll(()=>sheet.evaluate(el=>el.scrollHeight-el.clientHeight)).toBeGreaterThan(0);
  await sheet.evaluate(el=>el.scrollTop=el.scrollHeight);
  await expect.poll(()=>sheet.evaluate(el=>el.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
});

test('revoking location cancels the weather scene and any refresh',async({page,context})=>{
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({latitude:14.6,longitude:121.0});
  let forecasts=0;
  await page.route('https://api.met.no/**',route=>{
    forecasts++;
    return route.fulfill({json:{properties:{timeseries:[{data:{next_1_hours:{summary:{symbol_code:'rain'}}}}]}}});
  });
  await page.clock.install();
  await page.goto('/#settings/theme');
  const toggle=page.getByRole('switch',{name:'Local weather'});
  await toggle.click();
  await expect(page.locator('.weather-scene')).toHaveAttribute('data-sky','rain');
  await context.clearPermissions();
  await expect(toggle).not.toBeChecked();
  await expect(page.locator('.weather-scene')).toHaveCount(0);
  await page.clock.fastForward(3601000);
  expect(forecasts).toBe(1);
});
