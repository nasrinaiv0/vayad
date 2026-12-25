/**
 * One sheet of paper folded into a dart, step by step, with the creases a real one has.
 * The sheet is 1 wide and √2 long. The nose is at the middle of its top edge.
 */
export type Point = readonly [number, number];
type Vector = readonly [number, number, number];
type Matrix = readonly [number, number, number, number, number, number];

/** How far each fold has gone, in degrees. */
export interface Fold { corners: number; edges: number; body: number; wings: number }
export interface View { turn: number; lean: number; roll: number; size: number }
export interface Facet { outline: Point[]; matrix: Matrix; printed: boolean; light: number; shadow: Point[] }

export const LENGTH = Math.SQRT2;
const radians = (degrees: number) => degrees * Math.PI / 180;
const NOSE_FOLD = radians(45), EDGE_FOLD = radians(22.5), WING_FOLD = radians(6.5);
/** Over the viewer's left shoulder. */
const LIGHT: Vector = normal([-0.45, -0.55, 0.9]);

function normal([x, y, z]: Vector): Vector {
  const length = Math.hypot(x, y, z);
  return [x / length, y / length, z / length];
}

/** Lifts a point towards the viewer about a crease that runs from the nose at this angle from the middle line. */
function crease([x, y, z]: Vector, angle: number, by: number): Vector {
  const along: Vector = [Math.sin(angle), Math.cos(angle), 0], cos = Math.cos(by), sin = -Math.sin(by);
  const dot = (x * along[0] + y * along[1]) * (1 - cos);
  return [x * cos + along[1] * z * sin + along[0] * dot, y * cos - along[0] * z * sin + along[1] * dot,
    z * cos + (along[0] * y - along[1] * x) * sin];
}

/** Keeps the part of a convex shape between two lines from the nose. */
function between(shape: readonly Point[], low: number, high: number): Point[] {
  const cut = (points: readonly Point[], side: (point: Point) => number) => points.flatMap((point, at) => {
    const next = points[(at + 1) % points.length] ?? point, a = side(point), b = side(next);
    const kept: Point[] = a >= -1e-9 ? [point] : [];
    if (a * b < -1e-12) kept.push([point[0] + (next[0] - point[0]) * a / (a - b), point[1] + (next[1] - point[1]) * a / (a - b)]);
    return kept;
  });
  return cut(cut(shape, ([x, y]) => x * Math.cos(low) - y * Math.sin(low)), ([x, y]) => y * Math.sin(high) - x * Math.cos(high));
}

interface Piece { from: number; to: number; layer: number; corner: boolean; edge: boolean; wing: boolean }
/** The right half, cut at every crease. Angles are measured on the flat sheet. */
const PIECES: Piece[] = [
  {from: 0, to: WING_FOLD, layer: 0, corner: false, edge: false, wing: false},
  {from: WING_FOLD, to: EDGE_FOLD, layer: 0, corner: false, edge: false, wing: true},
  {from: EDGE_FOLD, to: NOSE_FOLD - WING_FOLD, layer: 3, corner: false, edge: true, wing: true},
  {from: NOSE_FOLD - WING_FOLD, to: NOSE_FOLD, layer: 3, corner: false, edge: true, wing: false},
  {from: NOSE_FOLD, to: NOSE_FOLD + WING_FOLD, layer: 2, corner: true, edge: true, wing: false},
  {from: NOSE_FOLD + WING_FOLD, to: radians(67.5), layer: 2, corner: true, edge: true, wing: true},
  {from: radians(67.5), to: radians(90) - WING_FOLD, layer: 1, corner: true, edge: false, wing: true},
  {from: radians(90) - WING_FOLD, to: radians(90), layer: 1, corner: true, edge: false, wing: false},
];
const HALF: Point[] = [[0, 0], [0.5, 0], [0.5, LENGTH], [0, LENGTH]];

function place(point: Point, piece: Piece, fold: Fold, side: 1 | -1): Vector {
  let at: Vector = [point[0], point[1], 0];
  if (piece.corner) at = crease(at, NOSE_FOLD, radians(fold.corners));
  if (piece.edge) at = crease(at, EDGE_FOLD, radians(fold.edges));
  if (piece.wing) at = crease(at, WING_FOLD, -radians(fold.wings));
  at = crease(at, 0, radians(fold.body));
  return [at[0] * side, at[1] - LENGTH / 2, at[2]];
}

function look([x, y, z]: Vector, view: View): Vector {
  const turn = radians(view.turn), lean = radians(view.lean), roll = radians(view.roll);
  const spun: Vector = [x * Math.cos(turn) - y * Math.sin(turn), x * Math.sin(turn) + y * Math.cos(turn), z];
  const leant: Vector = [spun[0], spun[1] * Math.cos(lean) - spun[2] * Math.sin(lean), spun[1] * Math.sin(lean) + spun[2] * Math.cos(lean)];
  return [leant[0] * Math.cos(roll) + leant[2] * Math.sin(roll), leant[1], leant[2] * Math.cos(roll) - leant[0] * Math.sin(roll)];
}

/** `rank` orders pieces that lie flat on each other: higher is nearer the viewer. */
interface Solid { corners: Vector[]; normal: Vector; rank: number; facet: Facet }
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Whether two pieces share any area on the page. */
function overlap(a: Solid, b: Solid): boolean {
  return [a, b].every(({corners}) => corners.every((corner, at) => {
    const next = corners[(at + 1) % corners.length] ?? corner, across = [next[1] - corner[1], corner[0] - next[0]] as const;
    const span = (solid: Solid) => solid.corners.map(([x, y]) => x * across[0] + y * across[1]);
    const one = span(a), two = span(b);
    return Math.min(Math.max(...one), Math.max(...two)) - Math.max(Math.min(...one), Math.min(...two)) > 1e-6;
  }));
}

/** Whether a is in front of b: a is on the viewer's side of b, or b is behind a. */
function covers(a: Solid, b: Solid): boolean {
  if (!overlap(a, b)) return false;
  const heights = (of: Solid, over: Solid) => of.corners.map(corner => dot(over.normal, corner) - dot(over.normal, over.corners[0] ?? corner));
  const above = heights(a, b), below = heights(b, a), slack = 1e-4;
  if ([...above, ...below].every(height => Math.abs(height) < slack)) return a.rank > b.rank;
  return (Math.min(...above) > -slack && Math.max(...above) > slack) || (Math.max(...below) < slack && Math.min(...below) < -slack);
}

/** Every visible piece, farthest first, with the matrix that puts the flat drawing on it. */
export function facets(fold: Fold, view: View): Facet[] {
  const waiting = ([1, -1] as const).flatMap(side => PIECES.map((piece): Solid => {
    const seen = (point: Point) => look(place(point, piece, fold, side), view);
    const half = between(HALF, piece.from, piece.to);
    const [o, x, y] = [seen([0, 0]), seen([1, 0]), seen([0, 1])];
    const across: Vector = [(x[0] - o[0]) * side, (x[1] - o[1]) * side, (x[2] - o[2]) * side];
    const down: Vector = [y[0] - o[0], y[1] - o[1], y[2] - o[2]];
    const facing = normal([across[1] * down[2] - across[2] * down[1], across[2] * down[0] - across[0] * down[2], across[0] * down[1] - across[1] * down[0]]);
    const printed = facing[2] > 0, front: Vector = printed ? facing : [-facing[0], -facing[1], -facing[2]];
    const corners = half.map(seen);
    const flipped = (piece.corner && fold.corners > 90) !== (piece.edge && fold.edges > 90);
    return {corners, normal: front, rank: printed === flipped ? -piece.layer : piece.layer, facet: {
      outline: half.map(([a, b]): Point => [a * side, b]),
      matrix: [across[0] * view.size, across[1] * view.size, down[0] * view.size, down[1] * view.size, o[0] * view.size, o[1] * view.size],
      printed, light: dot(front, LIGHT),
      shadow: corners.map(([a, b, c]): Point => [(a - c * LIGHT[0]) * view.size, (b - c * LIGHT[1]) * view.size]),
    }};
  }));
  const drawn: Facet[] = [];
  while (waiting.length) {
    const free = waiting.filter(solid => !waiting.some(other => other !== solid && covers(solid, other)));
    // Lower layers first, so their edges never show over the paper folded on top.
    const lowest = (free.length ? free : waiting).reduce((low, solid) => solid.rank < low.rank ? solid : low);
    drawn.push(lowest.facet);
    waiting.splice(waiting.indexOf(lowest), 1);
  }
  return drawn;
}
