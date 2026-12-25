/**
 * Where the lines of the map run. The boxes come from the page, so larger text or a longer name moves
 * the lines with it. Everything here is plain arithmetic: no elements, no state.
 */
export interface Box { x: number; y: number; w: number; h: number }
export interface Point { x: number; y: number }
/** A row of boxes and the row it leads to. Two rows of several boxes meet in one line in between. */
export interface Link { id: string; stage: number; from: readonly string[]; to: readonly string[] }
export interface Wire { id: string; stage: number; index: number; d: string }
export interface Stub { id: string; box: string; side: 'left' | 'right'; from: string }

const TURN = 7;
const half = (value: number) => Math.round(value * 2) / 2;
export const top = (box: Box): Point => ({x: half(box.x + box.w / 2), y: half(box.y)});
export const bottom = (box: Box): Point => ({x: half(box.x + box.w / 2), y: half(box.y + box.h)});

/** Down, across and down again, with a rounded right angle at both turns. */
export function elbow(from: Point, to: Point, bus: number): string {
  const across = to.x - from.x;
  if (Math.abs(across) < 1) return `M${from.x} ${from.y}V${to.y}`;
  const turn = Math.max(0, Math.min(TURN, Math.abs(across) / 2, bus - from.y, to.y - bus));
  const side = Math.sign(across);
  return `M${from.x} ${from.y}V${bus - turn}Q${from.x} ${bus} ${from.x + side * turn} ${bus}`
    + `H${to.x - side * turn}Q${to.x} ${bus} ${to.x} ${bus + turn}V${to.y}`;
}

/** From a plus beside a row, along the row's line and down into its first or last box. */
export function shoulder(from: Point, to: Point): string {
  const turn = Math.max(0, Math.min(TURN, Math.abs(to.x - from.x), to.y - from.y));
  return `M${from.x} ${from.y}H${to.x - Math.sign(to.x - from.x) * turn}Q${to.x} ${from.y} ${to.x} ${from.y + turn}V${to.y}`;
}

/** The page rounds the place of every box. One that stands a pixel beside its line keeps the line straight. */
const near = (point: Point, line: Point): Point => Math.abs(point.x - line.x) < 2 ? {x: line.x, y: point.y} : point;

function linkWires({id, stage, from, to}: Link, boxes: ReadonlyMap<string, Box>): Wire[] {
  const above = from.flatMap(name => boxes.get(name) ?? []), below = to.flatMap(name => boxes.get(name) ?? []);
  if (!above.length || !below.length) return [];
  const start = Math.max(...above.map(box => bottom(box).y)), end = Math.min(...below.map(box => top(box).y));
  const wire = (index: number, d: string, part = ''): Wire => ({id: `${id}${part}-${index}`, stage, index, d});
  const middle = half((start + end) / 2);
  const [first] = above.map(bottom), [last] = below.map(top);
  if (above.length === 1) return below.map((box, i) => wire(i, elbow(first!, near(top(box), first!), middle)));
  if (below.length === 1) return above.map((box, i) => wire(i, elbow(near(bottom(box), last!), last!, middle)));
  const spread = [...above, ...below].map(box => box.x + box.w / 2);
  const trunk = {x: half((Math.min(...spread) + Math.max(...spread)) / 2), y: middle};
  return [...above.map((box, i) => wire(i, elbow(near(bottom(box), trunk), trunk, half((start + middle) / 2)), '-in')),
    ...below.map((box, i) => ({...wire(i, elbow(trunk, near(top(box), trunk), half((middle + end) / 2)), '-out'), stage: stage + 1}))];
}

export function layoutWires(links: readonly Link[], stubs: readonly Stub[], boxes: ReadonlyMap<string, Box>): Wire[] {
  return [...links.flatMap(link => linkWires(link, boxes)), ...stubs.flatMap(({id, box, side, from}) => {
    const card = boxes.get(box), source = boxes.get(from);
    if (!card || !source) return [];
    const plus = {x: half(source.x + source.w / 2), y: half(source.y + source.h / 2)};
    return [{id, stage: 0, index: side === 'left' ? 0 : 1, d: shoulder(plus, top(card))}];
  })];
}

/** How many equal columns the widest row of the map needs. A step with branches takes one for each. */
export function mapColumns(rows: {dates: readonly number[]; people: number; after: readonly number[]}): number {
  const dates = rows.dates.reduce((total, branches) => total + Math.max(1, branches), 0);
  // "Paid in full" and "Needs review" stand beside everything that follows "Still due".
  return Math.max(3, dates, rows.people, 2 + Math.max(1, ...rows.after));
}

/** The zoom that shows the whole map, never larger than life. */
export const fitZoom = (map: number, view: number) => map <= view ? 1 : Math.max(MIN_ZOOM, Math.floor(view / map * 100) / 100);
export const MIN_ZOOM = .4;
export const MAX_ZOOM = 1.6;
export const clampZoom = (value: number) => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.round(value * 100) / 100));
