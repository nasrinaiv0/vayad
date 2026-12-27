import {mkdirSync, writeFileSync} from 'node:fs';
import {dirname, resolve} from 'node:path';
import {expect, test} from '@playwright/test';
import {catalogue} from '../../../tools/languages/apple.ts';
import {check} from '../../../tools/languages/check.ts';
import {collect, keyOf, type Text} from '../../../tools/languages/collect.ts';
import {openApp} from '../../../tools/languages/program.ts';
import {swiftTexts} from '../../../tools/languages/swift.ts';
import {wrap} from '../../../tools/languages/wrap.ts';

/** A small file next to the app, so that the tools read it the way they read the app. */
function sample(code: string) {
  const file = resolve(test.info().outputPath('sample'), 'Sample.tsx');
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, code);
  const program = openApp([file]), source = program.getSourceFile(file);
  if (!source) throw new Error('No sample');
  return {program, source};
}
const body = (jsx: string, before = '') => `import type {ReactNode} from 'react';
type Way = 'before' | 'after';
interface Props {name: string; count: number; way: Way; busy: boolean; children?: ReactNode; label: string}
const Icon = () => null;
${before}
export const Sample = ({name, count, way, busy}: Props) => <>${jsx}</>;
`;
function wrapped(jsx: string, before = '') {
  const {program, source} = sample(body(jsx, before)), {text, byHand} = wrap(program, source);
  return {jsx: /=> <>([\s\S]*)<\/>;/.exec(text)?.[1], before: /const Icon = \(\) => null;\n([\s\S]*)\nexport const Sample/.exec(text)?.[1], why: byHand.map(one => one.why), text};
}

test('wraps words between tags, sentences with values, and texts given to something that shows them', () => {
  expect(wrapped('<p>Saved on this device</p>').jsx).toBe("<p>{t('Saved on this device')}</p>");
  expect(wrapped('<p>Paid by {name.trim()} today</p>').jsx).toBe("<p>{t('Paid by {name} today', {name: name.trim()})}</p>");
  expect(wrapped('<button aria-label="Close" title={`Close ${name}`}><Icon/>Close</button>').jsx).toBe("<button aria-label={t('Close')} title={t('Close {name}', {name})}><Icon/>{t('Close')}</button>");
  // The field belongs to the label and is no part of what it says. Its placeholder is a text of its own.
  expect(wrapped('<label>Your name<input placeholder="Dirk" name="who"/></label>').jsx).toBe("<label>{t('Your name')}<input placeholder={t('Dirk')} name=\"who\"/></label>");
  expect(wrapped('<b>{busy ? "Saving…" : "Save"}</b>').jsx).toBe("<b>{busy ? t('Saving…') : t('Save')}</b>");
});

test('keeps the spaces, signs and braces that a person sees', () => {
  expect(wrapped('<p>\n  One line\n  and the next\n</p>').jsx?.replace(/\s*\n\s*/g, '')).toBe("<p>{t('One line and the next')}</p>");
  expect(wrapped('<p>Terms &amp; policies</p>').jsx).toBe("<p>{t('Terms & policies')}</p>");
  expect(wrapped('<p>You can’t, but you don\'t mind</p>').jsx).toBe("<p>{t('You can’t, but you don\\'t mind')}</p>");
  expect(wrapped('<p>{name}<span> is ready</span></p>').jsx).toBe("<p>{name}<span>{' '}{t('is ready')}</span></p>");
});

test('leaves alone and lists what only a person can put into one sentence', () => {
  for (const [jsx, why] of [
    ['<p>Read <a href="/terms">the terms</a> first</p>', 'elements inside the sentence need <T>'],
    ['<p>{count} invoices</p>', 'a number before a word needs {count, plural, …}'],
    ['<p>Hello {busy ? "you" : name}</p>', 'words are chosen in the code'],
    ['<p>Remind {way} the due date</p>', 'words are chosen in the code'],
    ['<p>Search {name.toLowerCase()}</p>', 'words are chosen in the code'],
    ['<p title={"Due " + name}>{name}</p>', 'put together with +'],
    ['<p title={(busy ? "Was due " : "Due ") + name}>{name}</p>', 'put together with +'],
  ] as const) expect([wrapped(jsx).jsx, wrapped(jsx).why], jsx).toEqual([jsx, [why]]);
  const constants = "const WAYS = [{id: 'before', title: 'Before it is due'}] as const;\nconst fail = () => { throw new Error('Sign in first'); };";
  expect(wrapped('<b>{name}</b>', constants)).toMatchObject({before: constants, why: ['a text or a code?', 'an error: does a person read it?']});
});

test('never touches what the machine reads, and can run twice', () => {
  const code = '<p className="card Big" data-kind="Two words" aria-live="polite" role="Status">{way === "before" ? name : ""} Vayad</p>';
  expect(wrapped(code)).toMatchObject({jsx: code, why: []});
  const first = wrapped('<p>Paid by {name}</p>', "const HINT = 'Up to three words.';\nfetch('Some Path');"), {program, source} = sample(first.text), second = wrap(program, source);
  expect(first.before).toBe("const HINT = t('Up to three words.');\nfetch('Some Path');");
  expect(first.text.match(/import \{t\} from/g)).toHaveLength(1);
  expect(second).toMatchObject({text: first.text, count: 0});
  // Another t in the file would be called in place of ours.
  expect(wrapped('<p>Paid</p>', 'const twice = [1].map(t => t * 2);')).toMatchObject({jsx: '<p>Paid</p>', why: ['something else is called t in this file']});
});

test('collects every text once, with its places and how much room it has', () => {
  const {source} = sample(`import {t} from '../../lib/i18n';
import {T} from '../../lib/i18n/T';
export const A = () => <><h2>{t('Send')}</h2><button>{t('Send')}</button><i>{t('Open', {}, 'noun')}</i><T text="Read the <a>terms</a>." tags={{a: <a/>}}/><input placeholder={t('Search')}/></>;
export const bad = (text: string) => [t(text), t('{count')];`);
  const {texts, problems} = collect([source]);
  expect(texts.map(text => [keyOf(text), text.kind, text.places.length])).toEqual([['Read the <a>terms</a>.', 'sentence', 1], ['Search', 'placeholder', 1], ['Send', 'button', 2], ['noun|Open', 'label', 1]]);
  expect(problems.map(problem => problem.replace(/^.*?: /, ''))).toEqual(['the text is not written out here', expect.stringContaining('expected')]);
});

const text = (english: string, kind: Text['kind'] = 'sentence'): Text => ({text: english, kind, places: []});
const mistakes = (language: string, english: string, given: string, kind?: Text['kind']) => check(language, {[english]: given}, [text(english, kind)]).mistakes.map(mistake => mistake.replace(/^“.*?” /, ''));

test('a translation is refused when it lost something or would say something false', () => {
  expect(check('de', {Save: 'Speichern'}, [text('Save'), text('Send')]).mistakes).toEqual(['“Send” is missing']);
  expect(check('de', {Save: 'Speichern', Old: 'Alt'}, [text('Save')]).mistakes).toEqual(['“Old” is no longer in the app']);
  expect(mistakes('de', 'Paid by {name}', 'Bezahlt')).toEqual(['needs the values {name} but has {}']);
  expect(mistakes('de', 'Read <a>this</a>', 'Lies das')).toEqual(['needs the links <a> but has <>']);
  expect(mistakes('de', 'Save', '  ')).toEqual(['is empty']);
  expect(mistakes('de', 'Paid by {name}', 'Bezahlt von {name')).toEqual([expect.stringContaining('can’t be read')]);
  expect(mistakes('de', 'Vayad sends it', 'Es wird gesendet')).toEqual(['lost the name “Vayad”']);
  // A button has little room. The same words in a sentence are fine.
  const long = 'Rechnung jetzt an alle Kunden senden';
  expect(mistakes('de', 'Send', long, 'button')).toEqual([expect.stringContaining('a button has room for')]);
  expect(mistakes('de', 'Send', long)).toEqual([]);
  expect(check('de', {'Send invoice': 'Send invoice'}, [text('Send invoice')])).toEqual({mistakes: [], notes: ['“Send invoice” is still English']});
});

test('every plural form of the language is there, and says its number where it stands for several', () => {
  const english = '{count, plural, one {One invoice} other {# invoices}}';
  expect(mistakes('ru', english, '{count, plural, one {# счёт} few {# счёта} many {# счетов} other {# счёта}}')).toEqual([]);
  expect(mistakes('ru', english, '{count, plural, one {Один счёт} few {# счёта} many {# счетов} other {# счёта}}')).toEqual([expect.stringContaining('needs # in “one”')]);
  expect(mistakes('ru', english, '{count, plural, one {# счёт} other {# счетов}}')).toEqual(['{count} needs the form “few”', '{count} needs the form “many”']);
  expect(mistakes('ar', english, '{count, plural, zero {لا فواتير} one {فاتورة} two {فاتورتان} few {# فواتير} many {# فاتورة} other {# فاتورة}}')).toEqual([]);
  expect(mistakes('ja', english, '{count, plural, one {# 件} other {# 件}}')).toEqual(['{count} has a form “one” that this language doesn’t use']);
  // Spanish has a form for a million, which the one for the rest covers.
  expect(mistakes('es', english, '{count, plural, one {Una factura} other {# facturas}}')).toEqual([]);
  expect(mistakes('ceb', english, '{count, plural, one {# ka invoice} other {# ka mga invoice}}')).toEqual([]);
});

test('the iPhone app gets the same translations under the keys that Swift looks for', () => {
  const invoices = '{count, plural, one {# invoice} other {# invoices}} for {client}';
  const {catalogue: made, byHand} = catalogue([text('Save'), text('100%'), text('{rate}% of {client}'), text(invoices), text('Read <a>this</a>')], new Map([
    ['de', {Save: 'Sichern', '{rate}% of {client}': '{client}: {rate} %', [invoices]: '{client}: {count, plural, one {# Rechnung} other {# Rechnungen}}'}]]));
  const say = (value: string) => ({stringUnit: {state: 'translated', value}});
  expect(made.strings).toEqual({
    Save: {localizations: {de: say('Sichern')}},
    '100%': {},
    '%@%% of %@': {localizations: {de: say('%2$@: %1$@ %%')}},
    '%lld invoices for %@': {localizations: {
      en: {variations: {plural: {one: say('%1$lld invoice for %2$@'), other: say('%1$lld invoices for %2$@')}}},
      de: {variations: {plural: {one: say('%2$@: %1$lld Rechnung'), other: say('%2$@: %1$lld Rechnungen')}}},
    }},
  });
  expect(byHand).toEqual(['“Read <a>this</a>”: a link in the sentence']);
});

test('texts in Swift are read with their values, also when a value has quotes of its own', () => {
  expect([...swiftTexts('Text("Edit \\(item.name(for: "x)"))") // "not this"\nButton("Save") { say("Say \\"hi\\"") }')]).toEqual(['x)', 'Edit \0', 'Save', 'Say "hi"']);
});
