/**
 * Lists what stays on the left or right when the page turns around for Arabic, Persian and Urdu, by file:
 *
 *   node tools/languages/directions.ts [--write] [FILE…]        without a file: every stylesheet of the app
 *
 * --write replaces what has a name for both directions (margin-left becomes margin-inline-start). A page from left to
 * right looks exactly the same after it. The rest is listed for a person: a movement needs its own rule for :dir(rtl).
 */
import {readdirSync, readFileSync, writeFileSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {root} from './program.ts';

export interface Finding {line: number; rule: string; says: string; better: string | null}

/** Drawings and films. A map or a fox keeps its sides, like a photo does. */
const DRAWINGS = /\/film\/|fox-chase\.css$|automation-flight\.css$|greeter\.css$|collectionMap\.css$/;

const CORNER: Readonly<Record<string, string>> = {'top-left': 'start-start', 'top-right': 'start-end', 'bottom-left': 'end-start', 'bottom-right': 'end-end'};
const other = (side: string) => side === 'left' ? 'start' : 'end';
/** The edge of a phone with a notch really is on the left or right. */
const isEdge = (value: string) => /safe-area-inset-(?:left|right)/.test(value);

/** The name for both directions, or null when it already works. */
function betterName(property: string): string | null {
  const side = /^(margin|padding|border)-(left|right)(-\w+)?$/.exec(property);
  if (side) return `${side[1]}-inline-${other(side[2]!)}${side[3] ?? ''}`;
  if (property === 'left' || property === 'right') return 'inset-inline-' + other(property);
  const corner = /^border-((?:top|bottom)-(?:left|right))-radius$/.exec(property);
  return corner ? `border-${CORNER[corner[1]!]}-radius` : null;
}

/** "4px 8px 4px 2px" is top, right, bottom, left. A space inside calc() doesn't separate sides. */
const sidesOf = (value: string) => value.match(/(?:[^\s(]*\((?:[^()]|\([^()]*\))*\)|[^\s()])+/g) ?? [];
/** Moves something sideways, other than back to its own middle. */
const moves = (value: string) => /translate(?:X|3d)?\(\s*(?!0[,)\s]|-50%)/.test(value);

interface Line {property: string; value: string; start: number; end: number}
/** What a declaration says in words that work both ways, null for one that needs a person, undefined when nothing is wrong. */
function better({property, value}: Line, middle: boolean): string | null | undefined {
  if (isEdge(value) || (middle && /^(?:left|right)$/.test(property))) return undefined;
  const name = betterName(property);
  if (name) return `${name}: ${value}`;
  if (/^(?:text-align|float|clear)$/.test(property) && /^(?:left|right)\b/.test(value)) {
    const side = value.replace(/left|right/, other);
    return `${property}: ${property === 'text-align' ? side : 'inline-' + side}`;
  }
  const [top, right, bottom, left] = sidesOf(value);
  if (left !== undefined && left !== right && /^(?:margin|padding|inset|border-radius)$/.test(property)) {
    return property === 'border-radius' || /!important|50%/.test(value) ? null
      : `${property}-block: ${top === bottom ? top : top + ' ' + bottom}; ${property}-inline: ${left} ${right}`;
  }
  return property === 'transform' && moves(value) ? null : undefined;
}

/** Reads a stylesheet once, with an eye for comments and rules inside rules. */
export function directions(css: string): {findings: Finding[]; fixed: string} {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, comment => comment.replace(/[^\n]/g, ' ')), findings: Finding[] = [], changes: {start: number; end: number; text: string}[] = [];
  const open: {rule: string; lines: Line[]}[] = [];
  // Someone already wrote the other direction for these rules, or for the lengths they move by.
  const turned = [...text.matchAll(/([^{};]*:dir\(rtl\)[^{}]*)\{([^}]*)\}/g)];
  const answered = new Set(turned.map(([, rule]) => rule!.replaceAll(':dir(rtl)', '').trim().replace(/\s+/g, ' ')));
  const lengths = turned.flatMap(([, , said]) => said!.match(/--[\w-]+(?=\s*:)/g) ?? []);
  let from = 0, inside = 0;
  const say = (end: number) => {
    const said = text.slice(from, end), start = from + said.search(/\S|$/), colon = said.indexOf(':'), rule = open.at(-1);
    if (rule && colon > 0) rule.lines.push({property: said.slice(0, colon).trim(), value: said.slice(colon + 1).trim().replace(/\s+/g, ' '), start, end});
    from = end + 1;
  };
  for (let at = 0; at < text.length; at++) {
    const letter = text[at];
    if (letter === '(') inside++; else if (letter === ')') inside--;
    if (inside) continue;
    if (letter === ';') say(at);
    else if (letter === '{') { open.push({rule: text.slice(from, at).trim().replace(/\s+/g, ' '), lines: []}); from = at + 1; }
    else if (letter === '}') {
      say(at);
      const rule = open.pop(), outside = open.map(outer => outer.rule).join(' ');
      if (!rule || /:dir\(|\[dir=/.test(rule.rule)) continue;
      const said = (name: string) => rule.lines.filter(({property}) => property === name).at(-1)?.value;
      // Stretched from side to side, or in the middle: the same both ways.
      const middle = said('left') === said('right') || (said('left') === '50%' && rule.lines.some(({value}) => value.includes('-50%')));
      for (const line of rule.lines) {
        const next = better(line, middle), {property, value, start, end} = line;
        if (next === undefined) continue;
        // A step of an animation is mostly a shine or a small nudge. The ones that point somewhere belong to a page.
        if (next === null && (outside.includes('@keyframes') || answered.has(rule.rule) || lengths.some(name => value.includes(name)))) continue;
        findings.push({line: text.slice(0, start).split('\n').length, rule: rule.rule, says: `${property}: ${value}`, better: next});
        if (next) changes.push({start, end: start + css.slice(start, end).trimEnd().length, text: next});
      }
    }
  }
  const fixed = changes.sort((a, b) => b.start - a.start).reduce((all, {start, end, text: next}) => all.slice(0, start) + next + all.slice(end), css);
  return {findings: findings.sort((a, b) => a.line - b.line), fixed};
}

export const stylesheets = (): readonly string[] => readdirSync(resolve(root, 'apps/web/src'), {recursive: true, encoding: 'utf8'})
  .filter(name => name.endsWith('.css')).map(name => resolve(root, 'apps/web/src', name)).filter(name => !DRAWINGS.test(name.replaceAll('\\', '/'))).sort();

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const given = process.argv.slice(2), write = given.includes('--write'), names = given.filter(name => !name.startsWith('--')).map(name => resolve(name));
  let total = 0;
  for (const file of names.length ? names : stylesheets()) {
    const css = readFileSync(file, 'utf8'), {findings, fixed} = directions(css), left = write ? findings.filter(({better}) => !better) : findings;
    if (write && fixed !== css) writeFileSync(file, fixed);
    total += left.length;
    if (left.length) console.log(`${relative(root, file)}: ${left.length}`);
    for (const {line, rule, says, better} of left) console.log(`  ${line}: ${rule.slice(0, 60)} { ${says} }${better ? ' → ' + better : ' (look)'}`);
  }
  console.log(total ? `${total} places to look at` : 'Everything turns around');
}
