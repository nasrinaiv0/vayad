/**
 * Reads and fills in the texts of the app. A small part of the ICU message format, enough for whole sentences:
 *   {name}                                              a value
 *   {count, plural, =0 {None} one {# draft} other {…}}  a form that follows the count, with # as the count
 *   {way, select, email {…} other {…}}                  a form that follows a word
 *   <link>words</link>                                  words that become an element
 * An apostrophe pair around a brace writes the brace itself: '{'.
 */
export type Values = Readonly<Record<string, string | number>>;
export type Part = string | {kind: 'value'; name: string} | {kind: 'count'}
  | {kind: 'choice'; by: 'plural' | 'select'; name: string; forms: ReadonlyMap<string, readonly Part[]>}
  | {kind: 'tag'; name: string; inner: readonly Part[]};

const NAME = /[A-Za-z][A-Za-z0-9]*/y;
const FORM = /=\d+|[A-Za-z][A-Za-z0-9-]*/y;

export function parse(text: string): readonly Part[] {
  let at = 0;
  const fail = (why: string): never => { throw new Error(`${why} at ${at} in “${text}”`); };
  const read = (pattern: RegExp): string => {
    pattern.lastIndex = at;
    const found = pattern.exec(text)?.[0] ?? fail('Name expected');
    at += found.length;
    return found;
  };
  const space = () => { while (/\s/.test(text[at] ?? '')) at++; };
  const take = (sign: string) => { space(); if (text[at] !== sign) fail(`“${sign}” expected`); at++; };

  function forms(): ReadonlyMap<string, readonly Part[]> {
    const found = new Map<string, readonly Part[]>();
    for (space(); text[at] !== '}'; space()) {
      const form = read(FORM);
      if (found.has(form)) fail(`Second form “${form}”`);
      take('{');
      found.set(form, parts('}'));
      take('}');
    }
    if (!found.has('other')) fail('No form “other”');
    return found;
  }

  function value(): Part {
    take('{'); space();
    const name = read(NAME);
    space();
    if (text[at] === '}') { at++; return {kind: 'value', name}; }
    take(','); space();
    const by = read(NAME);
    if (by !== 'plural' && by !== 'select') return fail(`Unknown kind “${by}”`);
    take(',');
    const part: Part = {kind: 'choice', by, name, forms: forms()};
    take('}');
    if (by === 'plural') plurals--;
    return part;
  }

  let plurals = 0;
  /** Everything up to `end`, which stays unread. No end means the whole text. */
  function parts(end: '}' | '</' | ''): readonly Part[] {
    const found: Part[] = [];
    const add = (words: string) => { const last = found.length - 1; if (typeof found[last] === 'string') found[last] += words; else found.push(words); };
    while (at < text.length) {
      const sign = text[at]!;
      if (end && text.startsWith(end, at)) return found;
      const quoted = /'([{}<>#]+[^']*)'/y;
      quoted.lastIndex = at;
      const literal = sign === "'" ? quoted.exec(text) : null;
      if (literal) { add(literal[1]!); at += literal[0].length; }
      else if (sign === '{') { if (/^\{\s*\w+\s*,\s*plural/.test(text.slice(at))) plurals++; found.push(value()); }
      else if (sign === '}') fail('“}” without “{”');
      else if (sign === '#' && plurals > 0) { found.push({kind: 'count'}); at++; }
      else if (sign === '<' && /^<[A-Za-z]/.test(text.slice(at, at + 2))) found.push(tag());
      else { add(sign); at++; }
    }
    return end ? fail(`“${end}” expected`) : found;
  }

  function tag(): Part {
    take('<');
    const name = read(NAME);
    take('>');
    const inner = parts('</');
    at += 2;
    if (read(NAME) !== name) fail(`“</${name}>” expected`);
    take('>');
    return {kind: 'tag', name, inner};
  }
  return parts('');
}

const rules = new Map<string, {number: Intl.NumberFormat; plural: Intl.PluralRules}>();
/** Making these is slow and a page asks for them often, so each language gets them once. */
function rulesFor(language: string | string[]) {
  const key = String(language), known = rules.get(key);
  if (known) return known;
  const made = {number: new Intl.NumberFormat(language), plural: new Intl.PluralRules(language)};
  rules.set(key, made);
  return made;
}

/**
 * Fills in the values. Without `tags` the result is one string, with them a list in which each tag became an element.
 * More than one language means: the first one the browser knows.
 */
export function format(parts: readonly Part[], values: Values, language: string | string[]): string;
export function format<Element>(parts: readonly Part[], values: Values, language: string | string[],
  tags: Readonly<Record<string, (inner: ReadonlyArray<string | Element>) => Element>>): ReadonlyArray<string | Element>;
export function format<Element>(parts: readonly Part[], values: Values, language: string | string[],
  tags?: Readonly<Record<string, (inner: ReadonlyArray<string | Element>) => Element>>): string | ReadonlyArray<string | Element> {
  const value = (name: string) => values[name] ?? missing(name);
  const number = (count: number) => rulesFor(language).number.format(count);

  function fill(inside: readonly Part[], count: number | null): Array<string | Element> {
    const out: Array<string | Element> = [];
    const add = (piece: string | Element) => {
      const last = out.length - 1, before = out[last];
      if (typeof piece === 'string' && typeof before === 'string') out[last] = before + piece; else out.push(piece);
    };
    for (const part of inside) {
      if (typeof part === 'string') add(part);
      else if (part.kind === 'count') add(count === null ? '#' : number(count));
      else if (part.kind === 'value') { const given = value(part.name); add(typeof given === 'number' ? number(given) : given); }
      else if (part.kind === 'tag') {
        const inner = fill(part.inner, count), make = tags?.[part.name];
        if (make) add(make(inner)); else inner.forEach(add);
      } else {
        const given = value(part.name);
        const chosen = part.by === 'select' ? part.forms.get(String(given)) : typeof given === 'number'
          ? part.forms.get('=' + given) ?? part.forms.get(rulesFor(language).plural.select(given)) : missing(part.name);
        fill(chosen ?? part.forms.get('other') ?? [], part.by === 'plural' && typeof given === 'number' ? given : count).forEach(add);
      }
    }
    return out;
  }
  const filled = fill(parts, null);
  return tags ? filled : filled.join('');
}

function missing(name: string): never {
  throw new Error(`No usable value for “${name}”`);
}
