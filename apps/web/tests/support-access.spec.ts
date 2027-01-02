import {expect, test, type Page} from '@playwright/test';
import {prepare, skipSetupToHome} from './sessionFixture';

test.use({baseURL:'http://127.0.0.1:4174',viewport:{width:320,height:668}});

async function openHelp(page:Page, paid:boolean) {
  const account = await prepare(page,paid);
  await account.login();
  await skipSetupToHome(page);
  await page.goto('/#settings/help');
  await expect(page.getByRole('heading',{name:'Help Center',level:1})).toBeVisible();
  return account;
}

test('Free has public contact, reports and guides without a personalized support handoff',async({page})=>{
  await openHelp(page,false);
  for(const path of ['help','settings/help','settings/contact']){
    await page.goto('/#'+path);
    const contact=page.getByRole('region',{name:'Contact us'});
    await expect(contact).toContainText(/account access, billing or privacy/);
    await expect(contact.getByRole('link')).toHaveAttribute('href',/^mailto:support@nasrinai\.com/);
    await expect(page.getByRole('button',{name:'Personalized support'})).toHaveCount(0);
    await expect(page.locator('[href*="Vayad%20question"]')).toHaveCount(0);
    if(path==='settings/contact') {
      await expect(page.getByRole('link',{name:'Email this report'})).toBeVisible();
      await expect(page.getByRole('region',{name:'Service status'})).toBeVisible();
    } else {
      await expect(page.getByRole('button',{name:'Report a problem'})).toBeVisible();
      await expect(page.getByRole('heading',{name:'Where do I start?'})).toBeVisible();
    }
    await contact.scrollIntoViewIfNeeded();
    expect(await contact.evaluate(el=>el.scrollWidth<=el.clientWidth)).toBe(true);
    await page.screenshot({path:test.info().outputPath(path.replace('/','-')+'.png')});
  }
  await page.goto('/#premium');
  const row=(name:string)=>page.getByRole('row').filter({has:page.getByRole('rowheader',{name,exact:true})}).getByRole('cell');
  await expect(row('Help Center')).toHaveText(['Guides','Guides']);
  await expect(row('Personalized support')).toHaveText(['—Not included','Email support']);
});

test('personalized email rechecks Premium and stops on loss of access',async({page})=>{
  const {setPaid}=await openHelp(page,true);
  const sent:string[]=[];
  await page.exposeFunction('handoff',(url:string)=>sent.push(url));
  await page.evaluate(()=>{
    HTMLAnchorElement.prototype.click=function(){
      if(this.protocol==='mailto:') void (window as unknown as {handoff:(url:string)=>Promise<void>}).handoff(this.href);
    };
  });
  const ask=page.getByRole('button',{name:'Personalized support'});
  await expect(ask).toBeVisible();
  await ask.scrollIntoViewIfNeeded();
  await page.screenshot({path:test.info().outputPath('premium-help.png')});
  await page.setViewportSize({width:768,height:896});
  await ask.scrollIntoViewIfNeeded();
  await expect(ask).toBeInViewport();
  await page.screenshot({path:test.info().outputPath('foldable-help.png'),animations:'disabled'});
  await page.setViewportSize({width:320,height:668});
  await ask.click();
  await expect.poll(()=>sent).toEqual(['mailto:support@nasrinai.com?subject=Vayad%20personalized%20support']);
  await page.goto('/#settings/contact');
  await expect(ask).toBeVisible();
  setPaid(false);
  await ask.click();
  await expect(ask).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Email this report'})).toBeVisible();
  expect(sent).toHaveLength(1);
});
