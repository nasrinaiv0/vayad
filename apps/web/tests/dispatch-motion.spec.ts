import {expect, test} from '@playwright/test';
import {setDetails} from './helpers';

test('the plane flies inside the intro and folds only after a successful local save', async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.addInitScript(() => localStorage.setItem('vayad.preferences', JSON.stringify({intro:true})));
  await page.goto('/#invoices/new', {waitUntil:'domcontentloaded'});
  await expect(page.locator('.boot .dispatch-flight svg')).toHaveCSS('animation-name','dispatch-flight');
  await expect(page.locator('.editor')).toBeVisible();
  await expect(page.locator('.dispatch-fold')).toHaveCount(0);
  await setDetails(page,{client:'Harbor Studio'});
  const mark = page.locator('.editor .page-header .dispatch-fold');
  await expect(mark).toBeVisible();
  await expect(mark.locator('.dispatch-file')).toHaveCSS('animation-name','dispatch-open');
  await expect(mark.locator('.dispatch-plane')).toHaveCSS('opacity','0');
  await expect(mark.locator('.dispatch-file')).toHaveCSS('opacity','1');
  await page.getByRole('navigation').getByRole('button',{name:'Home'}).click();
  await expect(page.locator('.resume .dispatch-folder')).toBeVisible();
  await expect(page.locator('.resume')).toContainText('Harbor Studio');
});

test('the saved folder stays still with reduced motion and is absent on storage errors', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.goto('/#invoices/new');
  await setDetails(page,{client:'Fictional studio'});
  const status = page.locator('.editor .page-header [role=status]');
  await expect(status.locator('.dispatch-file')).toBeVisible();
  expect(await status.evaluate(el=>el.getAnimations({subtree:true}).length)).toBe(0);
  await page.evaluate(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('vayad.draft.')) throw new DOMException('Storage full','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
  await setDetails(page,{client:'Edited studio'});
  await expect(status).toContainText('Not saved on this device');
  await expect(status.locator('.dispatch-file')).toHaveCount(0);
});
