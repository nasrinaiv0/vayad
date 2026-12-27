/**
 * Compares a translated file with the texts of the app, and refuses one that would show something broken or false:
 *
 *   node tools/languages/check.ts [LANGUAGE…]        without a language: every file in contracts/languages
 *
 * Mistakes stop it: a text that is missing or no longer used, one that can't be read, a value, link or name that got lost, a
 * plural form that the language needs or doesn't have, an empty text, and a button that is much longer than the English
 * one. Notes are for a person to look at: a text that stayed English, and a number that is written differently.
 */
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {BORROWED, LANGUAGES as KNOWN} from '../../apps/web/src/lib/i18n/languages.ts';
import {parse, type Part} from '../../apps/web/src/lib/i18n/message.ts';
import {collect, keyOf, type Text} from './collect.ts';
import {appFiles, LANGUAGES, openApp, translated} from './program.ts';
import {NAMES} from './words.ts';

export interface Report {mistakes: string[]; notes: string[]}

const count = (text: string, name: string) => text.match(new RegExp(`(?<![\\p{L}\\p{N}])${name}(?![\\p{Ll}\\p{N}])`, 'gu'))?.length ?? 0;

interface Shape {values: Set<string>; tags: string[]; plurals: Map<string, ReadonlyMap<string, readonly Part[]>>; selects: Map<string, string[]>; words: string}
/** What a text is made of: its values, links, forms and plain words. */
function shapeOf(parts: readonly Part[]): Shape {
  const shape: Shape = {values: new Set(), tags: [], plurals: new Map(), selects: new Map(), words: ''};
  const walk = (inside: readonly Part[], counted: boolean): void => inside.forEach(part => {
    if (typeof part === 'string') { if (counted) shape.words += part; }
    else if (part.kind === 'value') shape.values.add(part.name);
    else if (part.kind === 'tag') { if (counted) shape.tags.push(part.name); walk(part.inner, counted); }
    else if (part.kind === 'choice') {
      shape.values.add(part.name);
      if (part.by === 'plural') shape.plurals.set(part.name, part.forms); else shape.selects.set(part.name, [...part.forms.keys()].sort());
      // Every form says the same thing, so only one of them is counted. A value may be left out of a form like "one day".
      for (const [form, inner] of part.forms) walk(inner, counted && form === 'other');
    }
  });
  walk(parts, true);
  return shape;
}

/** Which whole numbers a plural form stands for, as far as an invoice app counts. */
function formsOf(language: string): ReadonlyMap<string, readonly number[]> {
  const rules = new Intl.PluralRules([language, ...BORROWED[language] ?? []]), forms = new Map<string, number[]>();
  for (const form of rules.resolvedOptions().pluralCategories) forms.set(form, []);
  for (let n = 0; n <= 1000; n++) forms.get(rules.select(n))?.push(n);
  return forms;
}
const says = (parts: readonly Part[]): boolean => parts.some(part => typeof part !== 'string' && (part.kind === 'count' || (part.kind === 'tag' && says(part.inner))
  || (part.kind === 'choice' && [...part.forms.values()].some(says))));

function pluralMistakes(source: Shape, target: Shape, forms: ReadonlyMap<string, readonly number[]>): string[] {
  const mistakes: string[] = [];
  for (const [name, given] of target.plurals) {
    const original = source.plurals.get(name);
    if (!original) continue;
    for (const [form, inner] of given) {
      if (form.startsWith('=')) continue;
      const numbers = forms.get(form);
      if (!numbers) { mistakes.push(`{${name}} has a form “${form}” that this language doesn’t use`); continue; }
      // "one" is only 1 in English, but also 21 in Russian, and then the number has to be there.
      if (numbers.length !== 1 && !says(inner) && says(original.get('other') ?? [])) mistakes.push(`{${name}} needs # in “${form}”, because it stands for more than one number`);
    }
    // Spanish, French, Italian and Portuguese use "many" for a million. The form for the rest is right enough there.
    for (const [form, numbers] of forms) if (numbers.length && !given.has(form)) mistakes.push(`{${name}} needs the form “${form}”`);
  }
  for (const name of source.plurals.keys()) if (!target.plurals.has(name)) mistakes.push(`{${name}} is no longer counted: use {${name}, plural, …}`);
  return mistakes;
}

/** Letters of East Asia are twice as wide. */
const width = (text: string) => Array.from(text).reduce((sum, letter) => sum + (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(letter) ? 2 : 1), 0);
const list = (names: Iterable<string>) => [...names].sort().join(', ');

function compare({text, kind}: Text, given: string, forms: ReadonlyMap<string, readonly number[]>): Report {
  const mistakes: string[] = [], notes: string[] = [];
  if (!given.trim()) return {mistakes: ['is empty'], notes};
  let parts: readonly Part[];
  try { parts = parse(given); } catch (error) { return {mistakes: ['can’t be read: ' + (error instanceof Error ? error.message : String(error))], notes}; }
  const source = shapeOf(parse(text)), target = shapeOf(parts);
  if (list(source.values) !== list(target.values)) mistakes.push(`needs the values {${list(source.values)}} but has {${list(target.values)}}`);
  if (list(source.tags) !== list(target.tags)) mistakes.push(`needs the links <${list(source.tags)}> but has <${list(target.tags)}>`);
  for (const [name, keys] of source.selects) if (list(keys) !== list(target.selects.get(name) ?? [])) mistakes.push(`{${name}} needs the forms ${list(keys)}`);
  mistakes.push(...pluralMistakes(source, target, forms));
  for (const name of NAMES) {
    const wanted = count(source.words, name), found = count(target.words, name);
    if (wanted !== found) (wanted && found ? notes : mistakes).push(found ? `says “${name}” ${found} times in place of ${wanted}` : `lost the name “${name}”`);
  }
  if (/^\s|\s$/.test(given)) mistakes.push('starts or ends with a space');
  const room = Math.max(width(source.words) * 1.6, width(source.words) + 8);
  if (kind === 'button' && width(target.words) > room) mistakes.push(`is ${width(target.words)} letters wide, and a button has room for ${Math.floor(room)}`);
  if (given === text && /\p{L}{4}/u.test(source.words.replace(new RegExp(NAMES.join('|'), 'g'), ''))) notes.push('is still English');
  if (list(source.words.match(/\d+/g) ?? []) !== list(target.words.match(/\d+/g) ?? [])) notes.push('has other numbers than the English text');
  return {mistakes, notes};
}

export function check(language: string, words: unknown, texts: readonly Text[]): Report {
  const report: Report = {mistakes: [], notes: []};
  if (!KNOWN.some(({code}) => code === language)) report.mistakes.push('This language is not in contracts/languages/index.json');
  if (typeof words !== 'object' || words === null || Array.isArray(words)) return {...report, mistakes: [...report.mistakes, 'The file is not a list of texts']};
  const given = new Map<string, unknown>(Object.entries(words)), forms = formsOf(language);
  for (const text of texts) {
    const key = keyOf(text), value = given.get(key), short = `“${key.length > 70 ? key.slice(0, 69) + '…' : key}”`;
    given.delete(key);
    if (value === undefined) { report.mistakes.push(short + ' is missing'); continue; }
    if (typeof value !== 'string') { report.mistakes.push(short + ' is not a text'); continue; }
    const {mistakes, notes} = compare(text, value, forms);
    report.mistakes.push(...mistakes.map(mistake => `${short} ${mistake}`));
    report.notes.push(...notes.map(note => `${short} ${note}`));
  }
  for (const key of given.keys()) report.mistakes.push(`“${key}” is no longer in the app`);
  return report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {texts, problems} = collect(appFiles(openApp()));
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exitCode = 1;
  const wanted = process.argv.slice(2), codes = wanted.length ? wanted : translated();
  if (!codes.length) console.log(`No translations yet. The app has ${texts.length} texts.`);
  for (const code of codes) {
    const {mistakes, notes} = check(code, JSON.parse(readFileSync(resolve(LANGUAGES, code + '.json'), 'utf8')), texts);
    console.log(`${code}: ${texts.length} texts, ${mistakes.length} mistakes, ${notes.length} to look at`);
    for (const mistake of mistakes) console.log('  ' + mistake);
    for (const note of notes) console.log('  (look) ' + note);
    if (mistakes.length) process.exitCode = 1;
  }
}
