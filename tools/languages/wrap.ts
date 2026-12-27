/**
 * Puts t() around the texts of the web app, so that they can be translated:
 *
 *   node tools/languages/wrap.ts [--write] FILE…        without --write it only tells what it would do
 *
 * It wraps what is certain: words between tags, whole sentences with values in them, and text given to something that takes
 * any text. Everything else is left as it is and listed for a person: words put together from parts or chosen in the code,
 * a number that changes the word after it, links inside a sentence (they need <T>), and a text that may be a code.
 * It can run again on a file that is partly done.
 */
import {writeFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';
import {openApp, root} from './program.ts';
import {choosesWords, decoded, hasWords, isCode, isPhrase, isSentence, literal, quoted, shownText} from './words.ts';

export interface ByHand {line: number; why: string; code: string}
export interface Wrapped {text: string; count: number; byHand: readonly ByHand[]}
interface Change {start: number; end: number; text: string}
/** One part of a sentence: words as they are shown, or a value. */
type Piece = string | ts.Expression;

/** Things that stand next to words without being part of the sentence: icons, and the field that a label belongs to. */
const BESIDE = /^(?:svg|img|input|select|textarea|Icon|Loader|Glide|\w*(?:Icon|Mark|Spinner|Dots|Logo))$/;

export function wrap(program: ts.Program, source: ts.SourceFile): Wrapped {
  const checker = program.getTypeChecker(), changes: Change[] = [], byHand: ByHand[] = [];
  const list = (node: ts.Node, why: string) => {
    const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, code = node.getText(source).replace(/\s+/g, ' ').slice(0, 110);
    if (!byHand.some(known => known.line === line && known.code === code)) byHand.push({line, why, code});
  };
  const every = (type: ts.Type, flags: ts.TypeFlags) => (type.isUnion() ? type.types : [type]).every(one => (one.flags & flags) !== 0);
  const isValue = (node: ts.Expression) => every(checker.getTypeAtLocation(node), ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike);
  const isNumber = (node: ts.Expression) => every(checker.getTypeAtLocation(node), ts.TypeFlags.NumberLike);

  /** A short name for a value: draft.client.name is "name", formatMoney(total) is "money", items.length is "count". */
  function valueName(code: string, taken: ReadonlyMap<string, string>): string {
    const last = (/([A-Za-z]\w*)(?:\([^()]*\)|\[[^[\]]*\]|\)|\?\.|!)*$/.exec(code.replace(/\.(?:trim|toString)\(\)$/, ''))?.[1] ?? 'value').replace(/^(?:format|get|use)(?=[A-Z])/, '');
    const words = (/[a-z]/.test(last) ? last : last.toLowerCase()).replace(/_+(\w?)/g, (_, next: string) => next.toUpperCase());
    const base = words === 'length' ? 'count' : words.charAt(0).toLowerCase() + words.slice(1);
    let name = base;
    for (let n = 2; taken.has(name) && taken.get(name) !== code; n++) name = base + n;
    return name;
  }
  /** The call for a sentence, or why a person has to write it. */
  function call(pieces: readonly Piece[]): {text: string} | {why: string} {
    const values = new Map<string, string>();
    let text = '';
    for (const [at, piece] of pieces.entries()) {
      if (typeof piece === 'string') { text += literal(piece); continue; }
      const next = pieces[at + 1], code = piece.getText(source);
      // 'before' | 'after' is a code, even though it reads like a word. And only English makes a name fit by making it small.
      if (choosesWords(piece) || /\.to(?:Locale)?LowerCase\(\)$/.test(code) || every(checker.getTypeAtLocation(piece), ts.TypeFlags.StringLiteral)) return {why: 'words are chosen in the code'};
      if (!isValue(piece)) return {why: 'a value that is no text or number'};
      if (isNumber(piece) && typeof next === 'string' && /^\s+\p{Ll}/u.test(next)) return {why: 'a number before a word needs {count, plural, …}'};
      const name = valueName(code, values);
      values.set(name, code);
      text += `{${name}}`;
    }
    const given = [...values].map(([name, code]) => name === code ? name : `${name}: ${code}`).join(', ');
    return {text: `t(${quoted(text)}${given ? `, {${given}}` : ''})`};
  }

  /** Words between tags. True when they are done or listed, so that nothing inside is looked at on its own. */
  function between(parent: ts.JsxElement | ts.JsxFragment): boolean {
    const inside = parent.children.filter(child => !(ts.isJsxText(child) && !shownText(child.text)) && !(ts.isJsxExpression(child) && !child.expression));
    const said = inside.filter(ts.isJsxText).filter(child => hasWords(child.text)), first = said[0];
    if (!first) return false;
    const beside = inside.filter(child => (ts.isJsxSelfClosingElement(child) && BESIDE.test(child.tagName.getText(source))) || (ts.isJsxElement(child) && BESIDE.test(child.openingElement.tagName.getText(source))));
    const run = inside.filter(child => !beside.includes(child));
    // Before and after the words is fine. In the middle of them it is part of what is said.
    if (inside[inside.indexOf(run[0]!) + run.length - 1] !== run.at(-1)) { list(parent, 'elements inside the sentence need <T>'); return true; }
    const pieces: Piece[] = [];
    for (const child of run) {
      if (ts.isJsxText(child)) pieces.push(decoded(shownText(child.text)));
      else if (ts.isJsxExpression(child) && child.expression && !child.dotDotDotToken) pieces.push(ts.isStringLiteral(child.expression) ? child.expression.text : child.expression);
      else { list(parent, 'elements inside the sentence need <T>'); return true; }
    }
    const outer = (piece: Piece | undefined, space: RegExp) => typeof piece === 'string' ? space.exec(piece)?.[0] ?? '' : '';
    const before = outer(pieces[0], /^ +/), after = outer(pieces.at(-1), / +$/);
    if (typeof pieces[0] === 'string') pieces[0] = pieces[0].trimStart();
    const end = pieces.length - 1, last = pieces[end];
    if (typeof last === 'string') pieces[end] = last.trimEnd();
    const made = call(pieces.filter(piece => piece !== ''));
    if ('why' in made) { list(parent, made.why); return true; }
    const space = (found: string) => found && "{' '}";
    changes.push({start: run[0]!.getFullStart(), end: run.at(-1)!.getEnd(), text: `${space(before)}{${made.text}}${space(after)}`});
    beside.forEach(visit);
    return true;
  }

  /** The type checker says what a place takes. A list of allowed words means a code, any text means a text. */
  function takesAnyText(node: ts.Expression): boolean {
    const wanted = checker.getContextualType(node);
    // A constant without a type says it itself: "Save invoice" is no code, "Overview" may be one.
    if (!wanted) return isPhrase(ts.isStringLiteralLike(node) ? node.text : node.getText(source));
    return (wanted.isUnion() ? wanted.types : [wanted]).some(kind => (kind.flags & ts.TypeFlags.String) !== 0);
  }
  /** "a" + b + "c" is one text, also when a part of it is chosen by a condition. */
  function chain(node: ts.Expression): ts.Expression | null {
    const up = node.parent;
    if (ts.isBinaryExpression(up) && up.operatorToken.kind === ts.SyntaxKind.PlusToken) return chain(up) ?? up;
    return ts.isParenthesizedExpression(up) || ts.isConditionalExpression(up) ? chain(up) : null;
  }
  /** What stands in a list "as const" is a type as well, and other code compares with it. */
  function isFixed(node: ts.Node): boolean {
    const up = node.parent;
    return ts.isAsExpression(up) ? up.type.getText(source) === 'const' : (ts.isObjectLiteralExpression(up) || ts.isArrayLiteralExpression(up) || ts.isPropertyAssignment(up)) && isFixed(up);
  }
  function written(node: ts.StringLiteralLike | ts.TemplateExpression) {
    const pieces: Piece[] = ts.isTemplateExpression(node) ? [node.head.text, ...node.templateSpans.flatMap(({expression, literal: {text}}) => [expression, text])].filter(piece => piece !== '')
      : [ts.isJsxAttribute(node.parent) ? decoded(node.text) : node.text];
    const said = pieces.map(piece => typeof piece === 'string' ? piece : '{}').join('');
    if (!(isSentence(said) || isPhrase(said)) || isCode(node, source)) return;
    const sum = chain(node);
    if (sum) list(sum, 'put together with +');
    else if (ts.isNewExpression(node.parent)) list(node.parent, 'an error: does a person read it?');
    else if (!isSentence(said) || isFixed(node) || !takesAnyText(node)) list(node, 'a text or a code?');
    else {
      const made = call(pieces);
      if ('why' in made) list(node, made.why);
      else changes.push({start: node.getStart(source), end: node.getEnd(), text: ts.isJsxAttribute(node.parent) ? `{${made.text}}` : made.text});
    }
  }

  let own: ts.Node | undefined;
  function visit(node: ts.Node): void {
    if (ts.isIdentifier(node) && node.text === 't' && (ts.isParameter(node.parent) || ts.isVariableDeclaration(node.parent) || ts.isBindingElement(node.parent)) && node.parent.name === node) own ??= node;
    if (ts.isCallExpression(node) && node.expression.getText(source) === 't') return;
    if ((ts.isJsxElement(node) || ts.isJsxFragment(node)) && between(node)) { if (ts.isJsxElement(node)) visit(node.openingElement); return; }
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) written(node);
    ts.forEachChild(node, visit);
  }
  visit(source);
  if (own) return {text: source.text, count: 0, byHand: [{line: source.getLineAndCharacterOfPosition(own.getStart(source)).line + 1, why: 'something else is called t in this file', code: own.parent.getText(source).slice(0, 110)}]};

  // A template inside a sentence is already part of it.
  const kept = changes.sort((a, b) => a.start - b.start || b.end - a.end).filter((change, at, all) => !all.slice(0, at).some(({end}) => change.start < end));
  const text = kept.reduceRight((all, {start, end, text: next}) => all.slice(0, start) + next + all.slice(end), source.text);
  return {text: kept.length ? withImport(text, source) : text, count: kept.length, byHand: byHand.sort((a, b) => a.line - b.line)};
}

function withImport(text: string, source: ts.SourceFile): string {
  const known = /import \{([^}]*)\} from '[^']*\/i18n';/.exec(text);
  if (known) return /\bt\b/.test(known[1] ?? '') ? text : text.replace(known[0], known[0].replace('{', '{t, '));
  const path = relative(dirname(source.fileName), resolve(root, 'apps/web/src/lib/i18n')).replaceAll('\\', '/');
  const line = `import {t} from '${path.startsWith('.') ? path : './' + path}';`, last = source.statements.filter(ts.isImportDeclaration).at(-1);
  // Imports come before every change, so their place is the same in both.
  return last ? `${text.slice(0, last.getEnd())}\n${line}${text.slice(last.getEnd())}` : `${line}\n${text}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const given = process.argv.slice(2), files = given.filter(name => !name.startsWith('--')).map(name => resolve(name)), program = openApp();
  if (!files.length) { console.error('Name the files to wrap'); process.exitCode = 1; }
  for (const file of files) {
    const source = program.getSourceFile(file);
    if (!source) { console.error('Not part of the app: ' + file); process.exitCode = 1; continue; }
    const {text, count, byHand} = wrap(program, source);
    console.log(`${relative(root, file)}: ${count} wrapped, ${byHand.length} by hand`);
    for (const {line, why, code} of byHand) console.log(`  ${line}: ${why}: ${code}`);
    if (given.includes('--write') && count) writeFileSync(file, text);
  }
}
