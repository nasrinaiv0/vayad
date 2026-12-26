import {cloneElement, Fragment, type ReactElement, type ReactNode} from 'react';
import {pieces} from './index';
import type {Values} from './message';

type Piece = string | ReactElement;
const keyed = (list: readonly Piece[]): ReactNode => list.map((piece, at) => <Fragment key={at}>{piece}</Fragment>);

/**
 * A sentence with links or bold words in it, kept whole so that every language can order it its own way:
 * `<T text="Read the <terms>terms</terms>." tags={{terms: <a href="/terms"/>}}/>`
 */
export function T({text, values = {}, tags}: {text: string; values?: Values; tags: Readonly<Record<string, ReactElement>>}) {
  const make = Object.fromEntries(Object.entries(tags).map(([name, element]) =>
    [name, (inner: readonly Piece[]): ReactElement => cloneElement(element, undefined, keyed(inner))]));
  return <>{keyed(pieces<ReactElement>(text, values, make))}</>;
}
