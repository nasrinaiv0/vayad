import {useEffect, useRef, useState} from 'react';
import {ApiError} from '../../lib/api';
import {listInvoices, type InvoiceView, type ListedInvoice} from './personalInvoices';

/** What was read for one choice above the list. */
export interface InvoicesRead {rows: readonly ListedInvoice[]; next: string | null}
/** Kept while the app is open, so Back from an invoice shows the same rows at once. */
export interface KeptInvoices {owner: string; key: string; read: InvoicesRead}
type Answers = ReadonlyMap<string, InvoicesRead>;

const TYPING_MS = 250;
const NOTHING: InvoicesRead = {rows: [], next: null};
const keyOf = (view: InvoiceView, find: string) => view + ' ' + find;
const isSearch = (key: string) => !key.endsWith(' ');

/** An invoice that is saved again moves to the top with a new id. Its root stays the same, so it's never listed twice. */
function joined(rows: readonly ListedInvoice[], more: readonly ListedInvoice[]): ListedInvoice[] {
  const known = new Set(rows.map(row => row.root_id));
  return [...rows, ...more.filter(row => !known.has(row.root_id))];
}

async function readRows(owner: string, asked: {view: InvoiceView; find: string}, atLeast: number, signal: AbortSignal): Promise<InvoicesRead> {
  let read = NOTHING;
  do {
    const page = await listInvoices(owner, {...asked, after: read.next}, signal);
    read = {rows: joined(read.rows, page.invoices), next: page.next};
  } while (read.next && read.rows.length < atLeast);
  return read;
}

/**
 * The person's invoices for one choice and one search. Rows that were read before stay while they are read again,
 * and typing keeps the last rows until the answer is there, so the list never blinks. Without an owner nothing is read.
 */
export function useInvoices(owner: string | null, {view, find = '', kept}: {view: InvoiceView; find?: string; kept?: KeptInvoices | undefined}) {
  const key = keyOf(view, find);
  const [answers, setAnswers] = useState<Answers>(() => new Map(kept?.owner === owner ? [[kept.key, kept.read]] : []));
  const [last, setLast] = useState({view, key});
  const [settled, setSettled] = useState<{key: string; attempt: number; failed: boolean} | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [adding, setAdding] = useState<'no' | 'reading' | 'failed'>('no');
  const extra = useRef<AbortController | null>(null);
  const current = useRef(answers);
  useEffect(() => { current.current = answers; }, [answers]);

  /** The first page of each choice is worth keeping. Of the searches only the newest is. */
  const keep = (read: InvoicesRead) => {
    setAnswers(all => new Map([...[...all].filter(([name]) => !isSearch(name)), [key, read]]));
    setLast({view, key});
  };

  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    const known = current.current.get(key);
    const timer = window.setTimeout(() => {
      readRows(owner, {view, find}, known?.rows.length ?? 0, controller.signal).then(read => {
        if (controller.signal.aborted) return;
        keep(read);
        setSettled({key, attempt, failed: false});
      }, () => { if (!controller.signal.aborted) setSettled({key, attempt, failed: true}); });
    }, find && !known ? TYPING_MS : 0);
    return () => { window.clearTimeout(timer); controller.abort(); extra.current?.abort(); extra.current = null; setAdding('no'); };
    // `key` stands for the view and the words.
  }, [owner, key, attempt]); // eslint-disable-line react-hooks/exhaustive-deps

  const answer = answers.get(key);
  const shown = answer ?? (last.view === view ? answers.get(last.key) : undefined);
  const done = settled?.key === key && settled.attempt === attempt;
  const failed = done && settled.failed;

  async function more() {
    if (!owner || !answer?.next || extra.current) return;
    const controller = new AbortController();
    extra.current = controller;
    setAdding('reading');
    try {
      const page = await listInvoices(owner, {view, find, after: answer.next}, controller.signal);
      if (controller.signal.aborted) return;
      keep({rows: joined(answer.rows, page.invoices), next: page.next});
      setAdding('no');
    } catch (error) {
      if (controller.signal.aborted) return;
      // The last row was saved again or deleted meanwhile, so the place to go on from is gone.
      if (error instanceof ApiError && error.status === 404) reload();
      else setAdding('failed');
    } finally {
      if (extra.current === controller) extra.current = null;
    }
  }
  /** After a change. The other choices are read again when they are opened. */
  function reload() {
    setAnswers(all => { const read = all.get(key); return new Map(read ? [[key, read]] : []); });
    setAttempt(n => n + 1);
  }

  return {read: shown, exact: answer !== undefined, busy: !done, failed, adding, more, reload,
    keeping: (): KeptInvoices | undefined => owner && answer ? {owner, key, read: answer} : undefined};
}
