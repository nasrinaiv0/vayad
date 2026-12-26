import {useEffect, useState} from 'react';
import {ErrorState} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import {formatDate} from '../../lib/format';
import type {SavedDraft} from '../account/privateWorkspace';
import {readOlderRecords} from './olderRecords';

type State = {status: 'loading'} | {status: 'error'} | {status: 'ready'; rows: SavedDraft[]};
const itemsIn = ({items}: SavedDraft) => items.length === 1 ? '1 item' : `${items.length} items`;

/**
 * Records from before Vayad kept whole invoices: a currency, quantities and prices. They open as a new invoice.
 * `only` is true while the whole invoices can't be read at all. Otherwise nothing shows for an account without any.
 */
export function OlderList({owner, only = false, onOpen}: {owner: string; only?: boolean; onOpen: (record: SavedDraft) => void}) {
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    readOlderRecords(owner, only, controller.signal)
      .then((rows): State => ({status: 'ready', rows}), (): State => ({status: 'error'}))
      .then(next => { if (!controller.signal.aborted) setState(next); });
    return () => controller.abort();
  }, [owner, only, attempt]);
  const again = () => { setState({status: 'loading'}); setAttempt(n => n + 1); };

  if (state.status === 'loading') return only ? <LoadingRegion label="Loading your invoices"><RowsSkeleton rows={4} shape="tile"/></LoadingRegion> : null;
  if (state.status === 'error') return only ? <ErrorState message="Your invoices couldn’t be loaded." onRetry={again}/>
    : <p role="alert" className="field-hint">Older records couldn’t be loaded. <button type="button" className="link-button" onClick={again}>Try again</button></p>;
  if (!state.rows.length) return only ? <p className="muted-note">Nothing is saved in your account yet.</p> : null;
  return <section className="older-records" aria-labelledby="older-title">
    <h3 id="older-title">Older records</h3>
    <p className="field-hint">These keep only a currency, quantities and prices. Open one to finish it as an invoice.</p>
    <ul className="rows">{state.rows.map(record => <li key={record.id} className="row-item"><button type="button" className="row" onClick={() => onOpen(record)}>
      <span className="row-main"><strong>{`${itemsIn(record)} in ${record.currency}`}</strong> <small>{`Saved ${formatDate(record.created_at)}`}</small></span></button></li>)}</ul>
  </section>;
}
