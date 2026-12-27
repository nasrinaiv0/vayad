/**
 * Lists every text of the app that goes through t() or <T>, with the places where it is used and what it is there: a
 * button has less room than a sentence. This is the list a translator works from, and what check.ts compares with.
 *
 *   node tools/languages/collect.ts [--out FILE]
 *
 * It stops at a text that isn't written out in place, and at one that can't be read, because nobody could translate it.
 */
import {writeFileSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {parse} from '../../apps/web/src/lib/i18n/message.ts';
import {appFiles, openApp, place} from './program.ts';

export type Kind = 'button' | 'title' | 'label' | 'placeholder' | 'sentence';
export interface Text {
  text: string;
  /** Tells two meanings of the same English word apart. */
  context?: string;
  /** What it is where it has the least room. */
  kind: Kind;
  places: string[];
}
/** The key in a language file. */
export const keyOf = ({text, context}: Pick<Text, 'text' | 'context'>): string => context ? context + '|' + text : text;

const ROOM: readonly Kind[] = ['button', 'label', 'placeholder', 'title', 'sentence'];
const NAMED: Readonly<Record<string, Kind>> = {placeholder: 'placeholder', title: 'title', heading: 'title', label: 'label', 'aria-label': 'label', alt: 'label',
  name: 'label', sub: 'sentence', note: 'sentence', hint: 'sentence', description: 'sentence', message: 'sentence'};
const isSentence = (text: string) => /[.?!…]$/.test(text) || text.split(' ').length > 6;

function kindOf(node: ts.Node, text: string, source: ts.SourceFile): Kind {
  for (let up = node.parent; up; up = up.parent) {
    if (ts.isJsxAttribute(up) || ts.isPropertyAssignment(up)) return NAMED[up.name.getText(source)] ?? (isSentence(text) ? 'sentence' : 'label');
    if (ts.isJsxElement(up)) {
      const {tagName, attributes} = up.openingElement, tag = tagName.getText(source);
      const look = attributes.properties.find(one => ts.isJsxAttribute(one) && one.name.getText(source) === 'className')?.getText(source) ?? '';
      if (tag === 'button' || /\bbutton\b/.test(look)) return 'button';
      if (/^h[1-6]$/.test(tag)) return 'title';
      break;
    }
    if (ts.isBlock(up) || ts.isSourceFile(up)) break;
  }
  return isSentence(text) ? 'sentence' : 'label';
}

export function collect(sources: readonly ts.SourceFile[]): {texts: Text[]; problems: string[]} {
  const found = new Map<string, Text>(), problems: string[] = [];
  function add(node: ts.Node, given: ts.Node | undefined, context: string | undefined, source: ts.SourceFile) {
    if (!given || !ts.isStringLiteralLike(given)) { problems.push(place(source, node) + ': the text is not written out here'); return; }
    const {text} = given;
    try { parse(text); } catch (error) { problems.push(`${place(source, node)}: ${error instanceof Error ? error.message : String(error)}`); return; }
    const kind = kindOf(node, text, source), key = keyOf({text, ...(context ? {context} : {})}), known = found.get(key);
    if (!known) { found.set(key, {text, ...(context ? {context} : {}), kind, places: [place(source, node)]}); return; }
    known.places.push(place(source, node));
    if (ROOM.indexOf(kind) < ROOM.indexOf(known.kind)) known.kind = kind;
  }
  for (const source of sources) {
    // A file that uses another t() has nothing to do with this one.
    const uses = source.statements.some(line => ts.isImportDeclaration(line) && /\/i18n(?:\/T)?'$/.test(line.moduleSpecifier.getText(source)));
    if (!uses) continue;
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't') {
        const context = node.arguments[2];
        if (context && !ts.isStringLiteralLike(context)) problems.push(place(source, node) + ': the context is not written out here');
        else add(node, node.arguments[0], context?.text, source);
      }
      if (ts.isJsxSelfClosingElement(node) && node.tagName.getText(source) === 'T') {
        const text = node.attributes.properties.find(one => ts.isJsxAttribute(one) && one.name.getText(source) === 'text');
        const given = text && ts.isJsxAttribute(text) ? text.initializer : undefined;
        add(node, given && ts.isJsxExpression(given) ? given.expression : given, undefined, source);
      }
      ts.forEachChild(node, visit);
    };
    visit(source);
  }
  return {texts: [...found.values()].sort((a, b) => keyOf(a) < keyOf(b) ? -1 : 1), problems};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {texts, problems} = collect(appFiles(openApp()));
  const at = process.argv.indexOf('--out'), out = at > 0 ? process.argv[at + 1] : undefined, list = JSON.stringify(texts, null, 1) + '\n';
  if (out) { writeFileSync(out, list); console.log(`${texts.length} texts in ${out}`); } else process.stdout.write(list);
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exitCode = 1;
}
