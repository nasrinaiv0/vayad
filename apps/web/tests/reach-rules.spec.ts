import {expect, test} from '@playwright/test';
import {isPhone, readPhone, readUsername, shownPhone, splitPhone, waysOf} from '../src/features/clients/reach';
import {choicesFor} from '../src/features/send/apps';

/* The rules a client's number and usernames are stored by. The database has the same ones. */

test('a phone number is stored with its country, however it was typed', () => {
  const cases: ReadonlyArray<[string, string, string | null]> = [
    ['0900 000 0001', 'PH', '+639000000001'], ['900 000 0001', 'PH', '+639000000001'], ['63 900 000 0001', 'PH', '+639000000001'],
    ['+63 (900) 000-0001', 'US', '+639000000001'], ['0063 900 000 0001', 'US', '+639000000001'], ['٠٩٠٠ ٠٠٠ ٠٠٠١', 'PH', '+639000000001'],
    ['(202) 555-0100', 'US', '+12025550100'], ['06 0000 0000', 'IT', '+390600000000'], ['01632 960000', 'GB', '+441632960000'],
    ['', 'PH', ''], ['  ', 'PH', ''], ['+', 'PH', null], ['12', 'PH', null], ['call me', 'PH', null], ['0900 000 0001 ext 2', 'PH', null], ['1234567890123456', 'PH', null],
  ];
  for (const [typed, country, stored] of cases) expect(readPhone(typed, country), typed).toBe(stored);
});

test('a stored number is shown with the country it belongs to', () => {
  expect(splitPhone('+639000000001', 'US')).toEqual({country: 'PH', rest: '9000000001'});
  expect(splitPhone('+12025550100', 'CA')).toEqual({country: 'CA', rest: '2025550100'});
  expect(splitPhone('+12025550100', 'PH')).toEqual({country: 'US', rest: '2025550100'});
  expect(shownPhone('+639000000001')).toBe('+63 900 000 0001');
  expect(shownPhone('')).toBe('');
  expect(isPhone('+0900000000')).toBe(false);
});

test('a username is read from what people paste', () => {
  for (const typed of ['dirk.example', '@dirk.example', 'https://m.me/dirk.example', 'https://www.facebook.com/dirk.example/?ref=1', 'facebook.com/dirk.example', 'https://www.messenger.com/t/dirk.example'])
    expect(readUsername('messenger', typed), typed).toBe('dirk.example');
  expect(readUsername('messenger', 'https://www.facebook.com/profile.php?id=100000000000001')).toBe('100000000000001');
  expect(readUsername('instagram', 'https://www.instagram.com/dirk_example?igsh=abc')).toBe('dirk_example');
  expect(readUsername('telegram', 'https://t.me/dirk_example')).toBe('dirk_example');
  expect(readUsername('telegram', '')).toBe('');
  // A group link, a sentence or another site is no username.
  for (const typed of ['https://t.me/+AbCdEf', 'dirk example', 'https://evil.example/dirk', 'abc']) expect(readUsername('telegram', typed), typed).toBeNull();
});

test('an older or broken record has no ways instead of wrong ones', () => {
  expect(waysOf({id: '1', name: 'Dirk', email: '', phone: 7, channel: 'fax', opted_out: 'yes'}))
    .toEqual({phone: '', messenger: '', instagram: '', telegram: '', channel: '', opted_out: false});
});

test('the list starts with what the client likes, then what already works', () => {
  const to = {email: 'dirk@example.test', phone: '+639000000001', messenger: '', instagram: '', telegram: ''};
  expect(choicesFor(to, '', 'android').map(({place, way}) => place + ' ' + way)).toEqual(['email chat', 'whatsapp chat', 'telegram chat', 'sms chat', 'viber pick', 'line pick', 'messenger ask', 'instagram ask']);
  expect(choicesFor(to, 'viber', 'computer').map(({place}) => place)).toEqual(['viber', 'email', 'whatsapp', 'telegram', 'messenger', 'instagram']);
  expect(choicesFor({...to, phone: ''}, 'messenger', 'iphone')[0]).toEqual({place: 'messenger', way: 'ask'});
});
