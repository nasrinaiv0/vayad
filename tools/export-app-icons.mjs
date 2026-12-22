/** Run with Node 24 and Inkscape 1.4 when the official SVG changes.
 * Web and native builds consume the same checked-in exports. */
import {execFileSync} from 'node:child_process';
import {mkdtempSync, readFileSync, rmdirSync, unlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const path = fileURLToPath(new URL('../public/vayad-dispatch.svg', import.meta.url));
const source = readFileSync(path, 'utf8');
const save = (name, data) => writeFileSync(new URL('../public/logo/' + name, import.meta.url), data);
const render = (svg, size, opaque) => execFileSync('inkscape', [
  svg, '--export-type=png', '--export-filename=-', '--export-width=' + size,
  ...(opaque ? ['--export-background=white', '--export-background-opacity=1', '--export-png-color-mode=RGB_8']
    : ['--export-png-color-mode=RGBA_8']),
], {env:{...process.env, DISPLAY:''}, timeout:30000});

// The OS masks the opaque app icons. Only browser favicons have rounded corners.
const icons = new Map();
for (const size of [16, 32, 48, 64, 128, 180, 192, 240, 256, 512, 1024]) {
  const bytes = render(path, size, size > 48);
  icons.set(size, bytes);
  save(size === 180 ? 'apple-touch-icon.png' : 'vayad-icon-' + size + '.png', bytes);
}
// Keep the same optical centre (57, 54) with clearance inside the 80% safe circle.
const dir = mkdtempSync(join(tmpdir(),'vayad-icons-'));
const maskable = join(dir, 'maskable.svg');
writeFileSync(maskable, source.replace('viewBox="5 2 104 104"', 'viewBox="-5 -8 124 124"'));
try { save('vayad-maskable-512.png', render(maskable, 512, true)); }
finally { unlinkSync(maskable); rmdirSync(dir); }
save('vayad-dark.svg', source.replace('#ffffff', '#1b1b1d').replace('#000000', '#f6f7fa'));

// ICO image entries carry the very same PNGs as the HTML favicon links.
const sizes = [16, 32, 48];
const header = Buffer.alloc(6 + sizes.length * 16);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
const images = sizes.map((size, i) => {
  const png = icons.get(size);
  const entry = 6 + 16 * i;
  header[entry] = header[entry + 1] = size;
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(png.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += png.length;
  return png;
});
save('favicon.ico', Buffer.concat([header, ...images]));
