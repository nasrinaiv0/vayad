/** Gives the iPhone and iPad app the icons and colours of the web and Android app.
 *
 *   node tools/export-ios-icons.mjs          write them
 *   node tools/export-ios-icons.mjs --check  fail when the committed ones are out of date (tests/test_apple_base.py)
 *
 * The icons come from the components the web app draws, so the two can't drift apart. Xcode reads a small part
 * of SVG: every icon is one colour here, and its transparency carries the tint. A mask or a fill in the page's
 * colour becomes a real hole. */
import {existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync} from 'node:fs';
import {dirname, join, relative} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const apple = join(root, 'apps/apple');
const header = '// Written by tools/export-ios-icons.mjs. Change the web icon or the list there, then run it again.\n';

/* The name in Swift, then the web's own name. The bottom bar, the header and the message bar use the soft icons. */
const SOFT = {
  home: 'HomeSoft', invoices: 'CardsSoft', templates: 'StackSoft', automation: 'FlowSoft', clients: 'PeopleSoft',
  search: 'SearchSoft', notifications: 'BellSoft', settings: 'SettingsSoft',
  add: 'PlusSoft', microphone: 'MicSoft', send: 'SendSoft', play: 'PlaySoft', pause: 'PauseSoft',
};
/* `<Icon as={…}/>` on the web: Vayad's own drawing when there is one, otherwise lucide's outline. */
const LINE = {
  invoice: 'FileText', person: 'UserRound', people: 'Users', personAdd: 'UserPlus', personRemove: 'UserX', building: 'Building', office: 'Building2',
  mail: 'Mail', mailClock: 'MailClock', paperPlane: 'Send', message: 'MessageCircle', messageQuestion: 'MessageCircleQuestionMark', phone: 'Phone',
  reply: 'Reply', bell: 'Bell', bellRing: 'BellRing', calendar: 'CalendarClock', calendarCheck: 'CalendarCheck', clock: 'Clock', history: 'History', hourglass: 'Hourglass', repeating: 'Repeat',
  plus: 'Plus', minus: 'Minus', close: 'X', check: 'Check', checkAll: 'CheckCheck', checkCircle: 'CircleCheck', alertCircle: 'CircleAlert', alertTriangle: 'TriangleAlert',
  info: 'Info', help: 'CircleHelp', lifebuoy: 'LifeBuoy', dotCircle: 'CircleDot', stopCircle: 'CircleStop', pauseCircle: 'CirclePause', slashCircle: 'CircleSlash', ban: 'Ban', flag: 'Flag', square: 'Square',
  back: 'ChevronLeft', forward: 'ChevronRight', chevronDown: 'ChevronDown', chevronUp: 'ChevronUp', arrowUp: 'ArrowUp', arrowDown: 'ArrowDown', arrowsUpDown: 'ArrowDownUp',
  more: 'Ellipsis', moreVertical: 'EllipsisVertical', menu: 'Menu', sidebar: 'PanelLeft', expand: 'Maximize',
  pencil: 'Pencil', compose: 'SquarePen', fileEdit: 'FilePen', fileAdd: 'FilePlus2', spreadsheet: 'FileSpreadsheet', receipt: 'ReceiptText', terms: 'ScrollText', copy: 'Copy', paste: 'ClipboardPaste',
  trash: 'Trash', archive: 'Archive', unarchive: 'ArchiveRestore', undo: 'Undo2', redo: 'Redo2', startOver: 'RotateCcw', refresh: 'RefreshCw',
  download: 'Download', upload: 'Upload', cloud: 'Cloud', cloudUpload: 'CloudUpload', offline: 'WifiOff', share: 'Share2', print: 'Printer', link: 'Link', database: 'Database', disconnect: 'Unplug', folder: 'FolderOpen',
  image: 'Image', imageAdd: 'ImagePlus', camera: 'Camera', qrCode: 'QrCode', palette: 'Palette', type: 'Type', number: 'Hash', grid: 'LayoutGrid', layout: 'LayoutTemplate', layers: 'Layers', film: 'Clapperboard',
  wallet: 'Wallet', card: 'CreditCard', trendUp: 'TrendingUp', trendDown: 'TrendingDown', gauge: 'Gauge', branch: 'GitBranch', workflow: 'Workflow', checklist: 'ListChecks', list: 'List',
  lock: 'LockKeyhole', shield: 'Shield', shieldCheck: 'ShieldCheck', shieldQuestion: 'ShieldQuestionMark', key: 'KeyRound', eye: 'Eye', eyeOff: 'EyeOff', signOut: 'LogOut',
  gear: 'Settings', sliders: 'Settings2', sun: 'Sun', moon: 'Moon', monitor: 'Monitor', smartphone: 'Smartphone', globe: 'Globe', care: 'HandHeart', volume: 'Volume2', mute: 'VolumeX', find: 'Search',
};
/* These point somewhere, so they turn around in a language that reads from right to left. */
const TURNS = ['back', 'forward', 'reply', 'undo', 'redo', 'signOut', 'sidebar'];

/* The token in tokens.css, and what it is for. Swift reads them as Look.canvas and so on. */
const COLOURS = {
  canvas: ['canvas', 'The page.'], surface: ['surface', 'A card on the page.'],
  raised: ['surface-2', 'A button or field on a card.'], pressed: ['surface-3', 'A raised part while it is pressed.'],
  ink: ['text', 'Text.'], inkSoft: ['text-2', 'Longer reading text.'], muted: ['muted', 'Quiet text.'],
  hairline: ['hairline', 'A line between rows.'], hairlineStrong: ['hairline-strong', 'The edge of a field.'],
  accent: ['accent', 'The one accent. Always a fill, with onAccent on it.'], accentPressed: ['accent-press', 'The accent while it is pressed.'],
  onAccent: ['on-accent', 'Text and icons on the accent.'], link: ['accent-text', 'A text link, readable on the page and on a card.'],
  paid: ['positive', 'Paid and other good results.'], paidFill: ['positive-bg', 'Behind them.'],
  due: ['warning', 'Due, and other things to look at.'], dueFill: ['warning-bg', 'Behind them.'],
  late: ['danger', 'Late, failed and deleted.'], lateFill: ['danger-bg', 'Behind them.'],
  sent: ['info', 'Sent and other news.'], sentFill: ['info-bg', 'Behind them.'],
};

// MARK: Icons

const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));
const number = value => String(Math.round(value * 1000) / 1000);

/** The outline of a rounded and rotated rectangle, as straight edges and quarter circles. */
function outline({x, y, width, height, rx, turn: [degrees, cx, cy], grow = 0}) {
  const a = degrees * Math.PI / 180, r = rx + grow;
  const at = (px, py) => [cx + (px - cx) * Math.cos(a) - (py - cy) * Math.sin(a), cy + (px - cx) * Math.sin(a) + (py - cy) * Math.cos(a)];
  const [left, top, right, bottom] = [x - grow, y - grow, x + width + grow, y + height + grow];
  const corners = [[right - r, top + r, -90], [right - r, bottom - r, 0], [left + r, bottom - r, 90], [left + r, top + r, 180]];
  const parts = corners.map(([px, py, from]) => {
    const centre = at(px, py), start = from * Math.PI / 180 + a;
    return {radius: r, point: t => [centre[0] + r * Math.cos(start + t * Math.PI / 2), centre[1] + r * Math.sin(start + t * Math.PI / 2)]};
  });
  const edges = parts.flatMap((corner, index) => {
    const from = corner.point(1), to = parts[(index + 1) % 4].point(0);
    return [corner, {radius: 0, point: t => [from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])]}];
  });
  const inside = ([px, py]) => {
    const dx = px - cx, dy = py - cy;
    const u = Math.abs(cx + dx * Math.cos(a) + dy * Math.sin(a) - (left + right) / 2) - (right - left) / 2 + r;
    const v = Math.abs(cy - dx * Math.sin(a) + dy * Math.cos(a) - (top + bottom) / 2) - (bottom - top) / 2 + r;
    return (u > 0 && v > 0 ? Math.hypot(u, v) : Math.max(u, v)) <= r;
  };
  return {edges, inside};
}

/** The pieces of one outline that lie inside, or outside, another shape. */
function pieces(edges, keep) {
  const found = [];
  for (const edge of edges) {
    const cuts = [0], steps = 512;
    for (let i = 0; i < steps; i++) {
      let [low, high] = [i / steps, (i + 1) / steps];
      const first = keep(edge.point(low));
      if (first === keep(edge.point(high))) continue;
      for (let n = 0; n < 40; n++) { const middle = (low + high) / 2; if (keep(edge.point(middle)) === first) low = middle; else high = middle; }
      cuts.push(low);
    }
    cuts.push(1);
    cuts.slice(1).forEach((to, i) => { if (keep(edge.point((cuts[i] + to) / 2))) found.push({radius: edge.radius, from: edge.point(cuts[i]), to: edge.point(to)}); });
  }
  return found;
}

/** The first shape without the second. Xcode has no mask, so the gap between the two invoice cards is cut out here. */
function without(shape, cutter) {
  const kept = [...pieces(shape.edges, point => !cutter.inside(point)).map(piece => ({...piece, sweep: 1})),
    ...pieces(cutter.edges, shape.inside).map(({radius, from, to}) => ({radius, from: to, to: from, sweep: 0}))];
  const near = (one, other) => Math.hypot(one[0] - other[0], one[1] - other[1]) < 1e-3;
  let current = kept.shift();
  const first = current.from;
  let path = 'M' + first.map(number).join(' ');
  for (;;) {
    const to = current.to.map(number).join(' ');
    path += current.radius ? `A${number(current.radius)} ${number(current.radius)} 0 0 ${current.sweep} ${to}` : 'L' + to;
    if (near(current.to, first)) break;
    const next = kept.findIndex(piece => near(piece.from, current.to));
    if (next < 0) throw new Error('The outline of the invoice card is not closed');
    [current] = kept.splice(next, 1);
  }
  if (kept.length) throw new Error('The invoice card has more than one outline');
  return path + 'Z';
}

function cards(markup) {
  const rects = [...markup.matchAll(/<rect [^>]*>/g)].map(([tag]) => attributes(tag)).filter(rect => rect.transform);
  if (rects.length !== 3) throw new Error('CardsSoft has changed. Read it again before you export it');
  const read = ({x, y, width, height, rx, transform}, grow) => outline({
    x: +x, y: +y, width: +width, height: +height, rx: +rx, grow, turn: transform.match(/-?[\d.]+/g).map(Number)});
  const [cutter, back] = rects;
  return markup.replace(/<defs>.*<\/defs>/s, '').replace(/ mask="[^"]*"/, '')
    .replace(/<rect ([^>]*opacity="([^"]*)"[^>]*)><\/rect>|<rect ([^>]*opacity="([^"]*)"[^>]*)\/>/, (_, a, one, b, other) =>
      `<path fill="currentColor" opacity="${one ?? other}" d="${without(read(back, 0), read(cutter, +cutter['stroke-width'] / 2))}"/>`);
}

/** The folder shows the page through its paper and its label. */
function folder(markup) {
  const paths = [...markup.matchAll(/<path [^>]*>/g)].map(([tag]) => attributes(tag));
  const solid = paths.filter(path => path.fill === 'currentColor'), open = paths.filter(path => path.fill === 'var(--canvas)');
  if (solid.length !== 2 || open.length !== 2 || paths.length !== 4) throw new Error('DispatchMark has changed. Read it again before you export it');
  const [paper, label] = open;
  const draw = (path, ...holes) => `<path fill="currentColor" fill-rule="evenodd" d="${[path, ...holes].map(({d}) => d).join('')}"/>`;
  return markup.replace(/<g class="dispatch-art">.*<\/g>/s, draw(solid[0], paper, label) + draw(solid[1], label));
}

/** What Xcode understands: one size, plain shapes and one colour. */
function forXcode(markup) {
  const svg = markup.match(/<svg.*<\/svg>/s)?.[0]
    .replace(/<path [^>]*class="flow-pulse"[^>]*>(<\/path>)?/, '')
    .replace(/ (class|style|aria-hidden|focusable|pathLength|width|height)="[^"]*"/g, (all, name, offset, text) =>
      (name === 'width' || name === 'height') && offset > text.indexOf('>') ? all : '')
    .replace(/><\/(path|rect|circle|line|polyline|polygon|ellipse)>/g, '/>').replaceAll('currentColor', '#000')
    .replace(/^<svg( xmlns="[^"]*")?/, '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"');
  if (!svg || /var\(|mask|clip-path|url\(|<style|filter/.test(svg)) throw new Error('Xcode can’t draw this icon: ' + svg);
  return svg + '\n';
}

async function icons() {
  const server = await createServer({
    root: join(root, 'apps/web'), configFile: false, logLevel: 'error', appType: 'custom', oxc: {jsx: {runtime: 'automatic'}},
    server: {middlewareMode: true, watch: null, ws: false}, optimizeDeps: {noDiscovery: true},
  });
  try {
    const ui = name => server.ssrLoadModule('/src/components/ui/' + name + '.tsx');
    const [soft, {Icon}, {AriesBotIcon}, {DispatchMark}, lucide] = await Promise.all(
      [ui('SoftIcons'), ui('ActionIcons'), ui('AriesBotIcon'), ui('DispatchMark'), server.ssrLoadModule('lucide-react')]);
    const draw = (part, props) => renderToStaticMarkup(createElement(part, props));
    const need = (module, name) => { if (!module[name]) throw new Error('The web app has no icon called ' + name); return module[name]; };
    const drawn = {
      aries: ['AriesGlyph', draw(AriesBotIcon, {})],
      plane: ['DispatchMark, plane', draw(DispatchMark, {mode: 'plane'})],
      draftFolder: ['DispatchMark, folder', folder(draw(DispatchMark, {mode: 'folder'}))],
    };
    for (const [name, web] of Object.entries(SOFT)) {
      const markup = draw(need(soft, web), {});
      drawn[name] = [web, name === 'invoices' ? cards(markup) : markup];
    }
    for (const [name, web] of Object.entries(LINE)) drawn[name] = [web, draw(Icon, {as: need(lucide, web), size: 24})];
    return Object.entries(drawn).map(([name, [web, markup]]) => ({name, web, svg: forXcode(markup)}));
  } finally { await server.close(); }
}

// MARK: Colours

function tokens() {
  const css = readFileSync(join(root, 'apps/web/src/styles/tokens.css'), 'utf8');
  const values = selector => {
    const start = css.indexOf(selector);
    if (start < 0) throw new Error('tokens.css has no ' + selector);
    return Object.fromEntries([...css.slice(start, css.indexOf('}', start)).matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
  };
  const light = values(':root {');
  return {light, dark: {...light, ...values(":root[data-theme='dark'] {")}};
}

function components(value) {
  const hex = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(value);
  const rgba = /^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/.exec(value);
  const parts = hex ? [...hex.slice(1).map(part => parseInt(part, 16)), 1] : rgba?.slice(1).map(Number);
  if (!parts) throw new Error('Not a plain colour: ' + value);
  const byte = part => '0x' + part.toString(16).toUpperCase().padStart(2, '0');
  return {alpha: parts[3].toFixed(3), red: byte(parts[0]), green: byte(parts[1]), blue: byte(parts[2])};
}

// MARK: Files

// Both the app and its widgets take the Shared folder, so each gets its own copy of the catalog.
const catalog = 'Shared/Look.xcassets/';
const info = {author: 'xcode', version: 1};
const json = value => JSON.stringify(value, null, 2) + '\n';

function files(drawn) {
  const result = new Map([[catalog + 'Contents.json', json({info})]]);
  for (const folder of ['Icons', 'Colours']) result.set(`${catalog}${folder}/Contents.json`, json({info, properties: {'provides-namespace': true}}));
  for (const {name, svg} of drawn) {
    const set = `${catalog}Icons/${name}.imageset/`;
    result.set(set + name + '.svg', svg);
    result.set(set + 'Contents.json', json({
      images: [{filename: name + '.svg', idiom: 'universal'}], info,
      properties: {'preserves-vector-representation': true, 'template-rendering-intent': 'template'},
    }));
  }
  const {light, dark} = tokens();
  const colour = (name, inLight, inDark) => {
    const one = (value, appearances) => ({...appearances, color: {'color-space': 'srgb', components: components(value)}, idiom: 'universal'});
    result.set(`${catalog}${name}.colorset/Contents.json`,
      json({colors: [one(inLight), one(inDark, {appearances: [{appearance: 'luminosity', value: 'dark'}]})], info}));
  };
  for (const [name, [token]] of Object.entries(COLOURS)) colour('Colours/' + name, light[token], dark[token]);
  // Apple colours the selected tab, links and text buttons with this one. Lemon on white can't be read.
  colour('Tint', light.text, dark.accent);
  result.set('Shared/IconNames.swift', `${header}import SwiftUI

extension VayadIcon {
    /// Every icon, with the web's own name for it.
    enum Name: String, CaseIterable, Sendable {
${drawn.map(({name, web}) => `        /// ${web}\n        case ${name}`).join('\n')}

        /// True for icons that point somewhere, so they turn around when the language reads from right to left.
        var turns: Bool {
            switch self {
            case ${TURNS.map(name => '.' + name).join(', ')}: true
            default: false
            }
        }
    }
}
`);
  result.set('Shared/LookColours.swift', `${header}import SwiftUI

/// The colours of the web and Android app, each with a light and a dark value.
enum Look {
${Object.entries(COLOURS).map(([name, [, use]]) => `    /// ${use}\n    static let ${name} = Color("Colours/${name}")`).join('\n')}
    /// The selected tab, and buttons without a fill. Project.yml sets it for the whole app.
    static let tint = Color("Tint")
}
`);
  result.set('Licences/LICENSE-LUCIDE.txt', readFileSync(join(root, 'node_modules/lucide-react/LICENSE'), 'utf8'));
  return result;
}

const wanted = files(await icons());
const extra = existsSync(join(apple, catalog))
  ? readdirSync(join(apple, catalog), {recursive: true, withFileTypes: true}).filter(entry => entry.isFile())
    .map(entry => relative(apple, join(entry.parentPath, entry.name))).filter(name => !wanted.has(name)) : [];
const changed = [...wanted].filter(([name, text]) => !existsSync(join(apple, name)) || readFileSync(join(apple, name), 'utf8') !== text);
if (process.argv.includes('--check')) {
  const stale = [...changed.map(([name]) => name), ...extra];
  if (stale.length) {
    console.error('Out of date, run node tools/export-ios-icons.mjs:\n' + stale.join('\n'));
    process.exitCode = 1;
  }
} else {
  for (const name of extra) {
    rmSync(join(apple, name));
    const folder = dirname(join(apple, name));
    if (!readdirSync(folder).length) rmdirSync(folder);
  }
  for (const [name, text] of changed) { mkdirSync(dirname(join(apple, name)), {recursive: true}); writeFileSync(join(apple, name), text); }
  console.log(`${wanted.size} files, ${changed.length} written, ${extra.length} removed`);
}
