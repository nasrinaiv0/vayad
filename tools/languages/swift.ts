/** The texts between quotes in a Swift file, with \0 where a value stands. A value can have quotes and brackets of its own. */
export function swiftTexts(code: string): ReadonlySet<string> {
  const found = new Set<string>();

  /** From after an opening bracket to the one that closes it. */
  function value(from: number): number {
    let open = 1, at = from;
    for (; at < code.length; at++) {
      if (code[at] === '"') at = text(at + 1);
      else if (code[at] === '(') open++;
      else if (code[at] === ')' && --open === 0) break;
    }
    return at;
  }
  /** From after an opening quote to the one that closes it. */
  function text(from: number): number {
    let said = '', at = from;
    for (; at < code.length && code[at] !== '"' && code[at] !== '\n'; at++) {
      if (code[at] !== '\\') { said += code[at]; continue; }
      at++;
      if (code[at] === '(') { at = value(at + 1); said += '\0'; } else said += code[at] === 'n' ? '\n' : code[at] ?? '';
    }
    found.add(said);
    return at;
  }

  for (let at = 0; at < code.length; at++) {
    if (code.startsWith('//', at)) { const end = code.indexOf('\n', at); at = end < 0 ? code.length : end; }
    else if (code[at] === '"') at = text(at + 1);
  }
  return found;
}
