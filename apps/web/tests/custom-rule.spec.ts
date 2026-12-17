import {expect,test} from '@playwright/test';

test.use({viewport:{width:390,height:844},reducedMotion:'reduce'});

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
