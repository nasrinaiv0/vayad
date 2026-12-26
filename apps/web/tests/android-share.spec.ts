import {expect, test, type Page} from '@playwright/test';
import {openSend} from './sendFixture';

/* The installed Android app: its web page has no share window of its own, so the app opens the phone's. */
interface Shared {title?: string; text?: string; name?: string; base64?: string}
test.use({baseURL: 'http://127.0.0.1:4174', viewport: {width: 390, height: 844}, hasTouch: true, isMobile: true});

test.beforeEach(async ({page}) => {
  await page.addInitScript(() => {
    const given: Shared[] = [];
    let value: string | null = sessionStorage.getItem('kept');
    const VayadSecureSession = {read: async () => ({value}), write: async (data: {value: string}) => { value = data.value; sessionStorage.setItem('kept', data.value); }, clear: async () => { value = null; }};
    const VayadPDF = {choose: async () => ({cancelled: true}), save: async () => undefined, share: async (data: Shared) => { given.push(data); }};
    Object.assign(window, {given, Capacitor: {getPlatform: () => 'android', Plugins: {VayadSecureSession, VayadPDF}}});
  });
});
const given = (page: Page) => page.evaluate(() => Reflect.get(window, 'given') as Shared[]);

test('Another app hands the invoice’s PDF to Android under its own name', async ({page}) => {
  const {sheet, app, asked} = await openSend(page, {share: 'app'});
  await sheet.getByRole('button', {name: /^Another app/}).click();
  await app('Another app').getByRole('button', {name: 'Choose an app'}).click();
  await expect(asked).toBeVisible();
  expect(await given(page)).toEqual([{title: expect.stringContaining('EST-7'), name: 'invoice-EST-7.pdf', base64: Buffer.from('%PDF-1.4\ncontent\n%%EOF').toString('base64')}]);
});

test('only one PDF or a text can be shared, and the page can tell before it asks', async ({page}) => {
  await page.goto('/');
  // The first page asks for the app itself after it is there.
  await page.waitForFunction(() => 'share' in navigator);
  const answers = await page.evaluate(async () => {
    const pdf = new File(['%PDF-1.4\n%%EOF'], 'a.pdf', {type: 'application/pdf'});
    const refused = await navigator.share({files: [pdf, pdf]}).catch((error: unknown) => error instanceof Error ? error.name : '');
    await navigator.share({title: 'Hello', text: 'A message'});
    return {one: navigator.canShare({files: [pdf]}), two: navigator.canShare({files: [pdf, pdf]}), text: navigator.canShare({text: 'A'}), nothing: navigator.canShare({}),
      picture: navigator.canShare({files: [new File(['x'], 'a.png', {type: 'image/png'})]}), refused};
  });
  expect(answers).toEqual({one: true, two: false, text: true, nothing: false, picture: false, refused: 'TypeError'});
  expect(await given(page)).toEqual([{title: 'Hello', text: 'A message'}]);
});
