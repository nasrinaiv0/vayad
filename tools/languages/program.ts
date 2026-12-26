import {readdirSync} from 'node:fs';
import {relative, resolve} from 'node:path';
import ts from 'typescript';

/* What the language tools share: the app as the TypeScript compiler sees it. */

export const root = resolve(import.meta.dirname, '../..');
export const LANGUAGES = resolve(root, 'contracts/languages');

/** The app, or only these files and what they import, so that a tool can be tried on a sample. */
export function openApp(only?: readonly string[]): ts.Program {
  const {config} = ts.readConfigFile(resolve(root, 'tsconfig.json'), ts.sys.readFile);
  const {fileNames, options} = ts.parseJsonConfigFileContent(config, ts.sys, root);
  const program = ts.createProgram(only ?? fileNames, options);
  // Only the type checker tells every part of a file what it is in, and the tools ask that all the time.
  program.getTypeChecker();
  return program;
}

/** The files with words in them: the app itself, without its tests. */
export const appFiles = (program: ts.Program): readonly ts.SourceFile[] =>
  program.getSourceFiles().filter(({fileName}) => relative(resolve(root, 'apps/web/src'), fileName).match(/^(?!\.\.|lib\/i18n\/|schema\.ts)/));

export const place = (source: ts.SourceFile, node: ts.Node): string =>
  relative(resolve(root, 'apps/web/src'), source.fileName).replaceAll('\\', '/') + ':' + (source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1);

/** The languages that have a file. */
export const translated = (): readonly string[] =>
  readdirSync(LANGUAGES).filter(name => name.endsWith('.json') && name !== 'index.json').map(name => name.slice(0, -'.json'.length)).sort();
