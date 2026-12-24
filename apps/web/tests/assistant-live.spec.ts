import {expect, test, type Page} from '@playwright/test';
import {completeEmailSignIn} from './helpers';

const uid = '11111111-1111-4111-8111-111111111111';
const token = ['eyJhbGciOiJIUzI1NiJ9', Buffer.from(JSON.stringify({sub: uid, exp: 2147483647})).toString('base64url'), 'fixture'].join('.');

async function liveWorkspace(page: Page) {
  await page.route('**/api/v1/capabilities', async route => {
    const response = await route.fetch();
    await route.fulfill({response, json: {...await response.json(), ai_assistant: true}});
  });
  await page.route('https://vayad-fixture.supabase.co/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/auth/v1/otp') return route.fulfill({json: {}});
    if (path === '/auth/v1/verify' || path === '/auth/v1/token') return route.fulfill({json: {
      access_token: token, token_type: 'bearer', expires_in: 3600, refresh_token: 'fixture',
      user: {id: uid, aud: 'authenticated', role: 'authenticated', email: 'studio@example.test', created_at: '2026-01-01T00:00:00Z', app_metadata: {}, user_metadata: {}}}});
    return route.fulfill({json: []});
  });
}

async function signIn(page: Page) {
  await page.goto('/');
  await page.getByRole('button', {name: /Switch account/}).click();
  await page.getByRole('dialog').getByRole('button', {name: 'Sign in', exact: true}).click();
  await page.getByLabel('Email address').fill('studio@example.test');
  await completeEmailSignIn(page);
}

async function ask(page: Page, text: string) {
  const composer = page.locator('#composer-input');
  await composer.click();
  await composer.fill(text);
  await page.getByRole('button', {name: 'Send'}).click();
  return page.getByRole('dialog', {name: 'Chat with Aries'});
}

test('only preset questions with consent can reach the model, never a draft', async ({page}) => {
  await liveWorkspace(page);
  const sent: unknown[] = [];
  await page.route('**/api/v1/assistant/propose', route => {
    const request = route.request();
    expect(request.headers().authorization).toBe('Bearer '+token);
    expect(request.headers()['x-vayad-workspace']).toBe('personal');
    sent.push(request.postDataJSON());
    return route.fulfill({json:{source:'model',proposal:{kind:'answer',text:'Open the invoice editor.'}}});
  });
  await signIn(page);
  const dialog = await ask(page, 'How do I make a draft?');
  await expect(dialog.getByText('Optional AI help')).toBeVisible();
  expect(sent).toEqual([]);
  await dialog.getByRole('button',{name:'Allow generic help'}).click();
  await expect(dialog.getByText('Open the invoice editor.')).toBeVisible();
  expect(sent).toEqual([{message:'How do I make a draft?',currency:'PHP',today:expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/)}]);
  const follow = dialog.getByRole('textbox', {name: 'Message'});
  await follow.fill('Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await dialog.getByRole('button', {name: 'Send'}).click();
  await expect(dialog.locator('.proposal')).toContainText('₱4,500.00');
  await follow.fill('Bank reference X-1234 for Atlas Hotel');
  await dialog.getByRole('button', {name: 'Send'}).click();
  await expect(dialog.getByText(/can’t answer that offline/)).toBeVisible();
  await page.keyboard.press('Escape');
  await page.goto('/#settings/ai');
  const choice=page.getByRole('switch',{name:'Allow generic AI help'});
  await expect(choice).toBeChecked();
  await choice.click();
  await page.goto('/#home');
  await ask(page,'How do I print a draft?');
  await expect(dialog.getByText('Optional AI help')).toBeVisible();
  expect(sent).toHaveLength(1);
});

for (const [status,label] of [[401,'Sign in again'],[429,'has reached its limit'],[503,'unavailable right now'],[200,'unavailable right now']] as const) {
  test('on-device help survives invalid responses and status '+status,async({page})=>{
    await liveWorkspace(page);
    await page.route('**/api/v1/assistant/propose',route=>route.fulfill({status,json:{source:'model',proposal:{kind:'navigate',target:'clients'}}}));
    await signIn(page);
    const dialog=await ask(page,'How do I preview a template?');
    await dialog.getByRole('button',{name:'Allow generic help'}).click();
    await expect(dialog).toContainText(label);
    await expect(dialog).toContainText('Open Templates and select a design');
    await expect(dialog.getByRole('button',{name:'Show clients'})).toHaveCount(0);
  });
}

test('signed out, nothing is sent to the AI service', async ({page}) => {
  await liveWorkspace(page);
  let called = false;
  await page.route('**/api/v1/assistant/propose', route => { called = true; return route.abort(); });
  await page.goto('/');
  const dialog = await ask(page, 'Create a consulting invoice for Horizon Studio, 3 hours x 1500');
  await expect(dialog.locator('.proposal')).toContainText('Horizon Studio');
  expect(called).toBe(false);
});
