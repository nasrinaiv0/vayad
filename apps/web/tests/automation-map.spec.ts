import {expect,test} from '@playwright/test';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

test('one folder branches to reminders, clients and collection outcomes',async({page})=>{
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  await expect(map).toBeVisible();
  const stages=map.getByRole('group',{name:'Reminder dates'});
  await expect(stages.locator('.map-step')).toHaveCount(3);
  // A round plus before, between and after the dates.
  await expect(stages.locator('.map-plus')).toHaveCount(4);
  await expect(map.getByRole('button',{name:/Invoice folders/})).toHaveCount(1);
  await expect(map.getByRole('button',{name:/Choose clients/})).toBeVisible();
  await expect(map).not.toContainText('Client 1');
  for(const width of [320,390,834,1440]){
    await page.setViewportSize({width,height:844});
    const layout=await map.evaluate(el=>{
      const box=(q:string)=>el.querySelector(q)!.getBoundingClientRect();
      const timing=[...el.querySelectorAll('.map-timing .map-step')].map(t=>t.getBoundingClientRect());
      return {fits: (view=>view.scrollWidth<=view.clientWidth+1)(el.closest('.map-view')!),oneRow:timing.every(t=>t.top===timing[0]!.top && t.width>=44 && t.height>=44),
        order:box('.map-source').bottom<timing[0]!.top && timing[0]!.bottom<box('.map-clients').top &&
          box('.map-clients').bottom<box('.map-decision').top && box('.map-decision').bottom<box('.map-outcomes').top};
    });
    expect(layout).toEqual({fits:true,oneRow:true,order:true});
  }
  await stages.getByRole('button',{name:/^Due today/}).click();
  const dialog=page.getByRole('dialog');
  await dialog.getByLabel('Local time').fill('14:15');
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(stages).toContainText('14:15');
  await stages.getByRole('button',{name:/^7 days overdue/}).click();
  await expect(dialog).toContainText('7 days after');
  await dialog.getByRole('button',{name:'Cancel'}).click();
  await expect(map.getByRole('button',{name:'Continue',exact:true})).toHaveCount(0);
  await expect(map.getByRole('group',{name:'Collection outcomes'}).locator('.map-outcome')).toHaveCount(3);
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
  await expect(map.locator('.map-timing .map-step').first()).not.toHaveCSS('box-shadow','none');
  const paths=map.locator('g.map-wires');
  await expect(paths).toHaveCount(5);
  await expect(map).toHaveAttribute('data-path','outstanding');
  for (const wires of await paths.all()){
    const pulse=wires.locator('.map-pulse').first();
    await expect(pulse).toHaveCSS('animation-iteration-count','infinite');
    await expect(pulse).not.toHaveCSS('animation-name','none');
  }
  const trace=paths.first().locator('.map-pulse').first();
  // Sample the moving part of each pulse. Polling a random instant can miss
  // the short sweep between the other four stages on a busy device.
  const sweeps=await map.locator('.map-wires').evaluateAll(wires=>wires.map(wire=>{
    const pulse=wire.querySelector('.map-pulse')!;
    const animation=pulse.getAnimations()[0]!;
    const {delay=0,duration}=animation.effect!.getComputedTiming();
    const running=animation.playState==='running';
    animation.pause();
    animation.currentTime=delay+Number(duration)*.04;
    const start=parseFloat(getComputedStyle(pulse).strokeDashoffset);
    animation.currentTime=delay+Number(duration)*.13;
    const end=parseFloat(getComputedStyle(pulse).strokeDashoffset);
    const visible=Number(getComputedStyle(pulse).opacity)>.8;
    animation.play();
    return {delay,running,visible,forward:end<start};
  }));
  expect(sweeps.every((s,i)=>s.running&&s.visible&&s.forward&&(!i||s.delay>sweeps[i-1]!.delay))).toBe(true);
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
  const boxes=map.locator('button[aria-haspopup="dialog"]:not(.map-plus)');
  await expect(boxes).toHaveCount(11);
  for (const box of await boxes.all()) {
    await box.focus();
    await box.press('Enter');
    await expect(sheet).toHaveCount(1);
    await expect(sheet.getByRole('button',{name:/Save changes|Test this path/})).toBeEnabled();
    await sheet.getByRole('button',{name:'Cancel'}).click();
    await expect(sheet).toHaveCount(0);
    await expect(box).toBeFocused();
  }
  const reminder=map.getByRole('button',{name:/^Due today/});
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

test('the selected outcome lights only its own connector and never schedules a message',async({page})=>{
  const writes:string[]=[];
  const forecasts=Array<{rule:{steps:{name:string}[]};facts:{payment_status:string}}>();
  page.on('request',request=>{
    if(request.method()!=='POST' || !request.url().includes('/automation/'))return;
    if(request.url().endsWith('/automation/preview')) forecasts.push(request.postDataJSON());
    else writes.push(request.url());
  });
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  const results=page.locator('[aria-labelledby="group-test"]');
  const dialog=page.getByRole('dialog');
  await expect(map).toHaveAttribute('data-path','outstanding');
  await expect(results.getByText('Would send')).toHaveCount(4);
  await expect(results).toContainText('Day 7');
  await expect(results).toContainText('Day 30');
  const finalWires=map.locator('[data-stage="5"] g');
  await expect(finalWires.nth(2).locator('.map-pulse')).toHaveCount(1);
  await map.getByRole('button',{name:/^Paid in full/}).click();
  await dialog.getByRole('button',{name:'Test this path'}).click();
  await expect(map).toHaveAttribute('data-path','paid');
  await expect(results.getByText('Would send')).toHaveCount(0);
  await expect(results).not.toContainText('Day 7');
  await expect(finalWires.nth(0).locator('.map-pulse')).toHaveCount(1);
  await expect(finalWires.nth(2).locator('.map-pulse')).toHaveCount(0);
  expect(forecasts.at(-1)?.facts.payment_status).toBe('paid');
  await map.getByRole('button',{name:/^Needs review/}).click();
  await dialog.getByLabel('Reason for review').selectOption('proof');
  await dialog.getByRole('button',{name:'Test this path'}).click();
  await expect(map).toHaveAttribute('data-path','review');
  await expect(finalWires.nth(1).locator('.map-pulse')).toHaveCount(1);
  await expect(results.getByText('Would send')).toHaveCount(0);
  await expect(results).toContainText('Proof pending');
  await results.getByRole('radio',{name:'Partly paid'}).click();
  await expect(map).toHaveAttribute('data-path','outstanding');
  await map.getByRole('button',{name:/Still due/}).click();
  await dialog.getByLabel('Local time').fill('14:50');
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(page.locator('#group-preview .timeline')).toContainText('14:50');
  await map.getByRole('button',{name:/Check payment/}).click();
  await dialog.getByLabel(/Maximum sends/).fill('1');
  await dialog.getByRole('button',{name:'Save changes'}).click();
  await expect(results.getByText('Would send')).toHaveCount(1);
  await expect(results).toContainText('send limit reached');
  await expect(map.locator('[data-stage="1"] .map-pulse')).toHaveCount(1);
  await expect(map.locator('[data-stage="2"] .map-pulse')).toHaveCount(1);
  await expect(map.getByRole('button',{name:/Still due/})).toContainText('Limit met');
  expect(writes).toEqual([]);
});

test('editing the last reminder preserves a payment test until the user chooses a new scenario',async({page})=>{
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  await map.getByRole('button',{name:/^Paid in full/}).click();
  await page.getByRole('button',{name:'Test this path'}).click();
  await expect(map).toHaveAttribute('data-path','paid');
  await map.getByRole('button',{name:/Still due/}).click();
  await page.getByLabel('Local time').fill('12:35');
  await page.getByRole('button',{name:'Save changes'}).click();
  await expect(page.locator('#group-preview .timeline')).toContainText('12:35');
  await expect(map).toHaveAttribute('data-path','paid');
  await expect(page.getByText('Would send')).toHaveCount(0);
  await map.getByRole('button',{name:/Still due/}).click();
  await page.getByRole('button',{name:'Test unpaid path'}).click();
  await expect(map).toHaveAttribute('data-path','outstanding');
  await expect(page.getByText('Would send')).toHaveCount(4);
});

test('a broken forecast cannot leave stale routes or would-send badges on screen',async({page})=>{
  await page.goto('/#automation');
  const map=page.getByRole('group',{name:'Invoice workflow'});
  await expect(map).toHaveAttribute('data-path','outstanding');
  await page.route('**/api/v1/automation/preview',async route=>{
    const result=await route.fetch();
    const body=await result.json();
    body.simulation[0].step_index=1;
    await route.fulfill({response:result,json:body});
  });
  await page.getByRole('radio',{name:'Paid',exact:true}).click();
  await expect(page.locator('#group-preview').getByRole('alert')).toContainText('Preview unavailable');
  await expect(map.locator('.map-pulse')).toHaveCount(0);
  await expect(page.getByText('Would send')).toHaveCount(0);
  await page.unroute('**/api/v1/automation/preview');
  await page.locator('#group-preview').getByRole('button',{name:'Retry'}).click();
  await expect(map).toHaveAttribute('data-path','paid');
});
