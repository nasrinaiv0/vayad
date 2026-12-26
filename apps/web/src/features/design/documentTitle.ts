import type {SnapshotFields} from '../../lib/snapshotFields';

export const TITLE = 'Invoice';
export const TITLE_LIMIT = 40;
/** Longer titles go on two lines, where they can stay large. */
const ONE_LINE = 10;
/** Room one capital needs, in font sizes, and the first size and the room in page-width units. */
const LETTER = 0.82, SIZE = 4.2, ROOM = 28;

/** The person's own title, such as "Tax invoice", as they wrote it. */
export const documentTitle = (fields: SnapshotFields | null | undefined): string => fields?.document_title || TITLE;

export interface TitleLines {lines: readonly string[]; size: number}

/** The lines of a printed title and their size in page-width units. `title_lines` in invoice_words.py does the same for the PDF. */
export function titleLines(title: string): TitleLines {
  const words = title.trim().split(/\s+/);
  const longest = (lines: readonly string[]) => Math.max(...lines.map(line => [...line].length));
  const breaks = words.slice(1).map((_, at) => [words.slice(0, at + 1).join(' '), words.slice(at + 1).join(' ')]);
  const whole = [words.join(' ')];
  const lines = longest(whole) > ONE_LINE
    ? breaks.reduce((best, next) => best === whole || longest(next) < longest(best) ? next : best, whole) : whole;
  return {lines, size: Math.min(SIZE, ROOM / (longest(lines) * LETTER))};
}
