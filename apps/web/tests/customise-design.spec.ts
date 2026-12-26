import {readFileSync} from 'node:fs';
import {AxeBuilder} from '@axe-core/playwright';
import {expect, test, type Page} from '@playwright/test';
import {contrast} from '../src/features/design/spec';
import {noHorizontalOverflow} from './helpers';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174'});

const file = (name: string) => readFileSync(new URL('./fixtures/' + name, import.meta.url)).toString('base64');
const PICTURE = 'data:image/webp;base64,' + file('invoice-background.webp');
const PROFILE = {use: 'business', name: 'Altavera Studio', category: 'creative', email: 'hello@altavera.example',
  logo: 'data:image/png;base64,' + file('fictional-logo.png'), brandColours: ['#123524', '#C9A227'], design: null, background: ''};
interface Saved {name: string; design: {name: string; palette: Record<string, string>; typography: {display: string}; closing: string; ornament: string; header: string; backdrop?: string} | null; background: string}

/** Templates for a signed-in owner whose profile is held by the test. */
async function templates(page: Page, paid = true, profile: object | null = PROFILE) {
  const session = await prepare(page, paid, 'Altavera');
  const sent: {profile: Saved | null} = {profile: null};
  await page.context().route('https://vayad-fixture.supabase.co/rest/v1/business_profiles*', route => {
    if (route.request().method() === 'GET') return route.fulfill({json: profile ? [{profile: sent.profile ?? profile}] : []});
    sent.profile = (route.request().postDataJSON() as {profile: Saved}).profile;
    return route.fulfill({status: 201, json: []});
  });
  await session.login();
  if (!profile) await page.getByText('Skip for now').click();
  await expect(page.getByRole('navigation', {name: 'Primary'})).toBeVisible();
  await page.goto('/#templates');
  await expect(page.locator('.carousel-page').nth(1)).toBeAttached();
  return sent;
}
const sheet = (page: Page) => page.getByRole('dialog', {name: 'Customise'});
const tab = (page: Page, name: string) => sheet(page).getByRole('radio', {name}).click();
async function customise(page: Page) {
  await page.getByRole('button', {name: 'Next design'}).click();
  await expect(page.locator('.carousel-caption p')).toContainText('Imperial Navy');
  await page.getByRole('button', {name: 'Customise'}).click();
  await expect(sheet(page)).toBeVisible();
}

/** A filled badge with a face, on white: the kind of logo whose outline alone is one big block. */
const badge = (page: Page) => page.evaluate(() => {
  const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
  canvas.width = canvas.height = 200;
  if (!pen) throw new Error('No canvas');
  const block = (colour: string, x: number, y: number, width: number, height: number, round: number) => {
    pen.fillStyle = colour;
    pen.beginPath();
    pen.roundRect(x, y, width, height, round);
    pen.fill();
  };
  block('#ffffff', 0, 0, 200, 200, 0);
  block('#165426', 20, 20, 160, 160, 40);
  block('#96201e', 50, 80, 100, 40, 16);
  return canvas.toDataURL('image/png');
});

test('a solid logo shows as fine lines, only on a coloured corner and on empty paper', async ({page}) => {
  await templates(page, true, {...PROFILE, logo: await badge(page)});
  await page.getByRole('button', {name: 'See all'}).click();
  const pages = page.locator('.designs-grid .pi');
  await expect(pages.locator('.pi-art-page image')).toHaveCount(await pages.count());
  const read = await pages.evaluateAll(papers => Promise.all(papers.map(async paper => {
    const image = new Image();
    image.src = paper.querySelector<SVGImageElement>('.pi-art-page image')?.href.baseVal ?? '';
    await image.decode();
    const canvas = document.createElement('canvas'), pen = canvas.getContext('2d');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    pen?.drawImage(image, 0, 0);
    const dots = [...pen?.getImageData(0, 0, canvas.width, canvas.height).data ?? []].filter((_, at) => at % 4 === 3);
    // A coloured corner is painted in the same shape that later cuts the artwork.
    const shape = paper.querySelector('.pi-art-top clipPath path')?.getAttribute('d');
    return {
      filled: dots.filter(value => value > 127).length / dots.length,
      hasCorner: [...paper.querySelectorAll('.pi-art-top > path')].some(path => path.getAttribute('d') === shape),
      behindTitle: paper.querySelectorAll('.pi-art-top image').length,
    };
  })));
  expect(new Set(read.map(({hasCorner}) => hasCorner)), 'designs with and without a coloured corner').toEqual(new Set([true, false]));
  for (const {filled, hasCorner, behindTitle} of read) {
    expect(filled).toBeGreaterThan(0);
    expect(filled, 'lines, never a filled block').toBeLessThan(0.2);
    expect(behindTitle, 'without a coloured corner the title stands on clean paper').toBe(hasCorner ? 1 : 0);
  }
});

test('a design takes other colours, headings and artwork, and is saved under its own name', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const sent = await templates(page);
  await customise(page);
  const paper = sheet(page).locator('.pi');
  const places = () => paper.evaluate(el => {
    const page = el.getBoundingClientRect();
    return ['.pi-logo', '.pi-title', '.pi-facts', '.pi-items', '.pi-grand', '.pi-notes', '.pi-closing'].map(name => {
      const box = el.querySelector(name)!.getBoundingClientRect();
      return [name, Math.round(box.x - page.x), Math.round(box.y - page.y)];
    });
  });
  await expect(sheet(page).getByRole('button', {name: 'From your logo'})).toHaveAttribute('aria-pressed', 'true');
  await expect(sheet(page).getByRole('button', {name: 'Start again'})).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
  const before = await places();

  await sheet(page).getByRole('button', {name: 'Teal and amber'}).click();
  await expect(paper).toHaveCSS('--pi-primary', '#0E4A52');
  await tab(page, 'Text');
  await sheet(page).getByRole('button', {name: 'Nunito'}).click();
  await sheet(page).getByRole('button', {name: 'Thank you for choosing us'}).click();
  await expect(paper.locator('.pi-closing')).toHaveText('Thank you for choosing us');
  await tab(page, 'Artwork');
  await sheet(page).getByRole('button', {name: 'Leaves'}).click();
  await sheet(page).getByRole('button', {name: 'Curved'}).click();
  await expect(paper.locator('image')).toHaveCount(2); // behind the text, and in the top corner
  await sheet(page).getByRole('radio', {name: 'Off'}).click();
  await expect(paper.locator('image')).toHaveCount(1);
  // The blocks stay where they were. Only the closing line, which is centred, starts elsewhere.
  expect((await places()).slice(0, -1)).toEqual(before.slice(0, -1));

  await sheet(page).getByRole('button', {name: 'Save'}).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.locator('.carousel-caption p')).toHaveText('My Imperial Navy1 of 10 · In use');
  expect(sent.profile).toMatchObject({name: 'Altavera Studio', background: '', design: {name: 'My Imperial Navy', closing: 'choosing', ornament: 'botanical', header: 'arched',
    backdrop: 'none', typography: {display: 'nunito'}, palette: {primary: '#0E4A52', metal: '#E0A33E'}}});
});

test('a colour that is hard to read on is adjusted, and the page says so', async ({page}) => {
  const sent = await templates(page);
  await customise(page);
  await sheet(page).getByLabel('Main colour').fill('#808080');
  await expect(sheet(page).getByRole('status')).toHaveText('Adjusted a little, so the words on it stay easy to read.');
  await sheet(page).getByRole('button', {name: 'Save'}).click();
  await expect(sheet(page)).toHaveCount(0);
  const palette = sent.profile?.design?.palette;
  expect(palette?.primary).not.toBe('#808080');
  expect(contrast(palette?.primary ?? '#000000', palette?.paper ?? '#000000')).toBeGreaterThanOrEqual(4.5);
});

test('the picture behind the design in use stays, and can be softer or off', async ({page}) => {
  const {default: collection} = await import('../../../contracts/templates/premium-collection.json', {with: {type: 'json'}});
  const sent = await templates(page, true, {...PROFILE, design: {...collection.emerald, name: 'Sage Leaves'}, background: PICTURE});
  await expect(page.locator('.carousel-caption p')).toContainText('Sage Leaves1 of 10');
  await page.getByRole('button', {name: 'Customise'}).click();
  await tab(page, 'Artwork');
  const picture = sheet(page).locator('.pi-background');
  await expect(sheet(page).getByText('Your picture')).toBeVisible();
  await sheet(page).getByRole('radio', {name: 'Soft'}).click();
  await expect(picture).toHaveCSS('opacity', '0.5');
  await sheet(page).getByRole('radio', {name: 'Off'}).click();
  await expect(picture).toHaveCount(0);
  await sheet(page).getByRole('radio', {name: 'Full'}).click();
  await expect(picture).toHaveCSS('opacity', '1');
  await sheet(page).getByRole('radio', {name: 'Soft'}).click();
  await sheet(page).getByRole('button', {name: 'Save'}).click();
  await expect(sheet(page)).toHaveCount(0);
  expect(sent.profile?.design?.backdrop).toBe('soft');
  expect(sent.profile?.background === PICTURE).toBe(true);
});

test('changes that were not saved wait until Customise is opened again', async ({page}) => {
  const sent = await templates(page);
  await customise(page);
  await sheet(page).getByRole('button', {name: 'Clay and sand'}).click();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Not saved yet. Open Customise to go on.')).toBeVisible();
  expect(sent.profile).toBeNull();
  await page.getByRole('button', {name: 'Customise'}).click();
  await expect(sheet(page).getByRole('button', {name: 'Clay and sand'})).toHaveAttribute('aria-pressed', 'true');
  await sheet(page).getByRole('button', {name: 'Start again'}).click();
  await expect(sheet(page).getByRole('button', {name: 'From your logo'})).toHaveAttribute('aria-pressed', 'true');
});

test('without Premium there is nothing to customise', async ({page}) => {
  await templates(page, false, null);
  await expect(page.getByRole('button', {name: 'Customise'})).toHaveCount(0);
  await page.getByRole('button', {name: 'Next design'}).click();
  await expect(page.getByRole('button', {name: 'Unlock with Premium'})).toBeVisible();
  await expect(page.getByRole('button', {name: 'Customise'})).toHaveCount(0);
});

for (const [width, height, colorScheme] of [[320, 640, 'light'], [390, 844, 'dark'], [1440, 900, 'light']] as const) {
  test(`Customise fits and is accessible at ${width} ${colorScheme}`, async ({page}) => {
    await page.emulateMedia({colorScheme, reducedMotion: 'reduce'});
    await page.setViewportSize({width, height});
    await templates(page);
    await customise(page);
    for (const name of ['Colours', 'Text', 'Artwork']) {
      await tab(page, name);
      await noHorizontalOverflow(page);
      expect(await sheet(page).evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
      const audit = await new AxeBuilder({page}).include('dialog[open]').analyze();
      expect(audit.violations.flatMap(v => v.nodes.map(node => v.id + ' ' + node.html.slice(0, 160)))).toEqual([]);
      const small = await sheet(page).locator('button, input').evaluateAll(all => all.filter(el => el.getBoundingClientRect().height < 44).map(el => el.textContent));
      if (width < 1000) expect(small.filter(text => !['Colours', 'Text', 'Artwork', 'Off', 'Soft', 'Full', ''].includes(text ?? ''))).toEqual([]);
      await expect(sheet(page).getByRole('button', {name: 'Save'})).toBeInViewport({ratio: 1});
    }
  });
}
