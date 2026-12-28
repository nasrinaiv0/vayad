import {facets, LENGTH, type Facet, type Fold, type Point, type View} from './fold.ts';

export const INK = '#0a0a0a', SUN = '#f2ea4e', SUN_SHADE = '#d9d034', SNOW = '#ffffff', MIST = '#f4f4f4';

/** The invoice printed on the sheet, 1000 wide. The lower part stays visible on the finished dart. */
export const INVOICE = `
<g font-family="Nunito" fill="${INK}">
  <circle cx="-372" cy="138" r="48"/><path d="M-390 160V120L-364 160V136" fill="none" stroke="${SUN}" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/><circle cx="-354" cy="118" r="7.5" fill="${SUN}"/>
  <text x="-300" y="139" font-size="50" font-weight="900" letter-spacing="-1">NasrinAI</text>
  <text x="-300" y="176" font-size="29" font-weight="700" fill="#4a4a4a">Software Development</text>
  <text x="424" y="139" font-size="40" font-weight="800" text-anchor="end">Invoice</text>
  <text x="424" y="176" font-size="29" font-weight="700" text-anchor="end" fill="#4a4a4a">INV-0104</text>
  <text x="-424" y="318" font-size="32" font-weight="600" fill="#6b6b6b">Bill to</text>
  <text x="-424" y="392" font-size="66" font-weight="900" letter-spacing="-2">Dirk</text>
  <path d="M-424 486H424" stroke="${INK}" stroke-width="5"/>
  <text x="-424" y="578" font-size="42" font-weight="800">Web design</text>
  <text x="-424" y="630" font-size="32" font-weight="600" fill="#6b6b6b">3 hr × ₱1,500.00</text>
  <text x="424" y="578" font-size="42" font-weight="800" text-anchor="end">₱4,500.00</text>
  <path d="M-424 700H424" stroke="#d9d9d9" stroke-width="3"/>
  <text x="-424" y="768" font-size="42" font-weight="800">Landing page</text>
  <text x="-424" y="820" font-size="32" font-weight="600" fill="#6b6b6b">1 set × ₱3,500.00</text>
  <text x="424" y="768" font-size="42" font-weight="800" text-anchor="end">₱3,500.00</text>
  <path d="M-424 890H424" stroke="#d9d9d9" stroke-width="3"/>
  <text x="-424" y="958" font-size="42" font-weight="800">Website care</text>
  <text x="-424" y="1010" font-size="32" font-weight="600" fill="#6b6b6b">2 mo × ₱1,000.00</text>
  <text x="424" y="958" font-size="42" font-weight="800" text-anchor="end">₱2,000.00</text>
  <text x="-440" y="1156" font-size="32" font-weight="600" fill="#6b6b6b">Due in 14 days</text>
  <path d="M-440 1200H440" stroke="${INK}" stroke-width="5"/>
  <text x="-440" y="1296" font-size="60" font-weight="900" letter-spacing="-1">Total due</text>
  <text x="440" y="1296" font-size="60" font-weight="900" text-anchor="end" letter-spacing="-2.4">₱10,000.00</text>
</g>`;

const FACE = [255, 255, 255], BACK = [22, 22, 22];

/** Flat tones only. White paper falls to a light grey and the dark side rises to a charcoal. */
function tone({printed, light}: Facet): string {
  const lit = Math.max(0, Math.min(1, (light + 0.15) / 1.1));
  const [r = 0, g = 0, b = 0] = printed ? FACE.map(value => value - (1 - lit) * 58) : BACK.map(value => value + lit * 34 - 12);
  return `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})`;
}

/** A hair wider than the piece, so no seam shows through the print. */
function spread(outline: readonly Point[]): Point[] {
  const middle = [0, 1].map(axis => outline.reduce((sum, point) => sum + (point[axis] ?? 0), 0) / outline.length);
  return outline.map(([x, y]) => {
    const dx = x - (middle[0] ?? 0), dy = y - (middle[1] ?? 0), length = Math.hypot(dx, dy) || 1;
    return [x + dx / length * 0.003, y + dy / length * 0.003];
  });
}

let count = 0;

/** The sheet as vector drawing, so the invoice stays sharp at every size. */
export function paper(x: number, y: number, fold: Fold, view: View, ground?: {y: number; fill: string} | 'close'): string {
  const pieces = facets(fold, view), id = `p${count += 1}`;
  const points = (outline: readonly Point[]) => outline.map(([a, b]) => `${a.toFixed(5)},${b.toFixed(5)}`).join(' ');
  const place = (piece: (typeof pieces)[number]) => `matrix(${piece.matrix.map(value => value.toFixed(4)).join(' ')})`;
  // The light is almost overhead, so the shadow is the same shape pressed flat on the ground. Up close it is the sheet's own outline.
  const shadow = !ground ? ''
    : ground === 'close' ? `<g transform="translate(${view.size * 0.03} ${view.size * 0.045})" opacity=".16">${pieces.map(piece => `<polygon transform="${place(piece)}" points="${points(piece.outline)}" stroke="#000" stroke-width="1" vector-effect="non-scaling-stroke"/>`).join('')}</g>`
      : `<g transform="translate(${view.size * 0.04} ${ground.y - y}) scale(.82 .2)" fill="${ground.fill}">${pieces.map(piece => `<polygon points="${points(piece.shadow)}" stroke="${ground.fill}" stroke-width="2"/>`).join('')}</g>`;
  const sheet = pieces.map((piece, at) => `<g transform="${place(piece)}">
    <clipPath id="${id}-${at}"><polygon points="${points(spread(piece.outline))}"/></clipPath>
    <polygon points="${points(piece.outline)}" fill="${tone(piece)}" stroke="${tone(piece)}" stroke-width="${piece.printed ? 0.8 : 1.4}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
    ${piece.printed ? `<g clip-path="url(#${id}-${at})"><g transform="scale(.001)">${INVOICE}</g></g>` : ''}</g>`).join('');
  return `<g transform="translate(${x} ${y})">${shadow}${sheet}</g>`;
}

/** The story from invoice to plane. */
export const FOLDS = {
  flat: {corners: 0, edges: 0, body: 0, wings: 0},
  lifting: {corners: 118, edges: 0, body: 0, wings: 0},
  house: {corners: 179, edges: 0, body: 0, wings: 0},
  narrowing: {corners: 180, edges: 122, body: 0, wings: 0},
  dart: {corners: 180, edges: 179, body: 0, wings: 0},
  rising: {corners: 180, edges: 180, body: 40, wings: 16},
  plane: {corners: 180, edges: 180, body: 74, wings: 66},
} as const satisfies Record<string, Fold>;
export {LENGTH};
