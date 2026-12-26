import {expect, test} from '@playwright/test';
import cases from '../../../contracts/templates/invoice-cases.json' with {type: 'json'};
import logoLines from '../../../contracts/templates/logo-lines.json' with {type: 'json'};
import collection from '../../../contracts/templates/premium-collection.json' with {type: 'json'};
import {backdropStrength, brandDesign, handPalette} from '../src/features/design/brand';
import {documentTitle, titleLines} from '../src/features/design/documentTitle';
import {edges} from '../src/features/design/logoLines';
import {printedAmount, printedDay, printedTotal} from '../src/features/design/printed';
import {isPaymentMethods, methodsText, payCode, qrShape, readPayCode, scanTarget} from '../src/features/design/scan';
import {contrast, isTemplateSpec, onColour} from '../src/features/design/spec';

// The service runs the same cases (test_payment_methods.py), so the screen and the PDF always agree.
test('payment codes, links and text follow the shared cases', () => {
  for (const {code, ok, why, ...rest} of cases.pay_codes) expect(payCode(code), why).toBe(ok ? 'stored' in rest ? rest.stored : code : null);
  for (const {payment, website, code, label} of cases.scan_targets) expect(scanTarget(payment, website)).toEqual(code ? {code, label} : null);
  for (const {methods, text} of cases.method_texts) {
    if (!isPaymentMethods(methods)) throw new Error('A case has methods the app refuses: ' + text);
    expect(methodsText(methods)).toBe(text);
  }
});

test('a logo is read as lines, the same way as in the PDF', () => {
  const dots = logoLines.pixels.flat().flatMap(hex => [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).concat(255));
  expect([...edges(dots, logoLines.pixels[0]?.length ?? 0, logoLines.pixels.length)]).toEqual(logoLines.lines.flat());
});

test('a title prints in the same lines and size as in the PDF', () => {
  for (const {title, lines, size} of cases.titles) {
    const printed = titleLines(title);
    expect(printed.lines, title).toEqual(lines);
    expect(Number(printed.size.toFixed(2)), title).toBe(size);
  }
  expect([documentTitle(null), documentTitle({document_title: ''}), documentTitle({document_title: 'Tax invoice'})]).toEqual(['Invoice', 'Invoice', 'Tax invoice']);
});

test('a design takes the logo’s colours the same way in the browser and the service', () => {
  for (const {design, colours, palette} of cases.brands) {
    const spec: unknown = Object.entries(collection).find(([key]) => key === design)?.[1];
    if (!isTemplateSpec(spec)) throw new Error('Unknown design ' + design);
    expect(brandDesign(spec, colours).palette, design).toEqual(palette);
  }
});

test('the background is as strong on screen as in the PDF', () => {
  for (const {strength, ...setting} of cases.backdrops) {
    const spec: unknown = {...collection.emerald, ...('backdrop' in setting ? {backdrop: setting.backdrop} : {})};
    if (strength === undefined) expect(isTemplateSpec(spec), setting.why).toBe(false);
    else if (!isTemplateSpec(spec)) throw new Error('Refused backdrop ' + strength);
    else expect(backdropStrength(spec)).toBe(strength);
  }
});

test('words stay readable on any two colours picked by hand', () => {
  const {palette} = collection.imperial;
  expect(handPalette(palette, '#0F1F3D', '#B8893B')).toMatchObject({adjusted: false, palette: {primary: '#0F1F3D', metal: '#B8893B'}});
  // A middle grey reads badly with both text colours, so each side moves until one of them reads well.
  expect(handPalette(palette, '#767676', '#767676').adjusted).toBe(true);
  for (let i = 0; i < 512; i++) {
    const hex = '#' + [i >> 6, (i >> 3) & 7, i & 7].map(v => Math.round(v * 255 / 7).toString(16).padStart(2, '0')).join('').toUpperCase();
    const made = handPalette(palette, hex, hex).palette;
    for (const band of [made.primary, made.secondary, made.metal]) expect(contrast(band, onColour(band, made)), hex + ' ' + band).toBeGreaterThanOrEqual(4.5);
  }
});

test('refuses more than three methods and codes that are not payments', () => {
  const card = {name: 'Card', details: '', code: 'https://pay.example.com/luna'};
  expect(isPaymentMethods([card, card, card])).toBe(true);
  expect(isPaymentMethods([card, card, card, card])).toBe(false);
  for (const bad of [{...card, name: ''}, {...card, name: 'A\nB'}, {...card, details: 'a'.repeat(161)}, {...card, code: 'javascript:alert(1)'}]) {
    expect(isPaymentMethods([bad]), JSON.stringify(bad)).toBe(false);
  }
});

test('a merchant code says who is paid, and every code is drawn whole', () => {
  const paid = cases.pay_codes.find(c => c.why === 'merchant code with an amount')?.code ?? '';
  expect(readPayCode(paid)).toEqual({name: 'LUNA CO', amount: '1500.00'});
  expect(readPayCode('https://pay.example.com')).toEqual({name: '', amount: ''});
  const {size, path} = qrShape(paid);
  expect(size).toBeGreaterThan(20);
  expect(path).toMatch(/^(M\d+ \d+h\d+v1h-\d+z)+$/);
});

test('amounts and dates print as they do in the PDF', () => {
  expect(printedTotal('PHP', '58072')).toBe('PHP 58,072.00');
  expect(printedAmount('PHP', '1234567.5')).toBe('1,234,567.50');
  expect(printedAmount('USD', '0.1234')).toBe('0.1234');
  expect(printedAmount('JPY', '1000')).toBe('1,000');
  expect(printedAmount('KWD', '12.5')).toBe('12.500');
  expect(printedAmount('PHP', '-999')).toBe('-999.00');
  expect(printedAmount('PHP', null)).toBeNull();
  expect(printedAmount('PHP', '')).toBeNull();
  expect(printedDay('2026-12-01')).toBe('Dec 1, 2026');
});
