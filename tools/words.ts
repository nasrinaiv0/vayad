/**
 * Lists the texts of the web app that call an invoice something else: a draft, an estimate, provisional. It also lists
 * texts in British spelling. Vayad writes American English everywhere (color, customize, canceled), because every
 * other language is translated from these texts. tests/test_spelling.py does the same for the other apps.
 *
 *   node --experimental-strip-types tools/words.ts [FOLDER …]
 *
 * Vayad makes real invoices (docs/superpowers/specs/2026-12-26-real-invoices-design.md). Names in the code, such as
 * draft_id, stay as they are, so only what a person can read counts: words between tags, and strings that are not a
 * code, a path or a class name. A text that has to keep such a word stands in ALLOWED with its reason. The run fails
 * when another one appears, and when an allowed one is gone, so that the list stays short.
 * apps/web/tests/words.spec.ts runs it with the browser tests.
 */
import {readdirSync, readFileSync} from 'node:fs';
import {join, relative, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import ts from 'typescript';

export interface Found {file: string; line: number; text: string}
interface Allowed {file: string; text: RegExp; why: string}

const root = resolve(import.meta.dirname, '..');
const SOURCE = 'apps/web/src';
const WORDS = /draft|estimate|provisional|tax invoice|issuance/i;
/** The same words stand in tests/test_spelling.py. */
export const BRITISH = /(?:col|fav|behavi|neighb|hon|lab|flav|hum)our|(?:custom|organ|recogn|summar|synchron|personal|author|final|priorit|apolog)is(?:e|ing|ation)|cent(?:re|red)\b|cancell(?:ed|ing)|labell|licence|analyse|\bgrey\b|\btowards\b|catalogue|cheque|programme\b|per cent\b/i;

const ALLOWED: readonly Allowed[] = [
  {file: 'features/settings/settingsCatalog.ts', text: /brand colours colors|synchronise cloud|version licence/, why: 'Words that people type in Search. They are never shown.'},
  {file: 'features/invoices/TitleChoice.tsx', text: /^Tax invoice$/, why: 'A title that a person may choose for their own invoice.'},
  {file: 'features/search/SearchDialog.tsx', text: /^(?:create editor draft estimate|saved drafts estimates documents archive|resume editing draft estimate)$/, why: 'Words that people type in Search. They are never shown.'},
  {file: 'features/settings/settingsCatalog.ts', text: /tax invoice billing statement/, why: 'Words that people type in Search. They are never shown.'},
];

/** Folders where another change is still replacing the words. They are listed, but don't fail. Remove a line when its folder is done. */
const LATER: readonly string[] = [];

/** Attributes whose text is for the machine. */
const CODES = /^(?:className|id|key|type|href|src|role|name|value|htmlFor|data-.+|aria-(?!label$|description$|roledescription$|valuetext$).+)$/;
/** Properties that hold a code although their text looks like words. */
const CODE_KEYS = /^(?:className|id|key|kind|type|status|view|mode|url|path|select)$/;
/** One word without a capital, a path or a list of columns: nobody reads that. A file's name is read. */
const isCode = (text: string) => !/\s/.test(text.trim()) && !/^[A-Z“"‘]/.test(text.trim()) && !/\.(?:pdf|json|csv|png)$/.test(text);

/** A lone word between tags is read too, as in {count === 1 ? 'draft' : 'drafts'}. */
function isShown(node: ts.Node): boolean {
  const up = node.parent;
  if (ts.isJsxExpression(up)) return !ts.isJsxAttribute(up.parent);
  return (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isBinaryExpression(up) || ts.isTemplateSpan(up) || ts.isTemplateExpression(up)) && isShown(up);
}

function isMachine(node: ts.Node, source: ts.SourceFile): boolean {
  const up = node.parent;
  if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up) || ts.isLiteralTypeNode(up) || ts.isCaseClause(up)) return true;
  if (ts.isElementAccessExpression(up)) return up.argumentExpression === node;
  if (ts.isBinaryExpression(up) && /^(?:[=!]==?|in)$/.test(up.operatorToken.getText(source))) return true;
  if (ts.isPropertyAssignment(up)) return up.name === node || CODE_KEYS.test(up.name.getText(source));
  if (ts.isJsxAttribute(up)) return CODES.test(up.name.getText(source));
  // What an error says to a developer. The app shows its own words, except where they come from ApiError.
  if (ts.isNewExpression(up)) return up.expression.getText(source) !== 'ApiError' && up.expression.getText(source) !== 'File';
  if (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up) || ts.isBinaryExpression(up) || ts.isTemplateSpan(up) || ts.isTemplateExpression(up)) return isMachine(up, source);
  return false;
}

/** Everything in one file that a person can read and that holds one of the words. */
export function textsIn(file: string, code: string, words: RegExp = WORDS): Found[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: Found[] = [];
  const add = (node: ts.Node, text: string) => found.push({file, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, text: text.replace(/\s+/g, ' ').trim()});
  function visit(node: ts.Node): void {
    if (ts.isJsxText(node) && words.test(node.text)) add(node, node.text);
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && words.test(node.text) && (isShown(node) || !isCode(node.text)) && !isMachine(node, source)) add(node, node.text);
    if (ts.isTemplateExpression(node)) {
      const said = [node.head.text, ...node.templateSpans.map(span => span.literal.text)].join('…');
      if (words.test(said) && (isShown(node) || !isCode(said)) && !isMachine(node, source)) add(node, said);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return found;
}

function filesIn(folder: string): string[] {
  return readdirSync(folder, {recursive: true, withFileTypes: true})
    .filter(entry => entry.isFile() && /\.tsx?$/.test(entry.name) && entry.name !== 'schema.ts').map(entry => join(entry.parentPath, entry.name)).sort();
}

export interface Checked {wrong: Found[]; later: Found[]; unused: Allowed[]}
/** `wrong` are the texts to change now, `later` those of LATER. `unused` are allowed texts that no longer exist. */
export function checkWords(folders: readonly string[] = [SOURCE]): Checked {
  const texts = folders.flatMap(folder => filesIn(resolve(root, folder))).flatMap(file => {
    const code = readFileSync(file, 'utf8');
    return [...textsIn(relative(root, file), code), ...textsIn(relative(root, file), code, BRITISH)];
  });
  const allows = (rule: Allowed, {file, text}: Found) => file === `${SOURCE}/${rule.file}` && rule.text.test(text);
  const open = texts.filter(text => !ALLOWED.some(rule => allows(rule, text)));
  const isLater = ({file}: Found) => LATER.some(start => file.startsWith(`${SOURCE}/${start}`));
  return {wrong: open.filter(text => !isLater(text)), later: open.filter(isLater),
    unused: ALLOWED.filter(rule => !texts.some(text => allows(rule, text)))};
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const folders = process.argv.slice(2), {wrong, later, unused} = checkWords(folders.length ? folders : undefined);
  for (const {file, line, text} of later) console.log(`Later: ${file}:${line}: ${text}`);
  for (const {file, line, text} of wrong) console.log(`${file}:${line}: ${text}`);
  if (!folders.length) for (const {file, text, why} of unused) console.log(`No longer needed in ALLOWED: ${file} ${text} (${why})`);
  if (wrong.length || (!folders.length && unused.length)) process.exitCode = 1;
  else console.log(later.length ? `Every other text calls an invoice an invoice. ${later.length} are left for later.` : 'Every text calls an invoice an invoice, in American English.');
}
