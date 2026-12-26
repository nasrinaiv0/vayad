import {SectionHeader} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import type {DraftsState, SavedDraft} from '../account/privateWorkspace';
import {SavedDraftRow} from '../invoices/SavedDraftRow';
import {useOpenSaved} from '../invoices/useOpenSaved';

const SHOWN = 4;

/** The newest copies of the last saved drafts. Each opens in the editor. */
export function RecentDrafts({owner, saved, complete, onRetry, onAll, onOpenSaved}: {
  owner: string; saved: DraftsState; complete: boolean; onRetry: () => void; onAll: () => void;
  onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void;
}) {
  const {opening, message, open} = useOpenSaved(owner, complete, onOpenSaved);
  const rows = saved.status === 'ready' ? saved.rows.filter(row => !row.earlier).slice(0, SHOWN) : [];
  return <section className="card list-card" aria-labelledby="recent-title" aria-busy={opening}>
    <SectionHeader id="recent-title" title="Recent drafts" action={<button type="button" className="link-button" onClick={onAll}>View all</button>}/>
    {(saved.status === 'loading' || saved.status === 'idle') && <LoadingRegion label="Loading recent drafts"><RowsSkeleton rows={2} shape="tile"/></LoadingRegion>}
    {saved.status === 'error' && <div role="alert"><p>Your saved drafts could not be loaded.</p><button type="button" className="link-button" onClick={onRetry}>Try again</button></div>}
    {saved.status === 'ready' && rows.length === 0 && <p className="muted-note">No active drafts.</p>}
    {rows.length > 0 && <ul className="rows">{rows.map(row => <li key={row.id} className="row-item"><SavedDraftRow row={row} disabled={opening} onOpen={open}/></li>)}</ul>}
    {opening && <p role="status" className="visually-hidden">Opening saved draft…</p>}
    {message && <p role="alert" className="inline-error">{message}</p>}
  </section>;
}
