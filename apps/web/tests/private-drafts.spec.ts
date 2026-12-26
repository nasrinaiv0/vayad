import {answerSender, completeEmailSignIn} from './helpers';
import {test, expect} from '@playwright/test';

test('private workspace sign-in and draft save use the signed-in identity',async({page})=>{
  const uid='11111111-1111-4111-8111-111111111111';
  const token=['eyJhbGciOiJIUzI1NiJ9',Buffer.from(JSON.stringify({sub:uid,exp:2147483647})).toString('base64url'),'fixture'].join('.');
  let stored=false;
  let contact:{id:string;name:string;email:string}|undefined;
  let deletes=0;
  let refreshed=false;
  await page.clock.install();
  await page.route('https://vayad-fixture.supabase.co/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/auth/v1/token' && new URL(route.request().url()).searchParams.get('grant_type')==='refresh_token'){
      expect(route.request().postDataJSON().refresh_token).toBe('fixture');
      refreshed=true;
    }
    if(path==='/auth/v1/otp')return route.fulfill({json:{}});
    if(path==='/auth/v1/token'||path==='/auth/v1/verify')return route.fulfill({json:{access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture',user:{id:uid,aud:'authenticated',role:'authenticated',email:'studio@example.test',created_at:'2026-01-01T00:00:00Z',app_metadata:{},user_metadata:{}}}});
    if(path==='/rest/v1/workspace_clients'){
      expect(route.request().headers().authorization).toBe('Bearer '+token);
      const method=route.request().method();
      if(method==='POST'){
        contact=route.request().postDataJSON();
        return route.fulfill({status:201,json:{id:contact!.id}});
      }
      if(method==='PATCH'&&contact){
        Object.assign(contact,route.request().postDataJSON());
        return route.fulfill({json:{id:contact.id}});
      }
      if(method==='DELETE'&&contact){
        deletes++;
        const query=new URL(route.request().url()).searchParams;
        expect(query.get('id')).toBe('eq.'+contact.id);
        expect(query.get('workspace_id')).toBe('is.null');
        if(deletes===1)return route.fulfill({status:403,json:{code:'42501',message:'permission denied'}});
        const id=contact.id;contact=undefined;
        return route.fulfill({json:{id}});
      }
      return route.fulfill({json:contact?[contact]:[]});
    }
    if(path==='/rest/v1/invoice_drafts' && route.request().method()==='POST'){
      expect(route.request().headers().authorization).toBe('Bearer '+token);
      expect(route.request().postDataJSON()).toMatchObject({currency:'PHP',items:[{quantity:'1',unit_price:'0.00'}]});
      stored=true;return route.fulfill({status:201,body:''});
    }
    return route.fulfill({json:[]});
  });
  await page.goto('/');
  await page.getByRole('button',{name:/Switch account/}).click({timeout:2000});
  await page.getByRole('dialog').getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.clock.setSystemTime(new Date(Date.now()+7200000));
  await page.reload();
  const profile=page.getByRole('banner').getByRole('button',{name:/studio@example\.test.*Switch account/});
  await expect(profile).toBeVisible({timeout:3000});
  await profile.click();
  await expect(page.getByRole('dialog').getByText('studio@example.test',{exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.goto('/#invoices/new');
  await page.clock.runFor(2000);
  await page.getByRole('button',{name:'Review & finalize'}).click();
  await answerSender(page);
  await page.getByRole('button',{name:'Save private draft'}).click();
  await expect(page.getByRole('status').filter({hasText:'Saved to your workspace'})).toBeVisible();
  expect(stored).toBe(true);
  expect(refreshed).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog',{name:'Review draft'})).toBeHidden();
  await page.getByRole('navigation',{name:'Primary'}).getByRole('button',{name:'Clients',exact:true}).click();
  await page.getByRole('button',{name:'Add client'}).click();
  let dialog=page.getByRole('dialog');
  await dialog.getByLabel('Client name').fill('Studio North');
  await dialog.getByLabel('Email address (optional)').fill('studio@example.test');
  await dialog.getByRole('button',{name:'Save client'}).click();
  await expect(page.getByRole('heading',{level:1,name:'Studio North'})).toBeVisible();
  await page.getByRole('button',{name:'Client settings'}).click();
  dialog=page.getByRole('dialog');
  await dialog.getByLabel('Client name').fill('North Design');
  await dialog.getByRole('button',{name:'Save client'}).click();
  await expect(page.getByRole('heading',{level:1,name:'North Design'})).toBeVisible();
  expect(contact?.name).toBe('North Design');

  // Deleting asks once, keeps the contact when cancelled or refused, and never claims success early.
  await page.getByRole('button',{name:'Client settings'}).click();
  dialog=page.getByRole('dialog');
  await dialog.getByRole('button',{name:'Delete client'}).click();
  await expect(dialog.getByRole('button',{name:'Keep client'})).toBeFocused();
  await dialog.getByRole('button',{name:'Keep client'}).click();
  await expect(dialog.getByLabel('Client name')).toHaveValue('North Design');
  expect(deletes).toBe(0);
  await dialog.getByRole('button',{name:'Delete client'}).click();
  await dialog.getByRole('button',{name:'Delete client'}).click();
  await expect(dialog.getByRole('alert')).toContainText('Could not delete this client.');
  expect(contact).toBeDefined();
  await dialog.getByRole('button',{name:'Delete client'}).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('No clients yet')).toBeVisible();
  expect(contact).toBeUndefined();
});
