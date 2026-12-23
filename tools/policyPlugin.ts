import {createHash} from 'node:crypto';
import type {Plugin} from 'vite';

/**
 * Lets two packages run under Vayad's security policy without loosening it.
 *
 * three's SVG renderer colours each shape with a style attribute, which the policy refuses, so the paper
 * plane was drawn black. Setting the same style from script is allowed.
 *
 * As published, @moerat/liquid-glass starts its worker from a blob: or data: URL, adds a <style> element, and copies icons with style
 * attributes through data: images. The policy refuses all of those. Here the same worker source becomes a
 * file of our own, the styles a constructed style sheet, and icons use plain attributes and blob: images.
 * security-policy.spec.ts proves both. A package that changes stops the build instead of losing its drawing.
 */
const CHUNKS = /@moerat\/liquid-glass\/dist\/chunks\/(client|styles|capture)-[\w-]+\.js/;
const WORKER = /var t = ("(?:[^"\\]|\\.)*"), n = typeof self[^\n]*\n(function r\(e\) \{\n[\s\S]*?\n\})\n\/\/ src\/render\/client\.ts/;

const PLANE = /three\/examples\/jsm\/renderers\/SVGRenderer\.js/;

type Swap = readonly [from: string, to: string];
const STYLES: readonly Swap[] = [[
  'let n = e.createElement("style");\n\tn.setAttribute("data-lg-styles", ""), n.textContent = c, d(e, "liquid-glass") ? t.append(n) : t.prepend(n);',
  'let n = new CSSStyleSheet();\n\tn.replaceSync(c), e.adoptedStyleSheets = [...e.adoptedStyleSheets, n];',
],
// Hide the real icons only once their drawn copies are on the page (see markShown in components/ui/glass.ts).
['[data-lg-labels],[data-lg-labels] *{color', '[data-lg-shown][data-lg-labels],[data-lg-shown][data-lg-labels] *{color'],
['[data-lg-labels] svg,[data-lg-labels] svg *{', '[data-lg-shown][data-lg-labels] svg,[data-lg-shown][data-lg-labels] svg *{'],
['[data-lg-labels] :is(img,picture,video){', '[data-lg-shown][data-lg-labels] :is(img,picture,video){']];
const ICONS: readonly Swap[] = [
  ['let a = e === 0 ? "" : n.getAttribute("style") ?? "";\n\t\ta && !a.trimEnd().endsWith(";") && (a += ";");', 'r.removeAttribute("style");'],
  ['t && (a += `${e}:${t};`);', 't && r.setAttribute(e, t);'],
  ['(a += `transform:${i.transform};transform-origin:${i.transformOrigin};transform-box:${i.transformBox};`), r.setAttribute("style", a);',
    '(r.setAttribute("transform", i.transform), r.setAttribute("transform-origin", i.transformOrigin), r.setAttribute("transform-box", i.transformBox));'],
  ['r.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(e)}`;\n\ttry {\n\t\tawait r.decode();\n\t} catch {\n\t\treturn null;\n\t}',
    'r.src = URL.createObjectURL(new Blob([e], {type: "image/svg+xml"}));\n\ttry {\n\t\tawait r.decode();\n\t} catch {\n\t\treturn null;\n\t} finally { URL.revokeObjectURL(r.src); }'],
];

const SHAPES: readonly Swap[] = [["_svgNode.setAttribute( 'style', _currentStyle );", '_svgNode.style.cssText = _currentStyle;']];

function swap(code: string, swaps: readonly Swap[]): string {
  return swaps.reduce((text, [from, to]) => {
    if (text.split(from).length !== 2) throw new Error('This package changed. Review the new version first: ' + from.slice(0, 60));
    return text.replace(from, () => to);
  }, code);
}

function split(code: string): {file: string; source: string; code: string} {
  const [whole, literal] = WORKER.exec(code) ?? [];
  const source: unknown = literal ? JSON.parse(literal) : null;
  if (!whole || typeof source !== 'string') throw new Error('The liquid-glass worker is not where it was. Review the new version first.');
  const file = `assets/liquid-glass-${createHash('sha256').update(source).digest('hex').slice(0, 10)}.js`;
  const start = `function r(e) { return new Worker("/${file}", {type: "module", name: e?.name}); }\n// src/render/client.ts`;
  return {file, source, code: code.replace(whole, () => start)};
}

export function underSecurityPolicy(): Plugin {
  const workers = new Map<string, string>();
  return {
    name: 'vayad-security-policy',
    config: () => ({optimizeDeps: {exclude: ['@moerat/liquid-glass']}}),  // so development runs the same code
    transform(code, id) {
      if (PLANE.test(id)) return {code: swap(code, SHAPES), map: null};
      const kind = CHUNKS.exec(id)?.[1];
      if (kind === 'styles') return {code: swap(code, STYLES), map: null};
      if (kind === 'capture') return {code: swap(code, ICONS), map: null};
      if (kind !== 'client') return null;
      const worker = split(code);
      workers.set('/' + worker.file, worker.source);
      if (this.meta.watchMode === false) this.emitFile({type: 'asset', fileName: worker.file, source: worker.source});
      return {code: worker.code, map: null};
    },
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const source = workers.get(request.url?.split('?')[0] ?? '');
        if (source === undefined) { next(); return; }
        response.setHeader('Content-Type', 'text/javascript');
        response.end(source);
      });
    },
  };
}
