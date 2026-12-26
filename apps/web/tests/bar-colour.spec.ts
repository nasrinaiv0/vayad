import {expect, test, type Page} from '@playwright/test';

const bars = (page: Page) => page.evaluate(() => [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].map(tag => tag.content));

test('a saved dark choice is there from the first paint on a light device', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.addInitScript(() => localStorage.setItem('vayad.appearance', 'dark'));
  // The app itself never arrives, so this is what someone sees before it does.
  await page.route('**/apps/web/src/main.tsx*', route => route.abort());
  await page.goto('/#home', {waitUntil: 'domcontentloaded'});
  await expect(page.locator('.boot')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  expect(await bars(page)).toEqual(['#000000', '#000000']);
});

test('the bar follows the theme chosen in Settings, and System gives it back', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.goto('/#settings/appearance');
  const theme = page.getByRole('radiogroup', {name: 'Theme'});
  await theme.getByRole('radio', {name: 'Dark'}).click();
  await expect.poll(() => bars(page)).toEqual(['#000000', '#000000']);
  await theme.getByRole('radio', {name: 'Light'}).click();
  await expect.poll(() => bars(page)).toEqual(['#f4f4f4', '#f4f4f4']);
  await theme.getByRole('radio', {name: 'System'}).click();
  await expect.poll(() => bars(page)).toEqual(['#f4f4f4', '#000000']);
});

test('the Android shell keeps its clock readable over a dark page', async ({page}) => {
  await page.emulateMedia({colorScheme: 'light'});
  await page.addInitScript(() => {
    const styles: string[] = [];
    const SystemBars = {setStyle: ({style}: {style: string}) => { styles.push(style); return Promise.resolve(); }};
    Object.assign(window, {styles, Capacitor: {getPlatform: () => 'android', Plugins: {SystemBars}}});
  });
  const last = () => page.evaluate(() => (window as Window & {styles?: string[]}).styles?.at(-1));
  await page.goto('/#start');
  await expect.poll(last).toBe('LIGHT');
  await page.emulateMedia({colorScheme: 'dark'});
  await expect.poll(last).toBe('DARK');
  await page.emulateMedia({colorScheme: 'light'});
  // The introduction film turns the tags black.
  await page.evaluate(() => { for (const tag of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) tag.content = '#000000'; });
  await expect.poll(last).toBe('DARK');
});
