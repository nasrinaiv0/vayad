/**
 * Puts t() around the texts of the web app, so that they can be translated.
 *
 *   node --experimental-strip-types tools/languages/wrap.ts [--write] FILE…
 *
 * It only wraps what is certain: words between tags, words with values between them, and text given to something
 * that takes any string. What the type checker knows as a code ('auto' | 'dmy') is left alone. Sentences with
 * elements inside, and texts put together with +, are listed for a person: they need <T> or one whole sentence.
 */
import {writeFileSync} from 'node:fs';
import {dirname, relative, resolve} from 'node:path';
import ts from 'typescript';

interface Change {start: number; end: number; text: string}
interface Open {line: number; why: string; text: string}

const root = resolve(import.meta.dirname, '../..');
const [flags, names] = [process.argv.slice(2).filter(arg => arg.startsWith('--')), process.argv.slice(2).filter(arg => !arg.startsWith('--'))];
const config = ts.parseJsonConfigFileContent(ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile).config, ts.sys, root);
const program = ts.createProgram(config.fileNames, config.options);
const checker = program.getTypeChecker();

/** Attributes and properties that are never words, whatever their type says. */
const CODES = new Set(['className', 'id', 'key', 'type', 'href', 'src', 'role', 'name', 'value', 'autoComplete', 'inputMode', 'viewBox', 'd', 'fill', 'stroke',
  'transform', 'rel', 'target', 'method', 'mode', 'lang', 'dir', 'accept', 'pattern', 'form', 'htmlFor', 'path', 'code', 'color', 'colour', 'variant', 'tone', 'kind', 'status',
  'anchor', 'preserveAspectRatio', 'strokeLinecap', 'strokeLinejoin', 'points', 'part', 'url', 'operationId', 'currency', 'locale', 'format', 'testId', 'sizes', 'media']);
/** Calls whose text is for the machine. */
const MACHINE = /^(?:t|console\.\w+|(?:document|window|localStorage|sessionStorage|\w+)\.(?:querySelector(?:All)?|closest|matches|getItem|setItem|removeItem|addEventListener|removeEventListener|getElementById|createElement|setAttribute|getAttribute|removeAttribute|toggleAttribute|startsWith|endsWith|includes|split|join|replace|replaceAll|indexOf|has|get|set|delete|append|postMessage|dispatchEvent|test|match|contains|add|remove|toggle)|import|require|RegExp|URL|matchMedia|fetch|request|lazy|new \w+|useContent|navigate|encodeURIComponent)$/;

const words = (text: string) => /\p{L}{2}/u.test(text);
/** Looks like something a person reads: it starts like a sentence or a name for a button. */
const sentence = (text: string) => words(text) && /^[“"‘(]?(?:\p{Lu}|\{)/u.test(text) && !/^[A-Z0-9_]+$/.test(text) && !/^[A-Z][\w]*:\/\//.test(text);
const quote = (text: string) => "'" + text.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n') + "'";
/** Braces that a person wrote are not values. */
const escape = (text: string) => text.replace(/[{}<>]+/g, "'$&'");

for (const name of names) {
  const file = resolve(name), source = program.getSourceFile(file);
  if (!source) { console.error('Not part of the app: ' + name); process.exitCode = 1; continue; }
  const changes: Change[] = [], open: Open[] = [];
  const list = (node: ts.Node, why: string) => open.push({line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, why, text: node.getText(source).replace(/\s+/g, ' ').slice(0, 110)});
  const swap = (node: ts.Node, text: string) => changes.push({start: node.getStart(source), end: node.getEnd(), text});

  /** A short name for a value, from the last word of its code: draft.client.name is "name". */
  function valueName(node: ts.Expression, taken: Map<string, string>): string {
    const code = node.getText(source);
    const base = (/([A-Za-z]\w*)(?:\([^()]*\)|\)|\?\.|!)*$/.exec(code)?.[1] ?? 'value').replace(/^(?:format|get|use)(?=[A-Z])/, '');
    let found = base.charAt(0).toLowerCase() + base.slice(1);
    for (let n = 2; taken.has(found) && taken.get(found) !== code; n++) found = found.replace(/\d*$/, String(n));
    taken.set(found, code);
    return found;
  }
  const isText = (node: ts.Expression) => {
    const type = checker.getTypeAtLocation(node);
    return (type.isUnion() ? type.types : [type]).every(one => (one.flags & (ts.TypeFlags.StringLike | ts.TypeFlags.NumberLike)) !== 0);
  };
  const call = (text: string, values: ReadonlyMap<string, string>) =>
    `t(${quote(text)}${values.size ? `, {${[...values].map(([key, code]) => key === code ? key : `${key}: ${code}`).join(', ')}}` : ''})`;

  function children(parent: ts.JsxElement | ts.JsxFragment) {
    const inside = parent.children.filter(child => !(ts.isJsxText(child) && child.containsOnlyTriviaWhiteSpaces) && !(ts.isJsxExpression(child) && !child.expression));
    const said = inside.filter(ts.isJsxText).filter(child => words(child.text));
    if (!said.length) return;
    if (inside.some(child => !ts.isJsxText(child) && !(ts.isJsxExpression(child) && child.expression && isText(child.expression)))) {
      // One icon before or after the words is no part of the sentence.
      if (inside.length === 2 && said.length === 1 && inside.some(child => ts.isJsxSelfClosingElement(child))) wrapWords(said[0]!);
      else list(parent, 'elements inside the sentence');
      return;
    }
    const taken = new Map<string, string>();
    let text = '';
    for (const child of inside) {
      if (ts.isJsxText(child)) text += escape(decode(child.text.replace(/\s*\n\s*/g, ' ')));
      else if (ts.isJsxExpression(child) && child.expression) text += ts.isStringLiteral(child.expression) ? escape(child.expression.text) : '{' + valueName(child.expression, taken) + '}';
    }
    const first = inside[0]!, last = inside[inside.length - 1]!;
    if (/^\W*\d* ?\{\w+\} (?:\w+)$/.test(text)) list(parent, 'a count needs {n, plural, …}');
    changes.push({start: first.getFullStart(), end: last.getEnd(), text: `{${call(text.trim(), taken)}}`});
  }
  function wrapWords(node: ts.JsxText) {
    const before = /^\s*/.exec(node.text)![0], after = /\s*$/.exec(node.text)![0];
    const keep = (space: string) => space && !space.includes('\n') ? "{' '}" : space;
    changes.push({start: node.getFullStart(), end: node.getEnd(), text: keep(before) + `{${call(escape(decode(node.text.trim().replace(/\s*\n\s*/g, ' '))), new Map())}}` + keep(after)});
  }
  function machine(node: ts.Node): boolean {
    const up = node.parent;
    if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up) || ts.isLiteralTypeNode(up) || ts.isExternalModuleReference(up) || ts.isCaseClause(up) || ts.isElementAccessExpression(up)) return true;
    if (ts.isBinaryExpression(up) && /^[=!]==?$/.test(up.operatorToken.getText(source))) return true;
    if (ts.isPropertyAssignment(up)) return up.name === node || CODES.has(up.name.getText(source));
    if (ts.isJsxAttribute(up)) return CODES.has(up.name.getText(source)) || /^(?:data-|aria-(?!label$|description$|roledescription$|valuetext$))/.test(up.name.getText(source));
    if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.expression !== node) return MACHINE.test((ts.isNewExpression(up) ? 'new ' : '') + up.expression.getText(source));
    if (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up) || ts.isBinaryExpression(up)) return machine(up);
    return false;
  }
  /** The checker says what a place accepts. A list of allowed words means a code, any string means text. */
  function takesAnyString(node: ts.Expression): boolean {
    const wanted = checker.getContextualType(node);
    if (!wanted) return !(checker.getTypeAtLocation(node).flags & ts.TypeFlags.Never);
    const kinds = wanted.isUnion() ? wanted.types : [wanted];
    return kinds.some(kind => (kind.flags & ts.TypeFlags.String) !== 0) || !kinds.some(kind => kind.isStringLiteral());
  }

  function visit(node: ts.Node): void {
    if (ts.isCallExpression(node) && node.expression.getText(source) === 't') return;
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) children(node);
    if ((ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) && sentence(node.text) && !machine(node)) {
      if (ts.isBinaryExpression(node.parent) && node.parent.operatorToken.kind === ts.SyntaxKind.PlusToken) list(node.parent, 'put together with +');
      else if (takesAnyString(node)) swap(node, ts.isJsxAttribute(node.parent) ? `{${call(escape(node.text), new Map())}}` : call(escape(node.text), new Map()));
      else list(node, 'a code or a text?');
    }
    if (ts.isTemplateExpression(node) && !machine(node) && (words(node.head.text) || node.templateSpans.some(span => / /.test(span.literal.text) && words(span.literal.text)))) {
      const taken = new Map<string, string>();
      if (node.templateSpans.every(span => isText(span.expression)) && sentence(node.head.text || '{')) {
        const text = escape(node.head.text) + node.templateSpans.map(span => '{' + valueName(span.expression, taken) + '}' + escape(span.literal.text)).join('');
        swap(node, call(text, taken));
      } else list(node, 'a template with other values');
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);

  // The outermost change wins: a sentence already carries the texts inside it.
  const kept = changes.sort((a, b) => a.start - b.start || b.end - a.end).reduce<Change[]>((all, next) => next.start < (all.at(-1)?.end ?? 0) ? all : [...all, next], []);
  let out = source.text;
  for (const {start, end, text} of [...kept].reverse()) out = out.slice(0, start) + text + out.slice(end);
  if (kept.length && !/import \{[^}]*\bt\b[^}]*\} from '[^']*i18n'/.test(out)) {
    let path = relative(dirname(file), resolve(root, 'apps/web/src/lib/i18n')).replaceAll('\\', '/');
    if (!path.startsWith('.')) path = './' + path;
    const last = source.statements.filter(ts.isImportDeclaration).at(-1);
    const at = last ? last.getEnd() : 0;
    out = out.slice(0, at) + `\nimport {t} from '${path}';` + out.slice(at);
  }
  console.log(`${relative(root, file)}: ${kept.length} wrapped, ${open.length} by hand`);
  for (const {line, why, text} of open) console.log(`  ${line}: ${why}: ${text}`);
  if (flags.includes('--write') && kept.length) writeFileSync(file, out);
}

function decode(text: string): string {
  return text.replace(/&(amp|lt|gt|quot|apos|nbsp|middot|rsquo);/g, (_, name: string) => ({amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·', rsquo: '’'})[name] ?? '');
}
