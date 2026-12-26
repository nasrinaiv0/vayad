import {SectionHeader} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import {localToday} from '../../lib/format';
import {InvoiceListRow} from '../invoices/InvoiceListRow';
import type {useInvoices} from '../invoices/useInvoices';
import {useOpenSaved} from '../invoices/useOpenSaved';

const SHOWN = 4;

/** The invoices that were saved last. Each opens in the editor. */
export function RecentInvoices({owner, list, onAll, onOpenSaved}: {
  owner: string; list: Pick<ReturnType<typeof useInvoices>, 'read' | 'failed' | 'reload'>; onAll: () => void; onOpenSaved: (draft: Draft) => void;
}) {
  const {opening, message, open} = useOpenSaved(owner, onOpenSaved);
  const rows = list.read?.rows.slice(0, SHOWN), today = localToday();
  return <section className="card list-card" aria-labelledby="recent-title" aria-busy={opening !== ''}>
    <SectionHeader id="recent-title" title="Recent invoices" action={<button type="button" className="link-button" onClick={onAll}>See all</button>}/>
    {!rows && (list.failed ? <div role="alert"><p>Your invoices couldn’t be loaded.</p><button type="button" className="link-button" onClick={list.reload}>Try again</button></div>
      : <LoadingRegion label="Loading recent invoices"><RowsSkeleton rows={2} shape="tile"/></LoadingRegion>)}
    {rows?.length === 0 && <p className="muted-note">Your saved invoices show up here.</p>}
    {rows && rows.length > 0 && <ul className="rows">{rows.map(invoice => <li key={invoice.root_id} className="row-item">
      <InvoiceListRow invoice={invoice} today={today} disabled={opening !== ''} onOpen={() => open(invoice.id)}/></li>)}</ul>}
    {opening && <p role="status" className="visually-hidden">Opening the invoice…</p>}
    {message && <p role="alert" className="inline-error">{message}</p>}
  </section>;
}
