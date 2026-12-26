import AxeBuilder from '@axe-core/playwright';
import {expect, test, type Locator, type Page} from '@playwright/test';
import encodeQR from 'qr';
import cases from '../../../contracts/templates/invoice-cases.json' with {type: 'json'};
import {bankMethod} from '../src/features/payments/bankMethod';
import {presetsFor} from '../src/features/payments/presets';
import {aboutCode, readLink, whyNot} from '../src/features/payments/readPicture';
import {noHorizontalOverflow, settled} from './helpers';
import {prepare} from './sessionFixture';

test.use({baseURL: 'http://127.0.0.1:4174'});
const stored = (why: string) => cases.pay_codes.find(item => item.why === why)?.code ?? '';
const MERCHANT = stored('merchant code, right checksum'), WITH_AMOUNT = stored('merchant code with an amount');
/** A picture of a QR code, as somebody saves it from their wallet. */
const picture = (text: string) => ({name: 'code.gif', mimeType: 'image/gif', buffer: Buffer.from(encodeQR(text, 'gif', {scale: 6}))});

test('a code says who it pays, what it opens and whether it asks for a set amount', () => {
  expect(aboutCode(MERCHANT)).toEqual({opens: 'Pays LUNA CO', amount: ''});
  expect(aboutCode(WITH_AMOUNT)).toEqual({opens: 'Pays LUNA CO', amount: '1500.00'});
  expect(aboutCode('https://pay.example.com/luna/')).toEqual({opens: 'Opens pay.example.com/luna', amount: ''});
  expect(aboutCode('upi://pay?pa=luna@example&pn=Luna%20Studio&am=250')).toEqual({opens: 'Pays Luna Studio', amount: '250'});
  expect(aboutCode(stored('European bank transfer'))).toEqual({opens: 'Pays Luna Studio', amount: 'EUR12.30'});
});

test('a link is used with or without https, and never an unsafe one', () => {
  expect(readLink(' pay.example.com/luna ')).toBe('https://pay.example.com/luna');
  expect(readLink('HTTPS://pay.example.com/luna')).toBe('https://pay.example.com/luna');
  for (const bad of ['http://pay.example.com', 'javascript:alert(1)', 'luna', '', 'https://name@pay.example.com']) expect(readLink(bad), bad).toBeNull();
  expect(whyNot('http://pay.example.com')).toContain('isn’t secure');
  expect(whyNot(stored('wrong checksum'))).toContain('damaged');
  expect(whyNot('WIFI:S:Luna;;')).toContain('isn’t a payment code');
});

test('names follow the country, and bank details can become a method once', () => {
  expect(presetsFor('PH').map(p => p.name)).toEqual(['GCash', 'Maya', 'QR Ph', 'Bank transfer', 'PayPal', 'Wise']);
  expect(presetsFor('XX').map(p => p.name)).toEqual(['Bank transfer', 'PayPal', 'Wise']);
  const profile = {bankName: 'Harbor Bank', accountName: 'Luna Studio', accountNumber: '0012 3456', paymentMethods: []};
  const bank = bankMethod(profile);
  expect(bank).toEqual({name: 'Bank transfer', details: 'Harbor Bank\nLuna Studio\n0012 3456', code: null});
  expect(bankMethod({bankName: '', accountName: ' ', accountNumber: '', paymentMethods: []})).toBeNull();
  expect(bankMethod({...profile, paymentMethods: [{name: 'Bank', details: 'Account 0012 3456', code: null}]})).toBeNull();
  expect(bankMethod({...profile, accountNumber: '', paymentMethods: [{name: 'Bank transfer', details: 'Harbor Bank\nLuna Studio', code: null}]})).toBeNull();
});

async function openPayments(page: Page) {
  const session = await prepare(page, true, 'Luna Studio');
  await session.login();
  await toPayments(page);
}
/** From the first question of setup to its payment step. */
async function toPayments(page: Page) {
  await page.getByRole('radio', {name: /For a business/}).click();
  await page.getByRole('button', {name: 'Continue', exact: true}).click();
  await page.getByLabel('Business name').fill('Luna Studio');
  await page.getByRole('button', {name: 'Use name'}).click();
  const payment = page.getByRole('heading', {name: 'How clients pay you'});
  for (let i = 0; i < 4 && !await payment.isVisible(); i++) {
    await page.getByRole('button', {name: 'Continue', exact: true}).click();
    await page.waitForTimeout(100);
  }
  await expect(payment).toBeVisible();
}
async function add(page: Page, name: string, fill: (form: Locator) => Promise<void>) {
  await page.getByRole('button', {name: /^Add (a payment method|another)$/}).click();
  const form = page.getByRole('dialog', {name: 'Add a payment method'});
  await form.getByRole('button', {name, exact: true}).click();
  await fill(form);
  await form.getByRole('button', {name: 'Add method'}).click();
  await expect(form).toBeHidden();
}
const methods = (page: Page) => page.getByRole('list', {name: 'Payment methods'}).getByRole('listitem');

for (const viewport of [{width: 320, height: 640}, {width: 390, height: 844}, {width: 1440, height: 900}]) {
  test(`adds, orders and removes payment methods at ${viewport.width}px`, async ({page, baseURL}) => {
    const outside: string[] = [];
    page.on('request', request => { if (!request.url().startsWith(baseURL ?? '') && !request.url().startsWith('blob:') && !request.url().includes('vayad-fixture')) outside.push(request.url()); });
    await page.setViewportSize(viewport);
    await openPayments(page);
    await expect(page.getByText('Vayad prints your codes and never handles the money.')).toHaveCount(1);

    await add(page, 'GCash', async form => {
      await expect(form.getByLabel('Name', {exact: true})).toHaveValue('GCash');
      // A picture that isn't a payment code is refused in plain words, and nothing is kept.
      await form.getByLabel('Choose picture').setInputFiles(picture('WIFI:S:Luna;;'));
      await expect(form.getByRole('alert')).toContainText('This isn’t a payment code');
      await form.getByLabel('Choose picture').setInputFiles(picture(MERCHANT));
      await expect(form.getByRole('img', {name: 'QR code for GCash'})).toBeVisible();
      await expect(form.getByText('Pays LUNA CO')).toBeVisible();
      await settled(page);
      expect((await new AxeBuilder({page}).include('dialog[open]').analyze()).violations).toEqual([]);
      expect(await form.evaluate(dialog => dialog.scrollWidth <= dialog.clientWidth)).toBe(true);
    });
    await add(page, 'PayPal', async form => {
      await form.getByRole('button', {name: 'Paste link'}).click();
      await expect(form.getByLabel('Payment link')).toBeFocused();
      await form.getByLabel('Payment link').fill('http://pay.example.com/luna');
      await form.getByRole('button', {name: 'Add method'}).click();
      await expect(form.getByRole('alert')).toContainText('https://');
      await form.getByLabel('Payment link').fill('pay.example.com/luna');
      await expect(form.getByText('Opens pay.example.com/luna')).toBeVisible();
    });
    await add(page, 'Bank transfer', async form => {
      await form.getByRole('button', {name: 'Add method'}).click();
      await expect(form.getByRole('alert')).toContainText('Add details or a QR code');
      await form.getByLabel(/^Details/).fill('Harbor Bank\nLuna Studio\n0012 3456');
    });
    await expect(methods(page)).toHaveText([/GCash/, /PayPal/, /Harbor Bank/]);
    await expect(page.getByRole('button', {name: 'Add another'})).toHaveCount(0);
    await expect(page.getByText('Three is the most one invoice can show.')).toBeVisible();
    // One column, whatever the width.
    const boxes = await methods(page).evaluateAll(rows => rows.map(row => row.getBoundingClientRect()).map(({left, top, bottom}) => ({left, top, bottom})));
    expect(boxes.every((box, i) => box.left === boxes[0]?.left && (i === 0 || box.top >= (boxes[i - 1]?.bottom ?? 0)))).toBe(true);

    // By keyboard: the order changes, the focus stays with the method, and the change is said aloud.
    await page.getByRole('button', {name: 'Move Bank transfer up'}).press('Enter');
    await expect(methods(page)).toHaveText([/GCash/, /Harbor Bank/, /PayPal/]);
    await expect(page.getByRole('button', {name: 'Move Bank transfer up'})).toBeFocused();
    await expect(page.getByText('Bank transfer is now 2 of 3.')).toBeAttached();

    await page.getByRole('button', {name: 'Remove GCash'}).click();
    await expect(methods(page)).toHaveCount(2);
    await page.getByRole('button', {name: 'Undo'}).press('Enter');
    await expect(methods(page)).toHaveText([/GCash/, /Harbor Bank/, /PayPal/]);
    await expect(page.getByRole('button', {name: 'Edit GCash'})).toBeFocused();

    await page.getByRole('button', {name: 'Edit GCash'}).click();
    const form = page.getByRole('dialog', {name: 'Edit GCash'});
    await form.getByRole('button', {name: 'Remove code'}).click();
    await expect(form.getByLabel('Choose picture')).toBeFocused();
    await form.getByLabel('Choose picture').setInputFiles(picture(WITH_AMOUNT));
    await expect(form.getByText('Always asks for 1500.00')).toBeVisible();
    await form.getByRole('button', {name: 'Close'}).click();
    await expect(methods(page).first().getByText('Always asks for')).toHaveCount(0);

    await settled(page);
    expect((await new AxeBuilder({page}).analyze()).violations).toEqual([]);
    expect(await noHorizontalOverflow(page)).toBe(true);
    expect(outside, 'the pictures stay on the device').toEqual([]);
  });
}

test('reads a code from a photo taken at an angle, with a logo in its middle', async ({page, context}) => {
  const photo = await context.newPage();
  await photo.setViewportSize({width: 900, height: 1100});
  await photo.setContent(`<body style="margin:0;height:100vh;background:linear-gradient(120deg,#c9d3cc,#8d9a94);display:grid;place-items:center;perspective:1400px">
    <div style="width:520px;padding:44px;background:#fdfdf8;border-radius:28px;font:600 30px sans-serif;text-align:center;transform:rotateX(14deg) rotateY(-16deg) rotateZ(7deg);filter:blur(.7px) contrast(.86)">
      Scan to pay<div style="position:relative;margin:28px 0">${encodeQR(MERCHANT, 'svg', {ecc: 'quartile'})}
      <b style="position:absolute;inset:44%;border-radius:12px;background:#1452c8;border:6px solid #fff"></b></div>LUNA CO</div>`);
  const shot = await photo.screenshot({type: 'jpeg', quality: 60});
  await photo.close();
  await openPayments(page);
  await page.getByRole('button', {name: 'Add a payment method'}).click();
  const form = page.getByRole('dialog', {name: 'Add a payment method'});
  await form.getByLabel('Choose picture').setInputFiles({name: 'photo.jpg', mimeType: 'image/jpeg', buffer: shot});
  await expect(form.getByText('Pays LUNA CO')).toBeVisible({timeout: 15_000});
  await form.getByRole('button', {name: 'Remove code'}).click();
  await form.getByLabel('Choose picture').setInputFiles({name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hello')});
  await expect(form.getByRole('alert')).toContainText('can’t be opened');
});

test('without Premium, setup keeps the bank details and says what Premium adds', async ({page}) => {
  await page.goto('http://127.0.0.1:4173/#welcome');
  await toPayments(page);
  await expect(page.getByLabel('Account number')).toBeVisible();
  await expect(page.getByText(/^Premium adds QR codes/)).toBeVisible();
  await expect(page.getByRole('button', {name: 'Add a payment method'})).toHaveCount(0);
});
