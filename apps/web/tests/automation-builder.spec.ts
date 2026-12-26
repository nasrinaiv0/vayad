import {expect,test,type Locator,type Page} from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import {prepare} from './sessionFixture';

test.use({viewport:{width:390,height:844}});
const workflow=(page:Page)=>page.getByRole('group',{name:'Reminder plan'});
const plus=(page:Page,name:string)=>workflow(page).getByRole('button',{name,exact:true});
const sheet=(page:Page)=>page.getByRole('dialog');
const dates=(page:Page)=>workflow(page).locator('.map-timing .map-step > strong');
const undo=(page:Page)=>page.locator('.map-tool[aria-label=Undo]');
const open=async(page:Page)=>{
  await page.goto('/#automation');
  await expect(workflow(page)).toHaveAttribute('data-path','outstanding');
};
const add=async(page:Page,where:string,what:string)=>{
  await plus(page,where).click();
  await sheet(page).getByRole('button',{name:new RegExp('^'+what)}).click();
  await expect(sheet(page)).toHaveCount(0);
};

test.describe('without motion',()=>{
  test.use({reducedMotion:'reduce'});

  test('every plus says where it is, is big enough for a thumb and sits on its line',async({page})=>{
    await open(page);
    const names=['Add a step before 3 days before','Add a step between 3 days before and Due today','Add a step between Due today and 7 days overdue',
      'Add a step after 7 days overdue','Add a step after Paid in full','Add a step after Needs review','Add a step after 30 days overdue'];
    for(const name of names)await expect(plus(page,name)).toBeVisible();
    await expect(workflow(page).locator('.map-plus')).toHaveCount(names.length);
    const off=await workflow(page).evaluate(map=>{
      const frame=map.getBoundingClientRect(),paths=[...map.querySelectorAll<SVGPathElement>('.map-lines path')];
      return [...map.querySelectorAll('.map-plus')].map(button=>{
        const box=button.getBoundingClientRect(),dot=button.querySelector('span')!.getBoundingClientRect();
        const x=dot.x+dot.width/2-frame.x,y=dot.y+dot.height/2-frame.y;
        // The nearest point of any line, measured along it.
        const near=Math.min(...paths.flatMap(path=>Array.from({length:61},(_,i)=>{
          const at=path.getPointAtLength(path.getTotalLength()*i/60);
          return Math.hypot(at.x-x,at.y-y);
        })));
        return {size:box.width>=44&&box.height>=44,near:near<=dot.width/2+2};
      }).filter(({size,near})=>!size||!near);
    });
    expect(off).toEqual([]);
  });

  test('a plus puts the new step exactly there, and undo and redo follow each change',async({page})=>{
    await open(page);
    await add(page,'Add a step between Due today and 7 days overdue','Reminder');
    await expect(dates(page)).toHaveText(['3 days before','Due today','3 days overdue','7 days overdue']);
    await expect(workflow(page).getByRole('button',{name:/^3 days overdue/})).toBeFocused();
    await expect(page.locator('#group-preview .timeline li')).toHaveCount(5);
    await expect(page.locator('#group-preview').getByText('Would send')).toHaveCount(5);
    await add(page,'Add a step before 3 days before','Tell me');
    await expect(dates(page)).toHaveCount(5);
    await expect(workflow(page).locator('.map-step').first()).toContainText('Tell me');
    await page.keyboard.press('Control+z');
    await expect(dates(page)).toHaveCount(4);
    await expect(page.locator('.undo-note')).toHaveText('Undone.');
    await page.keyboard.press('Meta+z');
    await expect(dates(page)).toHaveCount(3);
    await expect(undo(page)).toBeDisabled();
    await page.keyboard.press('Meta+Shift+z');
    await expect(dates(page)).toHaveCount(4);
    await expect(page.locator('.undo-note')).toHaveText('Done again.');
    await page.getByRole('button',{name:'Redo'}).click();
    await expect(dates(page)).toHaveCount(5);
    await expect(page.getByRole('button',{name:'Redo'})).toBeDisabled();
  });

  test('the plan and its undo steps survive a visit to another page and reset when Vayad closes',async({page})=>{
    const go=(name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click();
    await open(page);
    await expect(page.locator('.plan-truth')).toContainText('This preview resets when you close Vayad.');
    await add(page,'Add a step between Due today and 7 days overdue','Reminder');
    const changed=await dates(page).allTextContents();
    expect(changed).toHaveLength(4);
    await go('Home');
    await expect(page).toHaveURL(/#home$/);
    await go('Automation');
    await expect(dates(page)).toHaveText(changed);
    await undo(page).click();
    await expect(dates(page)).toHaveCount(3);
    await page.getByRole('button',{name:'Redo',exact:true}).click();
    await page.reload();
    await expect(dates(page)).toHaveCount(3);
  });

  test('undo keys keep their usual meaning inside a field',async({page})=>{
    await open(page);
    await add(page,'Add a step after 30 days overdue','Reminder');
    await expect(workflow(page).locator('.map-chain .map-step > strong')).toHaveText('37 days overdue');
    await page.locator('#composer-input').focus();
    await page.keyboard.press('Control+z');
    await expect(workflow(page).locator('.map-chain .map-step')).toHaveCount(1);
  });

  test('the menu of a step moves, copies and removes it, and removing can be undone',async({page})=>{
    await open(page);
    const menu=async(card:RegExp,item:string)=>{
      await workflow(page).getByRole('button',{name:card}).click();
      await sheet(page).getByRole('button',{name:/^More actions for/}).click();
      await sheet(page).getByRole('menuitem',{name:item}).click();
      await expect(sheet(page)).toHaveCount(0);
    };
    await menu(/^Due today/,'Copy');
    await expect(dates(page)).toHaveText(['3 days before','Due today','3 days overdue','7 days overdue']);
    await expect(page.locator('#group-preview .timeline li').nth(2)).toContainText('Collection attempt 1 (copy)');
    await menu(/^3 days overdue/,'Move earlier');
    await expect(page.locator('#group-preview .timeline li').nth(1)).toContainText('Collection attempt 1 (copy)');
    await expect(workflow(page).getByRole('button',{name:/^Due today/})).toBeFocused();
    await menu(/^Due today/,'Remove');
    await expect(dates(page)).toHaveText(['3 days before','3 days overdue','7 days overdue']);
    const note=page.locator('.undo-note');
    await expect(note).toContainText('Removed “Collection attempt 1 (copy)”.');
    await note.getByRole('button',{name:'Undo'}).click();
    await expect(dates(page)).toHaveCount(4);
    // The way back is used up; the note only says that it worked.
    await expect(note.getByRole('button')).toHaveCount(0);
    await expect(note).toHaveText('Undone.');
  });

  test('the step menu works with the keyboard and Escape closes only the menu',async({page})=>{
    await open(page);
    await workflow(page).getByRole('button',{name:/^3 days before/}).click();
    const more=sheet(page).getByRole('button',{name:/^More actions for/});
    await more.press('Enter');
    // The first step has nothing before it.
    await expect(sheet(page).getByRole('menuitem',{name:'Move earlier'})).toBeDisabled();
    await expect(sheet(page).getByRole('menuitem',{name:'Move later'})).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(sheet(page).getByRole('menuitem',{name:'Copy'})).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sheet(page).getByRole('menu')).toHaveCount(0);
    await expect(more).toBeFocused();
    await expect(sheet(page)).toHaveCount(1);
  });

  test('the day 7 and day 30 checks stay and say why',async({page})=>{
    await open(page);
    await workflow(page).getByRole('button',{name:/^7 days overdue/}).click();
    await sheet(page).getByRole('button',{name:/^More actions for/}).click();
    await sheet(page).getByRole('menuitem',{name:'Remove'}).click();
    await expect(page.locator('.undo-note')).toContainText('The day 7 check stays');
    const quiet=workflow(page).getByRole('button',{name:/^7 days overdue/});
    await expect(quiet).toContainText('Check only');
    await quiet.click();
    await expect(sheet(page)).toContainText('This check sends nothing.');
    await sheet(page).getByRole('button',{name:/^More actions for/}).click();
    await sheet(page).getByRole('menuitem',{name:'Remove'}).click();
    await expect(page.locator('.undo-note')).toContainText('has to stay');
    await expect(dates(page)).toHaveCount(3);
  });

  test('both endings can go on: tell me about an answer, thank the client who paid',async({page})=>{
    await open(page);
    const sent:Array<{rule:{policy:{acknowledge_payment:boolean};steps:Array<{clauses:Array<{then:string}>}>}}>=[];
    page.on('request',request=>{if(request.url().endsWith('/automation/preview'))sent.push(request.postDataJSON());});
    await add(page,'Add a step after Needs review','Tell me');
    await expect(workflow(page).getByRole('button',{name:'Tell me after Needs review'})).toBeVisible();
    await expect.poll(()=>sent.at(-1)?.rule.steps.map(step=>step.clauses[0]?.then)).toEqual(Array(4).fill('notify_owner'));
    await results(page).getByRole('radio',{name:'Replied'}).click();
    await expect(results(page).locator('.sim-list li').first()).toContainText('Let me know');
    await add(page,'Add a step after Paid in full','Thank the client');
    await expect(workflow(page).getByRole('button',{name:'Thank them after Paid in full'})).toBeVisible();
    await expect.poll(()=>sent.at(-1)?.rule.policy.acknowledge_payment).toBe(true);
    await workflow(page).getByRole('button',{name:'Tell me after Needs review'}).click();
    await sheet(page).getByRole('button',{name:/^Only hold the reminders/}).click();
    await expect(plus(page,'Add a step after Needs review')).toBeVisible();
  });

  test('another app can be planned for a message and the screen says nothing is sent',async({page})=>{
    await open(page);
    await workflow(page).getByRole('button',{name:/^Due today/}).click();
    const channel=sheet(page).getByLabel('Send with');
    await expect(channel.locator('option')).toHaveText(['Email',...['WhatsApp','Messenger','Instagram','Viber','Telegram','LINE','Text message'].map(name=>name+' · Not available yet')]);
    await channel.selectOption('whatsapp');
    await expect(sheet(page)).toContainText('Vayad can’t send with WhatsApp yet. You can plan and preview this step, but nothing is sent.');
    await sheet(page).getByRole('button',{name:'Save changes'}).click();
    await expect(workflow(page).getByRole('button',{name:/^Due today/})).toContainText('WhatsApp');
    const row=page.locator('#group-preview .timeline li').nth(1);
    await expect(row).toContainText('Not available yet. Nothing is sent.');
    await expect(results(page).locator('.sim-list li').nth(1)).not.toContainText('Would send');
    await expect(results(page).getByText('Would send')).toHaveCount(3);
    // Back to email, and the plan is byte for byte what it was.
    const body=page.waitForRequest(request=>request.url().endsWith('/automation/preview'));
    await workflow(page).getByRole('button',{name:/^Due today/}).click();
    await channel.selectOption('email');
    await sheet(page).getByRole('button',{name:'Save changes'}).click();
    expect((await body).postData()).not.toContain('channel');
  });

  test('the preview shows each date and the words of its message for one made-up invoice',async({page})=>{
    await open(page);
    const row=page.locator('#group-preview .timeline li').nth(1);
    await row.getByText('Read the message').click();
    await expect(row).toContainText('INV-0044');
    await expect(row).toContainText('Atlas Hotel');
    await expect(row.locator('.message-text')).not.toContainText('{{');
  });

  test('ready-made flows change the steps, keep the time zone and can be undone',async({page})=>{
    await open(page);
    await page.getByRole('button',{name:/^Details/}).click();
    await sheet(page).getByLabel('Time zone').selectOption('Asia/Tokyo');
    await sheet(page).getByRole('button',{name:'Save changes'}).click();
    const flow=page.getByRole('button',{name:/^Ready-made flows/});
    await expect(flow).toContainText('Standard');
    for(const [name,count] of [['Gentle',3],['Firm',6],['Deposit first',5]] as const){
      await flow.click();
      await sheet(page).getByRole('button',{name:new RegExp('^'+name)}).click();
      await expect(flow).toContainText(name);
      await expect(page.locator('#group-preview .timeline li')).toHaveCount(count);
      await expect(page.locator('[data-problem]')).toHaveCount(0);
    }
    await expect(page.getByRole('button',{name:/^Details/})).toContainText('Asia/Tokyo');
    for(let n=0;n<3;n++)await undo(page).click();
    await expect(flow).toContainText('Standard');
  });

  test('the list holds the same steps, with the same plus, sheet and menu',async({page})=>{
    await open(page);
    await page.getByRole('button',{name:'Show as list'}).click();
    const list=page.getByRole('list',{name:'Steps in order'});
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(list.getByRole('listitem').nth(3)).toContainText('30 days after · 09:00 · Send a final notice');
    await list.getByRole('button',{name:/^Add a step before Collection attempt 1/}).click();
    await sheet(page).getByRole('button',{name:/^Check a condition/}).click();
    await expect(list.getByRole('listitem')).toHaveCount(5);
    await expect(list.getByRole('listitem').nth(1)).toContainText('If The client replied: Ask me to review');
    await list.getByRole('button',{name:'More actions for Check a condition'}).click();
    await list.getByRole('menuitem',{name:'Remove'}).click();
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await page.getByRole('button',{name:'Add a step at the end'}).click();
    await sheet(page).getByRole('button',{name:/^Stop/}).click();
    await expect(list.getByRole('listitem').last()).toContainText('Stop here');
    await page.getByRole('button',{name:'Show as map'}).click();
    await expect(workflow(page).locator('.map-chain .map-step')).toContainText('Stop');
  });

  test('a large map scrolls sideways in its own frame, fits on request and leaves the page free',async({page})=>{
    await open(page);
    await expect(page.getByRole('group',{name:'Zoom'})).toHaveCount(0);
    for(let n=0;n<2;n++)await add(page,'Add a step after '+(n?'14':'7')+' days overdue','Check a condition');
    const view=page.locator('.map-view'),tools=page.getByRole('group',{name:'Zoom'});
    expect(await view.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
    expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await tools.getByRole('button',{name:'Fit'}).click();
    expect(await view.evaluate(el=>el.scrollWidth-el.clientWidth)).toBeLessThanOrEqual(1);
    await tools.getByRole('button',{name:'Actual size'}).click();
    await expect(tools.getByRole('button',{name:'Fit'})).toBeVisible();
    await tools.getByRole('button',{name:'Zoom in'}).click();
    expect(await workflow(page).evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(1.2);
    // Up and down stay with the page: the map never scrolls that way or swallows the gesture.
    expect(await view.evaluate(el=>[el.scrollHeight-el.clientHeight<=1,getComputedStyle(el).touchAction])).toEqual([true,'pan-x pan-y']);
    const prevented=await view.evaluate(el=>{
      const touch=(x:number,id:number)=>new Touch({identifier:id,target:el,clientX:x,clientY:300});
      const fire=(type:string,touches:Touch[])=>!el.dispatchEvent(new TouchEvent(type,{touches,cancelable:true,bubbles:true}));
      fire('touchstart',[touch(100,1)]);
      const one=fire('touchmove',[touch(150,1)]);
      fire('touchstart',[touch(100,1),touch(200,2)]);
      return {one,two:fire('touchmove',[touch(125,1),touch(175,2)])};
    });
    expect(prevented).toEqual({one:false,two:true});
    await expect.poll(()=>workflow(page).evaluate(el=>new DOMMatrix(getComputedStyle(el).transform).a)).toBeCloseTo(.6);
  });

  test('right to left, each plus still stands between its steps and a zoomed map stays whole',async({page})=>{
    await open(page);
    await page.evaluate(()=>{document.documentElement.dir='rtl';});
    await add(page,'Add a step between Due today and 7 days overdue','Check a condition');
    const middle=(found:Locator)=>found.evaluate(el=>{const {left,right}=el.getBoundingClientRect();return (left+right)/2;});
    const cards=workflow(page).locator('.map-timing .map-step');
    const [earlier,later]=[await cards.nth(1).evaluate(el=>el.getBoundingClientRect().left),await cards.nth(2).evaluate(el=>el.getBoundingClientRect().right)];
    expect(Math.abs(await middle(plus(page,'Add a step between Due today and 3 days overdue'))-(earlier+later)/2)).toBeLessThanOrEqual(1);
    await page.getByRole('button',{name:'Fit'}).click();
    const outside=await page.locator('.map-view').evaluate(view=>{
      const frame=view.getBoundingClientRect();
      return [...view.querySelectorAll('.map-step, .map-outcome')].map(card=>card.getBoundingClientRect()).filter(card=>card.left<frame.left||card.right>frame.right).length;
    });
    expect(outside).toBe(0);
    // Zooming in keeps what is in the middle of the frame there.
    await page.getByRole('button',{name:'Actual size'}).click();
    const card=workflow(page).locator('.map-step',{hasText:'3 days overdue'}),view=await middle(page.locator('.map-view'));
    const before=await middle(card)-view;
    await page.getByRole('button',{name:'Zoom in'}).click();
    await expect.poll(async()=>Math.abs(await middle(card)-view-1.2*before)).toBeLessThanOrEqual(3);
  });

  test('nothing spills over at 320 px, with branches and with larger text',async({page})=>{
    await page.setViewportSize({width:320,height:640});
    await open(page);
    await add(page,'Add a step between Due today and 7 days overdue','Check a condition');
    // The longest names in the narrowest card stay whole words.
    for(const [day,channel] of [[/^3 days before/,'messenger'],[/^Due today/,'whatsapp'],[/^7 days overdue/,'instagram']] as const){
      await workflow(page).getByRole('button',{name:day}).click();
      await sheet(page).getByLabel('Send with').selectOption(channel);
      await sheet(page).getByRole('button',{name:'Save changes'}).click();
    }
    await expect(page.locator('.map-does')).toHaveText(['Messenger','WhatsApp','Instagram']);
    for(const size of ['100%','150%']){
      await page.evaluate(value=>{document.documentElement.style.fontSize=value;},size);
      await expect.poll(()=>page.locator('main').evaluate(el=>[el,...el.querySelectorAll<HTMLElement>('.flow-canvas, .map-controls, .map-step, .map-branch, .map-outcome, .plan-details')]
        .filter(node=>node.scrollWidth>node.clientWidth+1).map(node=>node.className))).toEqual([]);
      expect(await page.locator('.map-does').evaluateAll(names=>names.map(name=>{
        const text=document.createRange();
        text.selectNodeContents(name);
        return text.getClientRects().length;
      }))).toEqual([1,1,1]);
    }
  });

  for(const colorScheme of ['light','dark'] as const)
    test('the builder and its sheets have no accessibility findings in '+colorScheme,async({page})=>{
      await page.emulateMedia({colorScheme,reducedMotion:'reduce'});
      await open(page);
      const clean=async(what:string)=>expect((await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa','wcag22aa']).analyze()).violations.map(v=>[v.id,v.nodes.map(n=>n.target)]),what).toEqual([]);
      await add(page,'Add a step between Due today and 7 days overdue','Check a condition');
      await clean('map');
      const visit=async(what:string,button:Locator)=>{
        await button.click();
        await expect(sheet(page)).toBeVisible();
        await page.waitForTimeout(250);
        await clean(what);
        await page.keyboard.press('Escape');
        await expect(sheet(page)).toHaveCount(0);
      };
      await visit('chooser',plus(page,'Add a step after 30 days overdue'));
      await visit('step',workflow(page).locator('.map-step').nth(2));
      await visit('reminder',workflow(page).locator('.map-step').first());
      await visit('ending',plus(page,'Add a step after Needs review'));
      await visit('details',page.getByRole('button',{name:/^Details/}));
      await visit('flows',page.getByRole('button',{name:/^Ready-made flows/}));
      await page.getByRole('button',{name:'Show as list'}).click();
      await clean('list');
    });
});

const results=(page:Page)=>page.locator('[aria-labelledby="group-test"]');
/** Notes the properties of every movement the moment it starts. They run for 280 ms, too short to look for them afterwards. */
const noteMovements=(page:Page)=>page.addInitScript(()=>{
  const started:string[][]=[],animate=Element.prototype.animate;
  Object.assign(window,{started});
  Element.prototype.animate=function(frames,options){
    const animation=animate.call(this,frames,options),{effect}=animation;
    if(this.closest('.collection-map') && effect instanceof KeyframeEffect)
      started.push(effect.getKeyframes().flatMap(frame=>Object.keys(frame).filter(key=>!['offset','computedOffset','easing','composite'].includes(key))));
    return animation;
  };
});
/** The properties that changed since the last look. */
const moved=(page:Page)=>page.evaluate(()=>{
  const {started}=window as unknown as {started:string[][]};
  return [...new Set(started.splice(0).flat())].sort();
});

test('steps glide to their new place by transform only, and stand still with reduced motion',async({page})=>{
  await noteMovements(page);
  await page.emulateMedia({reducedMotion:'no-preference'});
  await open(page);
  await add(page,'Add a step between Due today and 7 days overdue','Reminder');
  await expect(dates(page)).toHaveCount(4);
  expect(await moved(page)).toEqual(['opacity','transform']);
  await page.emulateMedia({reducedMotion:'reduce'});
  const parts=workflow(page).locator('[data-flip]'),before=await parts.count();
  await add(page,'Add a step after 30 days overdue','Reminder');
  await expect(parts).toHaveCount(before+1);
  expect(await moved(page)).toEqual([]);
});

test('the moving light rests behind a sheet and off the screen',async({page})=>{
  await page.emulateMedia({reducedMotion:'no-preference'});
  await open(page);
  const light=workflow(page).locator('.map-pulse').first();
  await expect(light).toHaveCSS('animation-play-state','running');
  await workflow(page).getByRole('button',{name:/^Due today/}).click();
  await expect(light).toHaveCSS('animation-play-state','paused');
  await page.keyboard.press('Escape');
  await expect(light).toHaveCSS('animation-play-state','running');
  await page.locator('.plan-truth').scrollIntoViewIfNeeded();
  await expect(light).toHaveCSS('animation-play-state','paused');
});

test.describe('signed in',()=>{
  test.use({baseURL:'http://127.0.0.1:4174'});

  test('a plan someone tried out is gone once the device records of the account are',async({page})=>{
    const go=(name:string)=>page.getByRole('navigation').getByRole('button',{name,exact:true}).click();
    await (await prepare(page,true)).login();
    await page.getByText('Skip for now').click();
    await go('Automation');
    // Every step of someone's own plan is a reminder, so there is nothing to choose first.
    await plus(page,'Add a step between Due today and 7 days overdue').click();
    await expect(dates(page)).toHaveCount(4);
    await go('Home');
    await go('Automation');
    await expect(dates(page)).toHaveCount(4);
    await go('Home');
    // Logging out and clearing the records both give the account a new version.
    await page.evaluate(()=>{for(const key of Object.keys(localStorage))if(key.startsWith('vayad.record-version.'))localStorage.setItem(key,crypto.randomUUID());});
    await go('Automation');
    await expect(dates(page)).toHaveCount(3);
  });
});
