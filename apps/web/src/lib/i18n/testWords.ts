import type {Part} from './message';

/* Made-up words for a language that has no translation yet: English with accents, 40% longer, between brackets. They show
   what a translation will do to a page before there is one. A text without brackets doesn't go through t(), a missing
   bracket was cut off, and several pairs in one sentence mean that it was put together from parts. Development only. */

const ACCENTS: Readonly<Record<string, string>> = {a: 'å', c: 'ç', e: 'é', g: 'ğ', i: 'î', l: 'ļ', n: 'ñ', o: 'ö', r: 'ŕ', s: 'š', t: 'ţ', u: 'û', y: 'ý', z: 'ž',
  A: 'Å', C: 'Ç', E: 'É', I: 'Î', N: 'Ñ', O: 'Ö', S: 'Š', U: 'Û', Y: 'Ý', Z: 'Ž'};

/** Long languages have longer words, not only more of them, so the extra letters go into the words. */
function longer(text: string): string {
  let owed = 0, out = '';
  for (const letter of text) {
    const accented = ACCENTS[letter] ?? letter;
    out += accented;
    if (/\p{L}/u.test(letter)) owed += 0.4;
    if (owed >= 1 && /[aeiou]/.test(letter)) { const more = Math.floor(owed); out += accented.repeat(more); owed -= more; }
  }
  return out;
}

const stretch = (parts: readonly Part[]): readonly Part[] => parts.map((part): Part => {
  if (typeof part === 'string') return longer(part);
  if (part.kind === 'tag') return {...part, inner: stretch(part.inner)};
  if (part.kind === 'choice') return {...part, forms: new Map([...part.forms].map(([form, inner]) => [form, stretch(inner)]))};
  return part;
});

export const testWords = (parts: readonly Part[]): readonly Part[] => ['[', ...stretch(parts), ']'];
