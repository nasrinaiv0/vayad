import {expect,test} from '@playwright/test';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

test('a timing clash names both steps and never replaces the test dates',async({page})=>{
  const duplicates:string[]=[];
  page.on('request',request=>{
    if(!request.url().endsWith('/automation/preview'))return;
    const {rule}=request.postDataJSON();
    const slots=rule.steps.map((step:{schedule:unknown})=>JSON.stringify(step.schedule));
    if(new Set(slots).size!==slots.length)duplicates.push(rule.name);
  });
  await page.goto('/#settings/automation');
  const preview=page.locator('[aria-labelledby="preview-title"]');
  const when=preview.getByLabel('Approval time (UTC)');
  await when.fill('2027-01-04T16:30');
  const days=page.getByLabel('Step 1 days');
  await days.fill('1');
  await expect(page.locator('.step-fields:visible')).toContainText('Same time as step 2');
  await expect(preview.getByRole('alert')).toContainText('Steps 1 and 2');
  await expect(page.locator('.sim-list')).toHaveCount(0);
  await days.fill('4');
  await expect(preview.locator('.timeline li')).toHaveCount(5);
  await expect(when).toHaveValue('2027-01-04T16:30');
  expect(duplicates).toEqual([]);
});

test('adding steps stays within the service limits and gives focus to each new step',async({page})=>{
  const failed:number[]=[];
  page.on('response',r=>{if(r.url().endsWith('/automation/preview') && r.status()===422)failed.push(r.status());});
  await page.goto('/#settings/automation');
  await page.getByRole('button',{name:/Final scheduled reminder/}).click();
  await page.getByLabel('Step 5 days').fill('120');
  const add=page.getByRole('button',{name:'Add step',exact:true});
  const current=page.locator('.step-fields:visible');
  const more=current.getByRole('button',{name:'Add condition'});
  const timeline=page.locator('[aria-labelledby="preview-title"] .timeline li');
  for(let number=6;number<=9;number++){
    await add.click();
    await expect(page.locator('.step-summary').nth(number-1)).toBeFocused();
  }
  await expect(timeline).toHaveCount(9);
  await more.click();
  await expect(more).toBeDisabled();
  await expect(current).toContainText('Remove a condition');
  await expect(timeline).toHaveCount(9);
  // At capacity a new step starts as a note. It must not silently email a client.
  await add.click();
  await expect(page.getByLabel('Step 10 otherwise')).toHaveValue('record_activity');
  await expect(more).toBeDisabled();
  await expect(timeline).toHaveCount(10);
  await page.locator('.step-summary').nth(8).click();
  await current.getByRole('button',{name:'Remove condition 2 from step 9'}).click();
  await expect(more).toBeEnabled();
  await page.locator('.step-summary').nth(9).click();
  await more.click();
  await expect(page.getByLabel('Step 10 condition 1')).toHaveValue('disputed');
  await expect(page.getByLabel('Step 10 condition 1').locator('option[value=unpaid]')).toBeDisabled();
  await expect(timeline).toHaveCount(10);
  expect(failed).toEqual([]);
});

test('Custom rules describe timing and actions, and center Add condition across screen sizes',async({page})=>{
  await page.goto('/#automation');
  await page.getByRole('radio',{name:'Custom rules'}).click();
  const step=page.locator('.step-fields:visible').first();
  await expect(step.getByText('When should it run?')).toBeVisible();
  await expect(step.getByText(/^(IF|THEN|ELSE IF|ELSE)$/)).toHaveCount(0);
  const add=step.getByRole('button',{name:'Add condition'});
  for(const width of [320,390,768,1440]){
    await page.setViewportSize({width,height:844});
    expect(await add.evaluate(el=>{
      const parent=el.closest('.step-fields')!.getBoundingClientRect(),child=el.getBoundingClientRect();
      return Math.abs(parent.x+parent.width/2-child.x-child.width/2)<1 && getComputedStyle(el).justifyContent==='center';
    })).toBe(true);
  }
  await page.getByLabel('Step 1 days').fill('4');
  await page.getByLabel('Step 1 action 1').selectOption('send_reminder');
  await expect(step.locator('.rule-sentence')).toContainText('4 days before');
  await expect(step.locator('.rule-sentence')).toContainText('send a reminder');
  const conditions=step.getByRole('combobox',{name:/^Step 1 condition/});
  const count=await conditions.count();
  await add.click();
  await expect(conditions).toHaveCount(count+1);
  await step.getByRole('button',{name:'Remove condition '+(count+1)+' from step 1'}).click();
  await expect(conditions).toHaveCount(count);
});

test('clearing Days keeps the direction and a new condition is unique',async({page})=>{
  await page.goto('/#settings/automation');
  const days=page.getByLabel('Step 1 days');
  await days.clear();
  await expect(days).toHaveValue('');
  await days.fill('8');
  await expect(page.getByLabel('Step 1 before or after')).toHaveValue('before');
  const step=page.locator('.step-fields:visible').first();
  await step.getByRole('button',{name:'Add condition'}).click();
  await expect(page.getByLabel('Step 1 condition 3')).toBeFocused();
  await step.getByRole('button',{name:'Add condition'}).click();
  const choices=await step.getByRole('combobox',{name:/^Step 1 condition/}).evaluateAll(
    els=>els.map(el=>(el as HTMLSelectElement).value));
  expect(new Set(choices).size).toBe(choices.length);
  await page.getByLabel('Step 1 before or after').selectOption('on');
  await expect(step.locator('.rule-sentence')).toContainText('On the due date');
  await expect(days).toHaveValue('0');
  await page.getByLabel('Step 1 before or after').selectOption('after');
  await expect(days).toHaveValue('1');
  await expect(step.locator('.rule-sentence')).toContainText('1 day after');
});

test('A new rule previews a specific action and retains payment protection',async({page})=>{
  await page.goto('/#settings/automation');
  const step=page.locator('.step-fields:visible').first();
  await step.getByRole('button',{name:'Remove condition 1 from step 1'}).click();
  await page.getByLabel('Step 1 action 1').selectOption('send_reminder');
  const check=page.locator('section[aria-labelledby="sim-title"]');
  await expect(check.locator('li').first()).toContainText('Send a reminder');
  await check.getByRole('radio',{name:'Paid',exact:true}).click();
  await expect(check.locator('li').first()).toContainText('No email');
  await expect(check.getByText('Would send')).toHaveCount(0);
  await expect(step.locator('.rule-sentence')).toContainText('send a reminder');
});

test('a partial-payment exception can take priority over the general reminder',async({page})=>{
  await page.goto('/#automation');
  await page.getByRole('radio',{name:'Custom rules'}).click();
  const step=page.locator('.step-fields:visible').first();
  const testResult=page.locator('[aria-labelledby="sim-title"]');
  await step.getByRole('button',{name:'Add condition'}).click();
  await expect(page.getByLabel('Step 1 condition 3')).toHaveValue('partial');
  await testResult.getByRole('radio',{name:'Partly paid'}).click();
  await expect(testResult.locator('li').first()).toContainText('Condition 2 · Send the invoice');
  await expect(step).toContainText('Money is still owed” can match first');
  await step.getByRole('button',{name:'Move condition 3 up in step 1'}).click();
  await expect(page.getByLabel('Step 1 condition 2')).toBeFocused();
  await expect(page.getByLabel('Step 1 condition 2')).toHaveValue('partial');
  await expect(page.getByLabel('Step 1 action 2')).toHaveValue('request_review');
  await expect(step).not.toContainText('Money is still owed” can match first');
  await expect(testResult.locator('li').first()).toContainText('Condition 2 · Ask me to review');
  await testResult.getByRole('radio',{name:'Unpaid',exact:true}).click();
  await expect(testResult.locator('li').first()).toContainText('Condition 3 · Send the invoice');
});

test('a missed stop leaves the next reminder available while an executed stop closes it',async({page})=>{
  await page.goto('/#settings/automation');
  await page.getByLabel('Step 1 action 2').selectOption('stop');
  const schedule=page.locator('[aria-labelledby="preview-title"]');
  const results=page.locator('[aria-labelledby="sim-title"] .sim-list li');
  await schedule.getByLabel('Issue date').fill('2027-01-03');
  await schedule.getByLabel('Due date').fill('2027-01-20');
  await schedule.getByLabel('Approval time (UTC)').fill('2027-01-19T00:00');
  await expect(results.first()).toContainText('missed run');
  await expect(results.nth(1)).toContainText('Would send');
  await schedule.getByLabel('Approval time (UTC)').fill('2027-01-14T00:00');
  await expect(results.first()).toContainText('Stop here');
  await expect(results.nth(1)).toContainText('Stopped earlier');
  await expect(results.filter({hasText:'Would send'})).toHaveCount(0);
});

test('contact holds are plain language and large balances use the draft currency',async({page})=>{
  await page.goto('/#settings/automation');
  const step=page.locator('.step-fields:visible').first();
  await page.getByLabel('Step 1 condition 2').selectOption('large');
  await expect(step.locator('.rule-sentence')).toContainText('₱10,000');
  await expect(step.locator('.rule-sentence')).not.toContainText('minor units');
  await page.getByLabel('Step 1 condition 2').selectOption('reply');
  await expect(step.locator('.rule-sentence')).toContainText('blocks');
  const preview=page.locator('[aria-labelledby="sim-title"]');
  await preview.getByLabel('Other situations').selectOption('disconnected');
  await expect(preview.getByRole('status')).toContainText('Reconnect email');
  await expect(preview.getByText('Would send')).toHaveCount(0);
});

test('automation controls use a soft fill and keep keyboard focus visible without a rim',async({page})=>{
  await page.goto('/#automation');
  await page.getByRole('button',{name:/Due today/}).click();
  const field=page.getByLabel('Local time');
  await field.click();
  await expect(field).toHaveCSS('border-top-width','0px');
  await expect(field).toHaveCSS('outline-style','none');
  await expect(field).toHaveCSS('box-shadow','none');
  await page.keyboard.press('Escape');
  await page.getByRole('radio',{name:'Custom rules'}).click();
  const days=page.getByLabel('Step 1 days');
  await days.click();
  await expect(days).toHaveCSS('border-top-width','0px');
  await expect(days).toHaveCSS('box-shadow','none');
  await page.keyboard.press('Tab');
  const before=page.getByLabel('Step 1 before or after');
  await expect(before).toBeFocused();
  await expect(before).not.toHaveCSS('box-shadow','none');
  await expect(before).toHaveCSS('outline-style','none');
});
