export interface PickerOption {
  code: string;
  name: string;
  note?: string;
  disabled?: boolean;
  /** Other words people look for: the English name, or an old one. */
  also?: readonly string[];
  /** The language the name is written in, so that a screen reader says it right. */
  lang?: string;
}
export interface PickerGroup {title: string; options: readonly PickerOption[]}

/** Capitals, accents and the Turkish i make no difference when someone looks for a word. */
export const fold = (text: string): string => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replaceAll('ı', 'i');

/** How well an option answers what was typed: 0 is best, null means not at all. */
function rank({code, name, also = []}: PickerOption, term: string): number | null {
  const own = fold(code), names = [name, ...also].map(fold);
  if (own === term || names.includes(term)) return 0;
  const starts = names.findIndex(text => text.startsWith(term));
  if (starts >= 0) return starts ? 2 : 1;
  if (own.startsWith(term)) return 3;
  if (names.some(text => text.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(term)))) return 4;
  return names.some(text => text.includes(term)) ? 5 : null;
}

/** The options that match, the best first, and otherwise in the order they were given. */
export function matching(options: readonly PickerOption[], typed: string): readonly PickerOption[] {
  const term = fold(typed.trim());
  if (!term) return options;
  return options.flatMap(option => {
    const at = rank(option, term);
    return at === null ? [] : [{option, at}];
  }).sort((a, b) => a.at - b.at).map(({option}) => option);
}

const JAMO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
/**
 * The letter a name is filed under, without the marks that make no difference in that alphabet. Korean files by the first
 * sound, and Thai and Lao by the first consonant, also when a vowel is written before it.
 */
function letterOf(name: string, same: Intl.Collator): string {
  const whole = Array.from(name.normalize('NFC').replace(/^[\u0e40-\u0e44\u0ec0-\u0ec4]/, ''))[0]?.toLocaleUpperCase() ?? '', parts = Array.from(whole.normalize('NFD'));
  const sound = JAMO[(parts[0]?.codePointAt(0) ?? 0) - 0x1100];
  if (sound) return sound;
  for (let marks = 1; marks < parts.length; marks++) {
    const plain = parts.slice(0, marks).join('').normalize('NFC');
    if (same.compare(plain, whole) === 0) return plain;
  }
  return whole;
}

/**
 * The options under the letters they start with, in the alphabet of `locale`: Å is an A in English and a letter of its own
 * in Swedish. Where first letters don't put a list in order, as in Chinese, it stays one group without a title.
 */
export function byLetter(options: readonly PickerOption[], locale: string): readonly PickerGroup[] {
  const alphabet = new Intl.Collator(locale), same = new Intl.Collator(locale, {sensitivity: 'base'});
  const sorted = [...options].sort((a, b) => alphabet.compare(a.name, b.name));
  const groups = new Map<string, PickerOption[]>();
  let last = '';
  for (const option of sorted) {
    let letter = letterOf(option.name, same);
    // Czech and Slovak file "Ch" after H, as a letter of its own.
    if (letter !== last && groups.has(letter)) letter = Array.from(option.name).slice(0, 2).join('');
    const group = groups.get(letter);
    if (!group) groups.set(letter, [option]);
    else if (letter === last) group.push(option);
    else return [{title: '', options: sorted}];
    last = letter;
  }
  return groups.size * 3 > sorted.length ? [{title: '', options: sorted}] : [...groups].map(([title, inside]) => ({title, options: inside}));
}
