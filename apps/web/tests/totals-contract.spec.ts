import {expect, test} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {prepare} from './sessionFixture';
import {answerSender, setDetails, backToEditor} from './helpers';
import {referenceTotals} from './referenceTotals';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:390,height:844}});

test('only consistent line and invoice totals pass at the currency precision',async ({page})=>{
  const {currencies}: Pick<typeof import('../src/lib/markets'),'currencies'> = JSON.parse(readFileSync('contracts/markets/catalog.json','utf8'));
  const examples=currencies.flatMap(({code,minor_units})=>{
    if (minor_units===null) return [];
    const unit_price=minor_units ? '10.'+'5'.repeat(minor_units) : '11';
    const items=[false,true].map(tax_inclusive=>({description:'Item',quantity:'2.5',unit:'',unit_price,
      discount_percent:'3.25',tax_percent:'12',tax_inclusive}));
    const value=referenceTotals({currency:code,items},minor_units);
    if (!value) throw Error(code);
    return [value];
  });
  expect(examples.length).toBe(165);
  await page.goto('/');
  const failures=await page.evaluate(async ({examples,path})=>{
    const {isTotals}=await import(path);
    return examples.flatMap(value=>{
      const [line,other]=value.lines;
      if (!line || !other) return [value.currency];
      const valid=(result:unknown)=>isTotals(result,value.currency,[false,true]);
      const extra=value.total.includes('.')?'0':'.0';
      if (!valid(value) || isTotals(value,value.currency,[false]) ||
          isTotals(value,value.currency,[true,false]) || valid({...value,kind:'issued'}) ||
          valid({...value,currency:'XXX'}) || valid({...value,total:value.total+extra}) ||
          valid({...value,subtotal:value.total}) || valid({...value,discount_total:'-1'}) ||
          valid({...value,taxable_total:'1e4'}) || valid({...value,lines:[{...line,gross:undefined},other]}) ||
          valid({...value,lines:[{...line,tax:line.net},other]}) ||
          valid({...value,lines:[{...line,total:'1٢3'},other]})) return [value.currency];
      return [];
    });
  },{examples,path:'/apps/web/src/lib/draft.tsx'});
  expect(failures).toEqual([]);
});

test('a four-place price and fixed discount reach the API intact and excess precision stays invalid',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await setDetails(page,{currency:'CLF'});
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  const line=page.getByRole('dialog',{name:'Line item 1'});
  const price=line.getByLabel('Unit price 1');
  await price.fill('123456789.1234');
  await expect(price).toHaveValue('123456789.1234');
  await line.getByText('Fixed discount and inclusive tax').click();
  const discount=line.getByLabel('Fixed discount (CLF)');
  const request=page.waitForRequest(r=>r.url().endsWith('/invoice-totals')&&r.postDataJSON().items[0].discount_amount);
  await discount.fill('100000000.0001');
  await expect(discount).toHaveValue('100000000.0001');
  expect((await request).postDataJSON().items[0]).toMatchObject({unit_price:'123456789.1234',discount_amount:'100000000.0001'});
  await expect(line.locator('.line-total-row')).toContainText('23,456,789.1233');
  await line.getByRole('button',{name:'Done'}).click();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  await expect(page.getByRole('button',{name:'Download PDF'})).toBeEnabled();
  await backToEditor(page);
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  await price.fill('123456789.12345');
  await expect(price).toHaveValue('123456789.12345');
  await line.getByRole('button',{name:'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await expect(page.getByRole('button',{name:'Review',exact:true})).toBeDisabled();
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  await price.fill('2000000.0000');
  await line.getByLabel('Quantity 1').fill('100');
  await expect(line.locator('.line-total-row')).toContainText('99,999,999.9999');
  await line.getByRole('button',{name:'Done'}).click();
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await expect(page.getByRole('button',{name:'Download PDF'})).toBeEnabled();
});

test('a price of ten million or more is saved like any other',async({page})=>{
  const {login}=await prepare(page,true);
  const saved=page.waitForRequest(r=>r.method()==='POST'&&r.url().includes('/api/v1/personal/drafts/'));
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await setDetails(page,{client:'Haven Coffee',currency:'IDR'});
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  const line=page.getByRole('dialog',{name:'Line item 1'});
  await line.getByLabel('Unit price 1').fill('15.000.000');
  await line.getByRole('button',{name:'Done'}).click();
  await expect(page.getByTestId('quote-total')).toContainText('15,000,000');
  await page.getByRole('button',{name:'Review',exact:true}).click();
  await answerSender(page);
  await page.getByRole('button',{name:'Save',exact:true}).click();
  expect((await saved).postDataJSON().invoice.items[0].unit_price).toBe('15000000');
  await expect(page.getByRole('button',{name:'Saved',exact:true})).toBeVisible();
});

test('a fully discounted subtotal beyond safe integer precision stays exact',async({page})=>{
  const items=Array.from({length:100},()=>({description:'Sample',quantity:'999999.999',unit:'',unit_price:'999999999.9999',
    discount_percent:'100',tax_percent:'0',tax_inclusive:false}));
  const value=referenceTotals({currency:'CLF',items},4);
  expect(value?.subtotal).toEqual('99999999899990000.0000');
  await page.goto('/');
  const checks=await page.evaluate(async ({value,path})=>{
    const {isTotals}=await import(path);
    const flags=Array.from({length:100},()=>false);
    return [isTotals(value,'CLF',flags),isTotals({...value,subtotal:'99999999899990000.0001'},'CLF',flags)];
  },{value,path:'/apps/web/src/lib/draft.tsx'});
  expect(checks).toEqual([true,false]);
});

test('a configured tax that rounds to zero still shows a monetary value',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  const line=page.getByRole('dialog',{name:'Line item 1'});
  await line.getByLabel('Unit price 1').fill('0.01');
  await line.getByLabel('Tax % 1').fill('12');
  await line.getByRole('button',{name:'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('₱0.01');
  await expect(page.locator('dt').filter({hasText:/^Tax$/}).locator('+ dd')).toHaveText('₱0.00');
});

test('pasted numbers never become a shorter valid amount',async({page})=>{
  const {login}=await prepare(page);
  await login();
  await page.getByText('Skip for now').click();
  await page.goto('/#invoices/new');
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  const line=page.getByRole('dialog',{name:'Line item 1'});
  const price=line.getByLabel('Unit price 1');
  await price.fill(' '.repeat(31)+'123.45');
  expect((await price.inputValue()).trim()).toBe('123.45');
  await expect(line.locator('.line-total-row')).toContainText('₱123.45');
  const extra='123.45'+'0'.repeat(26)+'1';
  await price.fill(extra);
  await expect(price).toHaveValue(extra);
  await line.getByRole('button',{name:'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await page.getByRole('button',{name:/^Edit line 1:/}).click();
  await price.fill('123.45'+'0'.repeat(200)+'1');
  await expect(line.getByText(/Number too long/)).toBeVisible();
  await line.getByRole('button',{name:'Done'}).click();
  await expect(page.getByTestId('quote-total')).toHaveText('Not calculated');
  await expect(page.getByRole('button',{name:'Review',exact:true})).toBeDisabled();
});

test('the assistant refuses an inconsistent subtotal for a follow-up',async({page})=>{
  await page.goto('http://127.0.0.1:4173/');
  const prompt='Create a consulting invoice for Horizon Studio. 3 hours × ₱1,500';
  await page.getByLabel('Ask AI or create an invoice').fill(prompt);
  await page.getByRole('button',{name:'Send'}).click();
  const dialog=page.getByRole('dialog',{name:'Chat with Aries'});
  await expect(dialog).toContainText('₱4,500.00');
  await page.route('**/api/v1/draft/invoice-totals',async route=>{
    const response=await route.fetch();
    await route.fulfill({response,json:{...await response.json(),subtotal:'98765.43'}});
  });
  await dialog.getByRole('textbox',{name:'Message'}).fill(prompt.replace('3 hours','4 hours'));
  await dialog.getByRole('button',{name:'Send'}).click();
  await expect(dialog.locator('.answer-card .amount')).toHaveText(['₱4,500.00','—'],{timeout:4000});
  await expect(dialog).not.toContainText('98,765.43');
});
