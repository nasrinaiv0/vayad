import ts from 'typescript';

/* What the language tools know about words in code: which text is read by a person and which only by the machine. */

/** Names stay as they are, also in another script: people look for them on their phone. */
export const NAMES = ['Vayad', 'Aries', 'NasrinAI', 'Gmail', 'Outlook', 'Google', 'Apple', 'Android', 'iPhone', 'iPad', 'WhatsApp', 'Messenger', 'Instagram', 'Viber', 'Telegram',
  'LINE', 'GCash', 'Maya', 'PayPal', 'Face ID', 'QR', 'PDF', 'PNG', 'OpenRouter'] as const;

const letters = (text: string) => /\p{L}{2}/u.test(text);
export const hasWords = (text: string): boolean => letters(NAMES.reduce((rest, name) => rest.replaceAll(name, ''), text));
/** Starts the way a sentence or the name of a button does. Text of several lines is mostly written for a machine, like a question to Aries. */
export const isSentence = (text: string): boolean => hasWords(text) && !text.includes('\n') && /^[“"‘(]?(?:\p{Lu}|\{)/u.test(text) && !/^[A-Z0-9_]+$/.test(text);
/** Several words that don't start like a sentence, such as "per hour". */
export const isPhrase = (text: string): boolean => hasWords(text) && /\p{L} \p{L}/u.test(text);

/** The words between tags the way React shows them: line breaks and the spaces around them are gone. */
export function shownText(text: string): string {
  const lines = text.split(/\r?\n/);
  return lines.map((line, at) => (at === 0 ? line : line.trimStart())).map((line, at) => (at === lines.length - 1 ? line : line.trimEnd())).filter(Boolean).join(' ');
}
const SIGNS: Readonly<Record<string, string>> = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', middot: '·', rsquo: '’'};
export const decoded = (text: string): string => text.replace(/&(\w+);/g, (whole, name: string) => SIGNS[name] ?? whole);
/** Braces that a person reads are not values. */
export const literal = (text: string): string => text.replace(/[{}<>]+/g, "'$&'");
export const quoted = (text: string): string => "'" + text.replaceAll('\\', '\\\\').replaceAll("'", "\\'").replaceAll('\n', '\\n') + "'";

/** Attributes and properties that are never words, whatever their type says. */
const CODES = new Set(['className', 'id', 'key', 'type', 'href', 'src', 'role', 'name', 'value', 'autoComplete', 'inputMode', 'viewBox', 'd', 'fill', 'stroke', 'transform', 'rel',
  'target', 'method', 'mode', 'lang', 'dir', 'accept', 'pattern', 'form', 'htmlFor', 'path', 'code', 'color', 'colour', 'variant', 'tone', 'kind', 'status', 'anchor', 'part', 'url',
  'preserveAspectRatio', 'strokeLinecap', 'strokeLinejoin', 'points', 'operationId', 'currency', 'locale', 'format', 'testId', 'sizes', 'media', 'area', 'style']);
/** Calls whose text is for the machine. */
const MACHINE = /^(?:t|console\.\w+|.*\.(?:querySelector(?:All)?|closest|matches|getItem|setItem|removeItem|addEventListener|removeEventListener|getElementById|createElement|setAttribute|getAttribute|removeAttribute|toggleAttribute|startsWith|endsWith|includes|split|join|replace|replaceAll|indexOf|has|get|set|delete|append|postMessage|dispatchEvent|test|match|contains|add|remove|toggle|setProperty|setHeader)|import|require|matchMedia|fetch|request|lazy|new (?:RegExp|URL|Set|Map|CustomEvent|Event|Intl\.\w+)|navigate|encodeURIComponent)$/;

/** Whether this text is a name in the code, a setting or a comparison, and nothing a person reads. */
export function isCode(node: ts.Node, source: ts.SourceFile): boolean {
  const up = node.parent;
  if (ts.isImportDeclaration(up) || ts.isExportDeclaration(up) || ts.isLiteralTypeNode(up) || ts.isExternalModuleReference(up) || ts.isCaseClause(up) || ts.isElementAccessExpression(up)) return true;
  if (ts.isBinaryExpression(up) && /^[=!]==?$/.test(up.operatorToken.getText(source))) return true;
  if (ts.isPropertyAssignment(up)) return up.name === node || CODES.has(up.name.getText(source));
  if (ts.isJsxAttribute(up)) {
    const name = up.name.getText(source);
    return CODES.has(name) || /^(?:data-|aria-(?!(?:label|description|roledescription|valuetext)$))/.test(name)
      || (name === 'text' && ts.isJsxSelfClosingElement(up.parent.parent) && up.parent.parent.tagName.getText(source) === 'T');
  }
  if ((ts.isCallExpression(up) || ts.isNewExpression(up)) && up.expression !== node) return MACHINE.test((ts.isNewExpression(up) ? 'new ' : '') + up.expression.getText(source));
  // The text of a condition or a template is what the whole of it is.
  return (ts.isConditionalExpression(up) || ts.isParenthesizedExpression(up) || ts.isJsxExpression(up) || ts.isBinaryExpression(up) || ts.isTemplateSpan(up) || ts.isTemplateExpression(up)
    || ts.isArrayLiteralExpression(up)) && isCode(up, source);
}

/** Whether words are chosen in the code here, like count === 1 ? '' : 's'. Such a piece can't be translated by itself. */
export function choosesWords(node: ts.Expression): boolean {
  if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node) || (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 't')) return true;
  if (ts.isParenthesizedExpression(node)) return choosesWords(node.expression);
  if (ts.isConditionalExpression(node)) return choosesWords(node.whenTrue) || choosesWords(node.whenFalse);
  return ts.isBinaryExpression(node) && (choosesWords(node.left) || choosesWords(node.right));
}
