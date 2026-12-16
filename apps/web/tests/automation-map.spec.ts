import {expect,test} from '@playwright/test';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

test('one folder branches to three reminders, then clients and Continue',async({page})=>{
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  await expect(map).toBeVisible();
  const stages=map.getByRole('group',{name:'Reminder dates'});
  await expect(stages.getByRole('button')).toHaveCount(3);
  await expect(map.getByRole('button',{name:/Invoice folders/})).toHaveCount(1);
  await expect(map.getByRole('button',{name:/Choose clients/})).toBeVisible();
  await expect(map).not.toContainText('Client 1');
  for(const width of [320,390,834,1440]){
    await page.setViewportSize({width,height:844});
    const layout=await map.evaluate(el=>{
      const box=(q:string)=>el.querySelector(q)!.getBoundingClientRect();
      const timing=[...el.querySelectorAll('.map-timing button')].map(t=>t.getBoundingClientRect());
      return {fits: el.scrollWidth<=el.clientWidth+1,oneRow:timing.every(t=>t.top===timing[0]!.top && t.width>=44 && t.height>=44),
        order:box('.map-source').bottom<timing[0]!.top && timing[0]!.bottom<box('.map-clients').top &&
          box('.map-clients').bottom<box('.map-continue').top};
    });
    expect(layout).toEqual({fits:true,oneRow:true,order:true});
  }
  await stages.getByRole('button',{name:/Due today/}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Local time').fill('14:15');
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(stages).toContainText('14:15');
  await stages.getByRole('button',{name:/7 days overdue/}).click();
  await expect(dialog).toContainText('7 days after');
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await map.getByRole('button',{name:'Continue',exact:true}).click();
  await expect(page.locator('#group-preview')).toBeFocused();
  await expect(page.locator('#group-preview')).toContainText('14:15');
});

test('email timing stays in its own card on small phones',async({page})=>{
  await page.goto('/#invoices/new');
  const card=page.locator('.invoice-schedule');
  await card.locator('summary').click();
  await card.getByLabel('Email time').fill('16:30');
  await expect(card.locator('time')).toBeVisible();
  for(const width of [320,375,390,430,844]){
    await page.setViewportSize({width,height:844});
    expect(await card.evaluate(el=>{
      const box=el.getBoundingClientRect();
      return [...el.querySelectorAll('select,input')].every(i=>{
        const field=i.getBoundingClientRect();
        return field.right<box.right-6 && field.left>box.left+6 && field.height>=44;
      });
    })).toBe(true);
  }
  await expect(card.getByRole('status')).toContainText('No email is queued or sent.');
});

test('the dotted canvas traces the route and respects both motion preferences',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  await expect(page.locator('.flow-canvas')).toHaveCSS('background-image',/radial-gradient/);
  await expect(map.locator('.map-timing button').first()).not.toHaveCSS('box-shadow','none');
  const paths=map.locator('svg.map-wires');
  await expect(paths).toHaveCount(4);
  for (const wires of await paths.all()){
    const pulse=wires.locator('.map-pulse').first();
    await expect(pulse).toHaveCSS('animation-iteration-count','infinite');
    await expect(pulse).not.toHaveCSS('animation-name','none');
  }
  const trace=paths.first().locator('.map-pulse').first();
  const initial=await trace.evaluate(e=>getComputedStyle(e).strokeDashoffset);
  await expect.poll(()=>trace.evaluate(e=>getComputedStyle(e).strokeDashoffset)).not.toBe(initial);
  await page.emulateMedia({reducedMotion:'reduce'});
  await expect(trace).toHaveCSS('animation-name','none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.goto('/#settings/motion');
  await page.getByRole('switch',{name:'Reduce motion'}).click();
  await page.goto('/#automation');
  await expect(trace).toHaveCSS('animation-name','none');
});

test('each workflow box opens its own sheet and only Save changes updates its value',async({page})=>{
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  const sheet=page.getByRole('dialog');
  const boxes=map.locator('button[aria-haspopup="dialog"]');
  await expect(boxes).toHaveCount(7);
  for (const box of await boxes.all()) {
    await box.focus();
    await box.press('Enter');
    await expect(sheet).toHaveCount(1);
    await expect(sheet.getByRole('button',{name:'Save changes'})).toBeEnabled();
    await sheet.getByRole('button',{name:'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(box).toBeFocused();
  }
  const reminder=map.getByRole('button',{name:/Due today/});
  await reminder.click();
  await expect(sheet.getByLabel('Reminder name')).toBeVisible();
  await sheet.getByLabel('Reminder name').fill('Due this morning');
  await sheet.getByLabel('Local time').fill('10:45');
  await sheet.getByRole('button',{name:'Cancel'}).click();
  await expect(reminder).toContainText('09:00');
  await reminder.click();
  await sheet.getByLabel('Reminder name').fill('Due this morning');
  await sheet.getByLabel('Local time').fill('10:45');
  await sheet.getByRole('button',{name:'Save changes'}).click();
  await expect(reminder).toContainText('10:45');
  await reminder.click();
  await expect(sheet.getByLabel('Reminder name')).toHaveValue('Due this morning');
});
