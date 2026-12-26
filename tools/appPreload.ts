import type {Plugin} from 'vite';

interface Modules {getModuleInfo(id: string): {importers: readonly string[]} | null}
const START = '/apps/web/src/start.ts', APP = '/apps/web/src/main.tsx';

/** Whether `from` needs this file before it can run. */
function neededBy(from: string, id: string, modules: Modules, known: Map<string, boolean>): boolean {
  if (id.endsWith(from)) return true;
  const before = known.get(id);
  if (before !== undefined) return before;
  // A circle of imports answers no here, and the way in from outside the circle still counts.
  known.set(id, false);
  const needed = modules.getModuleInfo(id)?.importers.some(importer => neededBy(from, importer, modules, known)) ?? false;
  known.set(id, needed);
  return needed;
}

/**
 * Two groups of files. The bundler can't know that start.ts always opens the app, so on its own it would cut the app into forty
 * small files. And what start.ts uses to choose the language stays apart, or the app would be read before the language is known.
 */
export function firstFiles(): (id: string, modules: Modules) => string | null {
  const app = new Map<string, boolean>(), start = new Map<string, boolean>();
  return (id, modules) => neededBy(START, id, modules, start) ? 'language' : neededBy(APP, id, modules, app) ? 'app' : null;
}

/** start.ts chooses the language and then asks for the app. This tells the browser about the app's files at once, so that
 *  the first screen doesn't wait for one more round trip. The names are only known in a finished build. */
export function appPreload(): Plugin {
  return {
    name: 'vayad-app-preload',
    transformIndexHtml: {order: 'post', handler(_, {bundle}) {
      if (!bundle) return [];
      const chunkWith = (path: string) => {
        const found = Object.values(bundle).find(file => file.type === 'chunk' && file.moduleIds.some(id => id.endsWith(path)));
        if (found?.type !== 'chunk') throw new Error('No built file has ' + path);
        return found.fileName;
      };
      /** A file and everything it asks for in turn. A set can grow while it is read. */
      const withImports = (name: string) => {
        const names = new Set([name]);
        for (const next of names) {
          const file = bundle[next];
          if (file?.type === 'chunk') file.imports.forEach(more => names.add(more));
        }
        return names;
      };
      const app = chunkWith(APP), scripts = withImports(app);
      if (withImports(chunkWith(START)).has(app)) throw new Error('start.ts reads the app before the language is known');
      const styles = new Set([...scripts].flatMap(name => {
        const file = bundle[name];
        return file?.type === 'chunk' ? [...file.viteMetadata?.importedCss ?? []] : [];
      }));
      return [
        ...[...scripts].map(name => ({tag: 'link', attrs: {rel: 'modulepreload', crossorigin: '', href: '/' + name}, injectTo: 'head' as const})),
        ...[...styles].map(name => ({tag: 'link', attrs: {rel: 'stylesheet', crossorigin: '', href: '/' + name}, injectTo: 'head' as const})),
      ];
    }},
  };
}
