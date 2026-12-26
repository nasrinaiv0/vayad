import {useRef, useState, type KeyboardEvent} from 'react';
import {CircleHelp, Clock, FilePen, FileText, Layers, LayoutGrid, Plus, Settings, Users} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {Dialog} from '../../components/ui/Dialog';
import {Avatar, EmptyState, Icon, SearchField, StatusChip, type IconType} from '../../components/ui/primitives';
import {draftFailure, loadListedDraft} from '../../lib/cloudDrafts';
import type {Draft} from '../../lib/draft';
import {requiresSubscription, useSubscription} from '../../lib/entitlement';
import {formatDecimal, formatMinor} from '../../lib/format';
import type {Route} from '../../lib/router';
import type {DemoWorkspace} from '../../lib/workspace';
import {SETTINGS} from '../settings/settingsCatalog';
import {useFound} from './useFound';

type Opens = Route | {draft: string};
interface Result {
  key: string; group: string; label: string; detail: string; icon: IconType; opens: Opens;
  /** What else a person may type to find this. Never shown. */
  words?: string;
  /** A client shows their initial in place of the icon. */
  person?: boolean; amount?: string; status?: DemoWorkspace['invoices'][number]['status'];
}

const ACTIONS: readonly Result[] = [
  {key: 'a-new', group: 'Actions', label: 'New invoice', detail: 'Start writing', words: 'create editor draft estimate', icon: Plus, opens: {view: 'invoice-editor'}},
  {key: 'a-list', group: 'Actions', label: 'View invoices', detail: 'All your invoices', words: 'saved drafts estimates documents archive', icon: FileText, opens: {view: 'invoices'}},
  {key: 'a-templates', group: 'Actions', label: 'Browse invoice templates', detail: 'Templates', icon: LayoutGrid, opens: {view: 'templates'}},
  {key: 'a-clients', group: 'Actions', label: 'Find a client', detail: 'Clients', icon: Users, opens: {view: 'clients'}},
  {key: 'a-reminders', group: 'Actions', label: 'Automated reminders', detail: 'Payment reminders and follow-ups', words: 'schedule rules if else follow up due date automation', icon: AriesGlyph, opens: {view: 'automation'}},
  {key: 'a-help', group: 'Actions', label: 'Help Center', detail: 'Answers and support', icon: CircleHelp, opens: {view: 'help'}},
];

const BALANCES: readonly Result[] = [
  {key: 'a-overdue', group: 'Actions', label: 'Overdue invoices', detail: 'Review late payments', icon: Clock, opens: {view: 'invoices', filter: 'overdue'}},
  {key: 'a-outstanding', group: 'Actions', label: 'Outstanding invoices', detail: 'Unpaid and partly paid balances', icon: Layers, opens: {view: 'invoices', filter: 'outstanding'}},
];

const setting = (paid: boolean, match: (...values: string[]) => boolean): Result[] => SETTINGS.flatMap(section =>
  section.rows.flatMap((row): Result[] => {
    if (row.kind.type !== 'panel' || row.kind.panel === 'automation' || (!paid && requiresSubscription(row.kind.panel)) || !match(row.label, row.keywords ?? '')) return [];
    return [{key: 's-' + row.id, group: 'Settings', label: row.label, detail: section.title, icon: Settings, opens: {view: 'settings', section: row.kind.panel}}];
  })).slice(0, 5);

function sample(data: DemoWorkspace, match: (...values: string[]) => boolean): Result[] {
  return [
    ...data.invoices.filter(i => match(i.number, i.client_name, formatMinor(i.currency, i.total_minor))).slice(0, 6).map((i): Result => ({
      key: 'i-' + i.id, group: 'Invoices · fictional', label: i.number + ' · ' + i.client_name, detail: formatMinor(i.currency, i.total_minor), icon: FileText,
      opens: {view: 'invoice', id: i.id}, status: i.status})),
    ...data.clients.filter(c => match(c.name, c.email)).slice(0, 5).map((c): Result => ({
      key: 'c-' + c.id, group: 'Clients · fictional', label: c.name, detail: c.invoice_count + ' invoices', icon: Users, person: true, opens: {view: 'client', id: c.id}})),
  ];
}

export function SearchDialog({owner, savedDrafts, onClose, data, onOpen, onOpenDraft, dirty, onNewInvoice}: {
  /** The signed-in account to look through, or null in the sample workspace. */
  owner: string | null; savedDrafts: boolean; dirty: boolean; onNewInvoice: () => void; onClose: () => void;
  data: DemoWorkspace | null; onOpen: (route: Route) => void; onOpenDraft: (draft: Draft) => void;
}) {
  const paid = useSubscription();
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState('');
  const typed = query.trim();
  const term = typed.toLocaleLowerCase();
  const {state, retry} = useFound(owner, paid, paid && savedDrafts, typed);
  const match = (...values: string[]) => !term || values.some(v => v.toLocaleLowerCase().includes(term));
  const actions: Result[] = [
    ...(dirty ? [{key: 'a-resume', group: 'Actions', label: 'Continue your invoice', detail: 'Pick up where you stopped', words: 'resume editing draft estimate', icon: FilePen, opens: {view: 'invoice-editor'} as const}] : []),
    ...ACTIONS.filter(a => paid || a.key !== 'a-reminders'), ...(data ? BALANCES : []),
  ];
  const own: Result[] = state.status !== 'ready' ? [] : [
    ...state.clients.map((c): Result => ({key: 'c-' + c.id, group: 'Clients', label: c.name, detail: c.email || 'No email', icon: Users, person: true, opens: {view: 'client', id: c.id}})),
    ...state.drafts.map((d): Result => ({key: 'd-' + d.id, group: 'Invoices', label: d.client || 'No client yet', detail: d.number || 'No number yet', icon: FileText,
      amount: formatDecimal(d.currency, d.total), opens: {draft: d.id}})),
  ];
  const results = [
    ...own, ...actions.filter(a => match(a.label, a.detail, a.words ?? '')),
    ...(term ? [...(data ? sample(data, match) : []), ...setting(paid, match)] : []),
  ];
  const groups = Array.from(new Set(results.map(r => r.group)));

  async function go(result: Result | undefined) {
    if (!result || opening) return;
    if ('draft' in result.opens) { await openDraft(result.opens.draft); return; }
    onClose();
    if (result.key === 'a-new') onNewInvoice();
    else onOpen(result.opens);
  }
  async function openDraft(id: string) {
    if (!owner) return;
    setOpening(true);
    setFailure('');
    try {
      const draft = await loadListedDraft(owner, id, AbortSignal.timeout(15_000));
      if (!draft) throw new Error('Draft unavailable');
      onClose();
      onOpenDraft(draft);
    } catch (error) {
      setFailure(draftFailure(error));
      setOpening(false);
    }
  }
  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    const inField = event.target instanceof HTMLInputElement;
    if (event.key === 'Enter' && inField) {
      event.preventDefault();
      void go(results[0]);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = [...list.current?.querySelectorAll('button') ?? []];
    if (!buttons.length) return;
    event.preventDefault();
    const index = buttons.findIndex(button => button === event.target);
    if (event.key === 'ArrowDown') buttons[index + 1]?.focus();
    else if (index < 0) buttons.at(-1)?.focus();
    else if (index === 0) event.currentTarget.querySelector('input')?.focus();
    else buttons[index - 1]?.focus();
  }
  return <Dialog open onClose={onClose} title="Search" busy={opening}>
    <div className="search" onKeyDown={onKey}>
      <SearchField label="Search Vayad" value={query} onChange={value => { setQuery(value); setFailure(''); }} autoFocus
        placeholder={data || (paid && savedDrafts) ? 'Search clients, invoices, settings…' : 'Search clients and settings…'}/>
      <p className="visually-hidden" role="status">{opening ? 'Opening your invoice…' : term && state.status !== 'loading' && results.length ? results.length + (results.length === 1 ? ' result' : ' results') : ''}</p>
      {failure && <p role="alert" className="inline-error">{failure}</p>}
      <div ref={list} className="search-results" aria-busy={state.status === 'loading' || opening}>
        {state.status === 'error' && <p role="alert" className="search-note">Your clients couldn’t be searched. <button type="button" className="link-button" onClick={retry}>Try again</button></p>}
        {results.length === 0 && state.status === 'loading' && <p className="search-note">Searching…</p>}
        {results.length === 0 && state.status !== 'loading' && state.status !== 'error' &&
          <EmptyState small live title={`No results for “${typed}”`}>Try a client name, an invoice number or a setting.</EmptyState>}
        {groups.map(group => <section key={group} aria-label={group}>
          <h3 className="result-group">{group}</h3>
          <ul className="rows">{results.filter(r => r.group === group).map(r => <li key={r.key} className="row-item">
            <button type="button" className="row" disabled={opening} onClick={() => void go(r)}>
              {r.person ? <Avatar name={r.label}/> : <span className="row-icon"><Icon as={r.icon} size={17}/></span>}
              <span className="row-main"><strong dir="auto">{r.label}</strong><small>{r.detail}</small></span>
              {r.amount && <span className="row-end"><strong className="amount">{r.amount}</strong></span>}
              {r.status && <StatusChip status={r.status}/>}
            </button>
          </li>)}</ul>
        </section>)}
      </div>
    </div>
  </Dialog>;
}
