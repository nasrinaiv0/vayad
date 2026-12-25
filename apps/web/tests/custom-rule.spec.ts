import {expect,test,type Page} from '@playwright/test';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

const card=(page:Page,name:RegExp|string)=>page.getByRole('group',{name:'Invoice workflow'}).getByRole('button',{name});
const sheet=(page:Page)=>page.getByRole('dialog');
const save=(page:Page)=>sheet(page).getByRole('button',{name:'Save changes'}).click();
const results=(page:Page)=>page.locator('[aria-labelledby="group-test"]');
const schedule=(page:Page)=>page.locator('[aria-labelledby="group-schedule"]');

test('two steps too close together are named on the step, and the test dates stay',async({page})=>{
  await page.goto('/#settings/automation');
  await schedule(page).getByText('Advanced').click();
  const when=schedule(page).getByLabel('Approval time (UTC)');
  await when.fill('2027-01-04T16:30');
  await card(page,/^Due today/).click();
  await sheet(page).getByLabel('Before or after').selectOption('before');
  await sheet(page).getByLabel('Days',{exact:true}).fill('2');
  await sheet(page).getByLabel('Local time').fill('10:00');
  await save(page);
  await card(page,/^3 days before/).click();
  await sheet(page).getByLabel('Local time').fill('18:00');
  await save(page);
  const close=card(page,/^2 days before.*Needs a change/);
  await expect(close).toBeVisible();
  await close.click();
  await expect(sheet(page).getByRole('alert')).toContainText('is too close to step 1');
  await sheet(page).getByLabel('Days',{exact:true}).fill('1');
  await expect(sheet(page).getByRole('alert')).toHaveCount(0);
  await save(page);
  await expect(page.locator('.map-step[data-problem]')).toHaveCount(0);
  await expect(schedule(page).locator('.timeline li')).toHaveCount(4);
  await expect(when).toHaveValue('2027-01-04T16:30');
});

test('adding steps stays within the service limits and gives focus to each new step',async({page})=>{
  const failed:number[]=[];
  page.on('response',r=>{if(r.url().endsWith('/automation/preview') && r.status()===422)failed.push(r.status());});
  await page.goto('/#settings/automation');
  const timeline=schedule(page).locator('.timeline li');
  const end=page.locator('.map-chain .map-plus').last();
  for(let number=5;number<=12;number++){
    await end.click();
    await sheet(page).getByRole('button',{name:/^Wait or date/}).click();
    await expect(page.locator('.map-step').last()).toBeFocused();
    await expect(timeline).toHaveCount(number);
  }
  await end.click();
  await expect(sheet(page).getByRole('alert')).toContainText('up to 12 steps');
  await expect(sheet(page).locator('.step-choice')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // One step holds six checks at most, and says so when it is full.
  await card(page,/^Due today/).click();
  const add=sheet(page).getByRole('button',{name:'Add a check'});
  for(let number=2;number<=6;number++){
    await add.click();
    await expect(sheet(page).getByLabel(`Check ${number}`,{exact:true})).toBeFocused();
  }
  await expect(add).toBeDisabled();
  await expect(sheet(page)).toContainText('up to 6 checks');
  await sheet(page).getByRole('button',{name:'Remove check 6'}).click();
  await expect(add).toBeEnabled();
  await save(page);
  await expect(timeline).toHaveCount(12);
  expect(failed).toEqual([]);
});

test('a step says when it runs and what it does, in plain words at every width',async({page})=>{
  await page.goto('/#automation');
  await card(page,/^3 days before/).click();
  const dialog=sheet(page);
  await expect(dialog).toContainText('Runs 3 days before the due date at 09:00, Asia/Manila time.');
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    expect(await dialog.evaluate(el=>[...el.querySelectorAll<HTMLElement>('button,select,input')].filter(control=>{
      const box=control.getBoundingClientRect(),frame=el.getBoundingClientRect();
      return box.height<44 || box.left<frame.left || box.right>frame.right;
    }).map(control=>control.getAttribute('aria-label') ?? control.textContent))).toEqual([]);
    expect(await dialog.evaluate(el=>el.scrollWidth-el.clientWidth)).toBe(0);
  }
  await dialog.getByLabel('Days',{exact:true}).fill('4');
  await dialog.getByLabel('Check 1 action').selectOption('send_reminder');
  await expect(dialog).toContainText('Runs 4 days before the due date');
  const checks=dialog.getByRole('combobox',{name:/^Check \d$/});
  const count=await checks.count();
  await dialog.getByRole('button',{name:'Add a check'}).click();
  await expect(checks).toHaveCount(count+1);
  await dialog.getByRole('button',{name:'Remove check '+(count+1)}).click();
  await expect(checks).toHaveCount(count);
  await save(page);
  await expect(card(page,/^4 days before/)).toBeVisible();
});

test('clearing Days keeps the direction and a new check is unique',async({page})=>{
  await page.goto('/#settings/automation');
  await card(page,/^3 days before/).click();
  const dialog=sheet(page),days=dialog.getByLabel('Days',{exact:true}),direction=dialog.getByLabel('Before or after');
  await days.clear();
  await expect(days).toHaveValue('');
  await days.fill('8');
  await expect(direction).toHaveValue('before');
  await dialog.getByRole('button',{name:'Add a check'}).click();
  await expect(dialog.getByLabel('Check 2',{exact:true})).toBeFocused();
  await dialog.getByRole('button',{name:'Add a check'}).click();
  const choices=await dialog.getByRole('combobox',{name:/^Check \d$/}).evaluateAll(els=>els.map(el=>(el as HTMLSelectElement).value));
  expect(choices).toHaveLength(3);
  expect(new Set(choices).size).toBe(3);
  await direction.selectOption('on');
  await expect(dialog).toContainText('Runs on the due date');
  await expect(days).toHaveValue('0');
  await direction.selectOption('after');
  await expect(days).toHaveValue('1');
  await expect(dialog).toContainText('Runs 1 day after the due date');
});

test('a step previews its own action and never reminds after payment',async({page})=>{
  await page.goto('/#settings/automation');
  await card(page,/^3 days before/).click();
  await sheet(page).getByRole('button',{name:'Remove check 1'}).click();
  await sheet(page).getByLabel('Every time').selectOption('send_reminder');
  await save(page);
  const first=results(page).locator('li').first();
  await expect(first).toContainText('Send a reminder');
  await expect(first).toContainText('Would send');
  await results(page).getByRole('radio',{name:'Paid',exact:true}).click();
  await expect(first).toContainText('Blocked · invoice paid');
  await expect(results(page).getByText('Would send')).toHaveCount(0);
});

test('a partial-payment check can take priority over the general reminder',async({page})=>{
  await page.goto('/#automation');
  await card(page,/^3 days before/).click();
  const dialog=sheet(page),first=results(page).locator('li').first();
  await dialog.getByRole('button',{name:'Add a check'}).click();
  await dialog.getByLabel('Check 2',{exact:true}).selectOption('partial');
  await expect(dialog).toContainText('can match first. Move this up');
  await dialog.getByRole('button',{name:'Move check 2 up'}).click();
  await expect(dialog.getByLabel('Check 1',{exact:true})).toBeFocused();
  await expect(dialog.getByLabel('Check 1',{exact:true})).toHaveValue('partial');
  await expect(dialog.getByLabel('Check 1 action')).toHaveValue('request_review');
  await expect(dialog).not.toContainText('can match first');
  await save(page);
  // The step now fans out on the map: If, Else if, Else.
  await expect(page.locator('.map-branch')).toHaveText([/^If.*Part paid.*Ask me/,/^Else if.*Still owed.*Send/,/^Else.*No match.*Note/]);
  await results(page).getByRole('radio',{name:'Partly paid'}).click();
  await expect(first).toContainText('Condition 1 · Ask me to review');
  await results(page).getByRole('radio',{name:'Unpaid',exact:true}).click();
  await expect(first).toContainText('Condition 2 · Send the invoice');
});

test('a missed stop leaves the next reminder available while an executed stop closes it',async({page})=>{
  await page.goto('/#settings/automation');
  await card(page,/^3 days before/).click();
  await sheet(page).getByLabel('Check 1 action').selectOption('stop');
  await save(page);
  const preview=schedule(page),rows=results(page).locator('.sim-list li');
  await preview.getByText('Advanced').click();
  await preview.getByLabel('Issue date').fill('2027-01-03');
  await preview.getByLabel('Due date').fill('2027-01-20');
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-19T00:00');
  await expect(rows.first()).toContainText('missed run');
  await expect(rows.nth(1)).toContainText('Would send');
  await preview.getByLabel('Approval time (UTC)').fill('2027-01-14T00:00');
  await expect(rows.first()).toContainText('Stop here');
  await expect(rows.nth(1)).toContainText('Stopped earlier');
  await expect(rows.filter({hasText:'Would send'})).toHaveCount(0);
});

test('what holds a message is said in plain language and large balances use the draft currency',async({page})=>{
  await page.goto('/#settings/automation');
  await card(page,/^3 days before/).click();
  const dialog=sheet(page),check=dialog.getByLabel('Check 1',{exact:true});
  await expect(check.locator('option[value=large]')).toHaveText('More than ₱10,000 is due');
  await check.selectOption('reply');
  await expect(dialog).toContainText('A reply holds every message, so this one won’t go out.');
  await page.keyboard.press('Escape');
  await results(page).getByLabel('Other situations').selectOption('disconnected');
  await expect(results(page).getByRole('status')).toContainText('Reconnect email');
  await expect(results(page).getByText('Would send')).toHaveCount(0);
});

test('automation controls use a soft fill and keep keyboard focus visible without a rim',async({page})=>{
  await page.goto('/#automation');
  await card(page,/^Due today/).click();
  const field=page.getByLabel('Local time');
  await field.click();
  await expect(field).toHaveCSS('border-top-width','0px');
  await expect(field).toHaveCSS('outline-style','none');
  await expect(field).toHaveCSS('box-shadow','none');
  const days=page.getByLabel('Days',{exact:true});
  await days.click();
  await expect(days).toHaveCSS('border-top-width','0px');
  await expect(days).toHaveCSS('box-shadow','none');
  await page.keyboard.press('Tab');
  const before=page.getByLabel('Before or after');
  await expect(before).toBeFocused();
  await expect(before).not.toHaveCSS('box-shadow','none');
  await expect(before).toHaveCSS('outline-style','none');
});
