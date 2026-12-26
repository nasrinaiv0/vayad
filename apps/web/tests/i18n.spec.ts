import {expect, test} from '@playwright/test';
import {bestLanguage, LANGUAGES} from '../src/lib/i18n/languages';
import {format, parse, type Values} from '../src/lib/i18n/message';

const say = (text: string, values: Values = {}, language = 'en') => format(parse(text), values, language);

test('plain text and names in braces', () => {
  expect(say('Save draft')).toBe('Save draft');
  expect(say('Send to {client}', {client: 'Mira {Studio}'})).toBe('Send to Mira {Studio}');
  expect(say('{a}{b} · {a}', {a: 'x', b: 2})).toBe('x2 · x');
  expect(say("Write '{amount}' where the total goes. It's shown once.")).toBe("Write {amount} where the total goes. It's shown once.");
});

test('counts follow the plural rules of the language, with its own digits and separators', () => {
  const drafts = '{count, plural, =0 {No drafts} one {# draft} other {# drafts}}';
  expect([0, 1, 2, 12_000].map(count => say(drafts, {count}))).toEqual(['No drafts', '1 draft', '2 drafts', '12,000 drafts']);
  const russian = '{count, plural, one {# черновик} few {# черновика} many {# черновиков} other {# черновика}}';
  expect([1, 3, 5, 21].map(count => say(russian, {count}, 'ru'))).toEqual(['1 черновик', '3 черновика', '5 черновиков', '21 черновик']);
  const arabic = '{count, plural, zero {لا مسودات} one {مسودة} two {مسودتان} few {# مسودات} many {# مسودة} other {# مسودة}}';
  expect([0, 1, 2].map(count => say(arabic, {count}, 'ar'))).toEqual(['لا مسودات', 'مسودة', 'مسودتان']);
  // Cebuano has one form for some counts and another for the rest. A form the text leaves out is "other".
  expect(say('{count, plural, other {# ka draft}}', {count: 4}, 'ceb')).toBe('4 ka draft');
});

test('a choice, a value inside a form, and a form inside a form', () => {
  const by = '{way, select, email {Sent by email} other {Opened in {app}}}';
  expect(say(by, {way: 'email', app: ''})).toBe('Sent by email');
  expect(say(by, {way: 'viber', app: 'Viber'})).toBe('Opened in Viber');
  expect(say('{n, plural, one {# day {when, select, before {before} other {after}}} other {# days {when, select, before {before} other {after}}}}', {n: 3, when: 'before'})).toBe('3 days before');
});

test('a sentence with a link stays one sentence', () => {
  const parts = parse('Read the <terms>terms</terms> for {plan}.');
  const pieces = format(parts, {plan: 'Premium'}, 'en', {terms: inner => ({link: inner.join('')})});
  expect(pieces).toEqual(['Read the ', {link: 'terms'}, ' for Premium.']);
  // A word can move to another place in another language, and a smaller-than sign is only a sign.
  expect(format(parse('{plan}: <terms>mga kondisyon</terms>'), {plan: 'Premium'}, 'ceb', {terms: inner => ({link: inner.join('')})})).toEqual(['Premium: ', {link: 'mga kondisyon'}]);
  expect(say('5 < 10')).toBe('5 < 10');
});

test('a broken text is refused with its place, never shown half', () => {
  for (const broken of ['{count', 'x}', '{count, plural, one {# draft}}', '{count, plural, one {a} one {b} other {c}}', '{x, date}', '<a>open', '<a>x</b>', '{ }'])
    expect(() => parse(broken), broken).toThrow(/at \d+/);
  expect(() => say('Send to {client}')).toThrow(/client/);
  expect(() => say('{count, plural, other {#}}', {count: 'two'})).toThrow(/count/);
});

test('a device gets the closest language that is offered', () => {
  const all = new Set(LANGUAGES.map(({code}) => code));
  const asked = {'es-MX': 'es', 'tl-PH': 'fil', 'ceb-PH': 'ceb', 'zh-TW': 'zh-Hant', 'zh-Hant-HK': 'zh-Hant', 'zh-CN': 'zh-Hans', 'pt-PT': 'pt-BR', 'in': 'id', 'en-PH': 'en', 'xx-YY': 'en'};
  for (const [tag, code] of Object.entries(asked)) expect(bestLanguage([tag], all), tag).toBe(code);
  expect(bestLanguage(['xx', 'fr-CA', 'de'], all)).toBe('fr');
  expect(bestLanguage(['fr'], new Set(['en'])), 'French is not finished').toBe('en');
  expect(new Set(LANGUAGES.map(({code}) => code)).size).toBe(LANGUAGES.length);
  // The names are what people look for, so each is written in the language itself and the browser knows the code.
  for (const {code} of LANGUAGES) expect(() => new Intl.PluralRules(code), code).not.toThrow();
});
