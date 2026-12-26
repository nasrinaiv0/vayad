/**
 * Writes the string catalogue of the iPhone app from the same translations as the web app:
 *
 *   node tools/languages/apple.ts --out apps/apple/Vayad/Localizable.xcstrings
 *
 * Only texts that the iPhone app also says get in, compared with the texts in its Swift files. In Swift a value is %@ and
 * a count is %lld, so a number that isn't counted has to be given as text: Text("Step \(step.formatted())").
 * Apple can't follow a word ({way, select, …}) or two counts in one text. Those are listed for a person.
 */
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parse, type Part} from '../../apps/web/src/lib/i18n/message.ts';
import {collect, keyOf, type Text} from './collect.ts';
import {appFiles, LANGUAGES, openApp, root, translated} from './program.ts';
import {swiftTexts} from './swift.ts';

interface Unit {stringUnit: {state: 'translated'; value: string}}
type Localization = Unit | {variations: {plural: Record<string, Unit>}};
export interface Catalogue {sourceLanguage: 'en'; strings: Record<string, {localizations?: Record<string, Localization>}>; version: '1.0'}
export type Words = Readonly<Record<string, string>>;
type Choice = Extract<Part, {kind: 'choice'}>;

const isChoice = (part: Part): part is Choice => typeof part !== 'string' && part.kind === 'choice';
const unit = (value: string): Unit => ({stringUnit: {state: 'translated', value}});

/** The values of a text in the order Swift passes them on. */
function valuesOf(parts: readonly Part[]): readonly string[] {
  return [...new Set(parts.flatMap(part => typeof part === 'string' || part.kind === 'count' ? []
    : part.kind === 'value' ? [part.name] : part.kind === 'tag' ? valuesOf(part.inner) : [part.name, ...valuesOf(part.forms.get('other') ?? [])]))];
}

/** Every form of a text written out, with its values the way Swift names them. A text without a count only has "other". */
function formsOf(parts: readonly Part[], order: readonly string[], numbered: boolean): ReadonlyMap<string, string> {
  const choices = parts.filter(isChoice), [choice] = choices, forms = choice ? [...choice.forms.keys()] : ['other'];
  if (choices.length > 1) throw new Error('two counts in one text');
  if (choice?.by === 'select') throw new Error('a form that follows a word');
  if (forms.some(form => form.startsWith('='))) throw new Error('a form for one exact number');
  // Another language may turn the values around, so each says which one it is.
  const place = (name: string, sign: string) => numbered && order.length > 1 ? `%${order.indexOf(name) + 1}$${sign}` : '%' + sign;
  const write = (inside: readonly Part[], form: string, counted: string): string => inside.map((part): string => {
    // Next to a value, Swift reads a % as the start of another one.
    if (typeof part === 'string') return order.length ? part.replaceAll('%', '%%') : part;
    if (part.kind === 'value') return place(part.name, '@');
    if (part.kind === 'count') return place(counted, 'lld');
    if (part.kind === 'tag') throw new Error('a link in the sentence');
    return write(part.forms.get(form) ?? [], form, part.name);
  }).join('');
  return new Map(forms.map(form => [form, write(parts, form, '')]));
}

function localized(forms: ReadonlyMap<string, string>): Localization {
  const [only] = forms.values();
  return forms.size === 1 && only !== undefined ? unit(only) : {variations: {plural: Object.fromEntries([...forms].map(([form, value]) => [form, unit(value)]))}};
}

/** `says` tells whether the iPhone app has this text. The key is the English text with its values, as Swift writes it. */
export function catalogue(texts: readonly Text[], languages: ReadonlyMap<string, Words>, says: (key: string) => boolean = () => true): {catalogue: Catalogue; byHand: string[]} {
  const strings: Catalogue['strings'] = {}, byHand: string[] = [];
  for (const text of texts) {
    const source = parse(text.text), order = valuesOf(source);
    try {
      const english = formsOf(source, order, false), key = english.get('other') ?? '';
      if (!says(key)) continue;
      if (text.context) throw new Error('two meanings of one English text');
      const localizations: Record<string, Localization> = english.size > 1 ? {en: localized(formsOf(source, order, true))} : {};
      for (const [code, words] of languages) {
        const given = words[keyOf(text)];
        if (given) localizations[code] = localized(formsOf(parse(given), order, true));
      }
      strings[key] = Object.keys(localizations).length ? {localizations} : {};
    } catch (error) { byHand.push(`“${text.text}”: ${error instanceof Error ? error.message : String(error)}`); }
  }
  return {catalogue: {sourceLanguage: 'en', strings, version: '1.0'}, byHand};
}

function textsOfApp(): ReadonlySet<string> {
  const apple = resolve(root, 'apps/apple'), files = readdirSync(apple, {recursive: true, encoding: 'utf8'}).filter(name => name.endsWith('.swift'));
  return new Set(files.flatMap(name => [...swiftTexts(readFileSync(resolve(apple, name), 'utf8'))]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {texts} = collect(appFiles(openApp())), swift = textsOfApp();
  const languages = new Map(translated().map((code): [string, Words] => [code, JSON.parse(readFileSync(resolve(LANGUAGES, code + '.json'), 'utf8'))]));
  const {catalogue: made, byHand} = catalogue(texts, languages, key => swift.has(key.replaceAll('%%', '%').replace(/%(?:@|lld)/g, '\0')));
  console.log(`${Object.keys(made.strings).length} of ${texts.length} texts are also in the iPhone app, in ${languages.size} languages`);
  for (const line of byHand) console.log('  by hand: ' + line);
  const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : undefined;
  if (out) writeFileSync(out, JSON.stringify(made, null, 2) + '\n');
}
