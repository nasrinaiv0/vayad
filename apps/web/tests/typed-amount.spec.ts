import {expect, test} from '@playwright/test';
import {amountToType, typedAmount} from '../src/lib/typedAmount';

test('an amount is read with the marks of the person’s own format', () => {
  for (const [typed, locale, read] of [
    ['100,50', 'de-DE', '100.50'], ['1.234,50', 'de-DE', '1234.50'], ['1.234', 'de-DE', '1234'], ['20000', 'id-ID', '20000'], ['1 000,75', 'fr-FR', '1000.75'],
    ['1,234.50', 'en-US', '1234.50'], ['1,234', 'en-US', '1234'], ['1,00,000.5', 'en-IN', '100000.5'], ['1’000.75', 'de-CH', '1000.75'], ['٣٠٠٫٥', 'ar-EG', '300.5'],
    // The other mark before one or two digits can only be the cents.
    ['100,50', 'en-US', '100.50'], ['100.50', 'de-DE', '100.50'], ['007', 'en-US', '7'],
  ] as const) expect(typedAmount(typed, 'EUR', locale), `${typed} in ${locale}`).toBe(read);
});

test('an amount that fits no reading is refused and never guessed', () => {
  for (const [typed, locale] of [['1,234', 'de-DE'], ['1.234', 'en-US'], ['12,34,5', 'en-US'], ['1,2345', 'en-US'], ['1.234.50', 'de-DE'], ['1,234,50', 'en-US'], ['1.2.3', 'en-US'],
    ['', 'en-US'], [',', 'de-DE'], ['-5', 'en-US'], ['5 EUR', 'en-US'], ['1e3', 'en-US'], ['10.', 'en-US']] as const) expect(typedAmount(typed, 'EUR', locale), `${typed} in ${locale}`).toBeNull();
  expect(typedAmount('100.5', 'JPY', 'en-US')).toBeNull();
  expect(typedAmount('1,500', 'KWD', 'de-DE')).toBe('1.500');
});

test('the amount in the field is written the way it is read', () => {
  expect(amountToType('8250.50', 'de-DE')).toBe('8250,50');
  for (const locale of ['de-DE', 'en-US', 'ar-EG', 'fr-FR']) expect(typedAmount(amountToType('8250.50', locale), 'EUR', locale)).toBe('8250.50');
});
