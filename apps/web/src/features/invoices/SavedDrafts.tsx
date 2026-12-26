import {useRef, useState, type RefObject} from 'react';
import type {User} from '@supabase/supabase-js';
import {Archive, ArchiveRestore, Copy, EllipsisVertical, Plus} from 'lucide-react';
import {MenuButton, type MenuItem} from '../../components/ui/MenuButton';
import {EmptyState, ErrorState, Icon, SearchField, Segmented} from '../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../components/ui/Skeletons';
import type {Draft} from '../../lib/draft';
import {useWorkspaceData} from '../../lib/workspace';
import {useSavedDrafts, type DraftFolder, type SavedDraft} from '../account/privateWorkspace';
import {UndoNote} from '../automation/UndoNote';
import type {InvoiceListPosition} from './InvoiceList';
import {draftMatches, draftTitle, savedAt, SavedDraftRow} from './SavedDraftRow';
import {useDraftMoves} from './useDraftMoves';
import {useOpenSaved} from './useOpenSaved';

interface Props {
  user: User; folder: DraftFolder; onFolder: (folder: DraftFolder) => void; position: RefObject<InvoiceListPosition | null>;
  onOpenSaved: (draft: SavedDraft, complete: Draft | null) => void; onNewInvoice: () => void;
}

/** The invoices saved in the person's account. Each folder starts fresh, so rows of one never show under the other. */
export const SavedDrafts = (props: Props) => <DraftFolderList key={props.folder} {...props}/>;

function DraftFolderList({user, folder, onFolder, position, onOpenSaved, onNewInvoice}: Props) {
  const {capabilities, state, retry} = useWorkspaceData();
  const archived = folder === 'archived';
  const completeEnabled = capabilities?.complete_drafts_configured === true;
  const [refresh, setRefresh] = useState(0);
  const [pages, setPages] = useState(1);
  const reload = () => setRefresh(n => n + 1);
  const saved = useSavedDrafts(capabilities ? user : null, refresh, completeEnabled, pages, folder);
  // While the folder is read again its rows stay, so the list doesn't blink after each change.
  const [shown, setShown] = useState(saved);
  if (saved !== shown && (saved.status !== 'loading' || shown.status !== 'ready')) setShown(saved);
  const [query, setQuery] = useState(position.current?.query ?? '');
  const [showEarlier, setShowEarlier] = useState(archived);
  const {opening, message: failure, open, duplicate} = useOpenSaved(user.id, completeEnabled, onOpenSaved);
  const moves = useDraftMoves({owner: user.id, archived, onMoved: reload});
  const list = useRef<HTMLDivElement>(null);

  const busy = opening || moves.moving;
  const waiting = capabilities ? shown.status === 'loading' || shown.status === 'idle' : state.status === 'loading';
  const failed = capabilities ? shown.status === 'error' : state.status !== 'loading';
  const rows = shown.status === 'ready' ? shown.rows.filter(row => !moves.gone.has(row.id)) : [];
  const hasMore = shown.status === 'ready' && shown.hasMore;
  const hasEarlier = rows.some(row => row.earlier);
  const visible = rows.filter(row => (showEarlier || !row.earlier) && draftMatches(row, query));
  const nothing = shown.status === 'ready' && rows.length === 0 && !hasMore;

  const toList = () => list.current?.focus({preventScroll: true});
  function search(words: string) {
    setQuery(words);
    position.current = {query: words, selectedId: ''};
  }
  function actions(row: SavedDraft): MenuItem[] {
    // The row goes away with its menu, so the keyboard waits at the top of the list.
    const move = () => { if (busy) return; toList(); moves.move(row); };
    return [...(row.complete ? [{label: 'Duplicate', icon: Copy, act: () => { if (!busy) duplicate(row); }}] : []),
      archived ? {label: 'Restore', icon: ArchiveRestore, act: move} : {label: 'Archive', icon: Archive, act: move}];
  }

  return <section className="card list-card draft-folders" aria-labelledby="saved-title">
    <h2 id="saved-title" className="block-title">Drafts</h2>
    <div className="draft-tools">
      <Segmented<DraftFolder> label="Saved draft folder" disabled={busy} value={folder} onChange={onFolder}
        options={[{value: 'active', label: 'Active'}, {value: 'archived', label: 'Archived'}]}/>
      {!nothing && <SearchField label="Search drafts" placeholder="Client, number or amount" value={query} onChange={search}/>}
    </div>
    {!archived && hasEarlier && <button type="button" className="button secondary small" disabled={busy} aria-pressed={showEarlier}
      onClick={() => setShowEarlier(on => !on)}>{showEarlier ? 'Hide earlier revisions' : 'Show earlier revisions'}</button>}
    <div ref={list} tabIndex={-1} className="draft-list" role="group" aria-label={archived ? 'Archived drafts' : 'Active drafts'} aria-busy={waiting || busy || saved.status === 'loading'}>
      {waiting && <LoadingRegion label="Loading your drafts"><RowsSkeleton rows={4} shape="tile"/></LoadingRegion>}
      {failed && (capabilities ? <ErrorState message="Your saved drafts could not be loaded." onRetry={reload}/>
        : <ErrorState message="Could not verify private draft storage." onRetry={retry}/>)}
      {nothing && (archived ? <EmptyState small title="No archived drafts">Archive a draft from its menu to clear it from your list without deleting it.</EmptyState>
        : <EmptyState art="happy" title="No drafts yet" action={<button type="button" className="button primary first-draft" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>}>
          Write an invoice, look it over, and save it. It then waits here on every device you sign in on.</EmptyState>)}
      {shown.status === 'ready' && !nothing && visible.length === 0 && <NoMatch query={query} hasMore={hasMore} onClear={() => search('')}/>}
      {visible.length > 0 && <ul className="rows">{visible.map(row => <li key={row.id} className="row-item">
        <SavedDraftRow row={row} disabled={busy} onOpen={open} status={row.earlier ? 'Earlier revision' : archived ? 'Archived' : 'Draft'}/>
        <MenuButton label={`More for ${draftTitle(row)}, saved ${savedAt(row)}`} icon={EllipsisVertical} className="row-actions" items={actions(row)}/>
      </li>)}</ul>}
    </div>
    {hasMore && <div className="button-row"><button type="button" className="button secondary" disabled={busy || saved.status === 'loading'} onClick={() => setPages(n => n + 1)}>Load older drafts</button></div>}
    {opening && <p role="status" className="field-hint">Opening saved draft…</p>}
    {(moves.message || failure) && <p role="alert" className="inline-error">{moves.message || failure}</p>}
    <UndoNote note={moves.note} onUndo={() => { toList(); moves.undo(); }} close={moves.closeNote}/>
  </section>;
}

function NoMatch({query, hasMore, onClear}: {query: string; hasMore: boolean; onClear: () => void}) {
  if (!query.trim()) return <EmptyState small title="No current drafts on this page"/>;
  return <EmptyState small live title="No drafts match" action={<button type="button" className="button secondary" onClick={onClear}>Clear search</button>}>
    {hasMore ? 'Older drafts aren’t searched until you load them.' : 'Try another client, number or amount.'}</EmptyState>;
}
