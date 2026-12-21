import {requiresSubscription,useSubscription} from '../../lib/entitlement';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {useRef, useState, type KeyboardEvent} from 'react';
import {Clock, FilePen, FileText, Layers, LayoutGrid, Plus, Settings, Users} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, StatusChip, type IconType} from '../../components/ui/primitives';
import {formatMinor} from '../../lib/format';
import type {Route} from '../../lib/router';
import {useWorkspaceData, type DemoWorkspace} from '../../lib/workspace';
import {availableLocally, SETTINGS} from '../settings/settingsCatalog';

interface Result { key: string; group: string; label: string; detail: string; icon: IconType; route: Route; status?: DemoWorkspace['invoices'][number]['status'] }

const ACTIONS: readonly Result[] = [
  {key: 'a-new', group: 'Actions', label: 'New invoice', detail: 'Open invoice editor', icon: Plus, route: {view: 'invoice-editor'}},
  {key: 'a-list', group: 'Actions', label: 'View invoices', detail: 'Drafts and documents', icon: FileText, route: {view: 'invoices'}},
  {key: 'a-templates', group: 'Actions', label: 'Browse invoice templates', detail: 'Templates', icon: LayoutGrid, route: {view: 'templates'}},
  {key: 'a-clients', group: 'Actions', label: 'Find a client', detail: 'Clients', icon: Users, route: {view: 'clients'}},
  {key: 'a-reminders', group: 'Actions', label: 'Automated reminders', detail: 'Payment reminders and follow-ups', icon: AriesGlyph, route: {view: 'automation'}},
  {key: 'a-help', group: 'Actions', label: 'Help Center', detail: 'Answers and support', icon: FileText, route: {view: 'help'}},
];

const BALANCES: readonly Result[] = [
  {key: 'a-overdue', group: 'Actions', label: 'Overdue invoices', detail: 'Review late payments', icon: Clock, route: {view: 'invoices', filter: 'overdue'}},
  {key: 'a-outstanding', group: 'Actions', label: 'Outstanding invoices', detail: 'Unpaid and partly paid balances', icon: Layers, route: {view: 'invoices', filter: 'outstanding'}},
];

export function SearchDialog({open, onClose, data, onOpen, dirty, onNewInvoice}: {dirty: boolean; onNewInvoice: () => void; open: boolean; onClose: () => void; data: DemoWorkspace | null; onOpen: (route: Route) => void}) {
  const paid = useSubscription();
  const {local} = useWorkspaceData();
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const term = query.trim().toLocaleLowerCase();
  const match = (...values: string[]) => !term || values.some(v => v.toLocaleLowerCase().includes(term));
  const actions: Result[] = [
    ...(dirty ? [{key: 'a-resume', group: 'Actions', label: 'Continue your draft', detail: 'Resume editing', icon: FilePen, route: {view: 'invoice-editor'} as const}] : []),
    ...ACTIONS.filter(a=>paid || !['a-reminders','a-help'].includes(a.key)), ...(data ? BALANCES : []),
  ];
  const results: Result[] = [
    ...actions.filter(a => match(a.label, a.detail, a.key === 'a-reminders' ? 'schedule rules if else follow up due date automation' : '')),
    ...(term && data ? data.invoices.filter(i => match(i.number, i.client_name, formatMinor(i.currency, i.total_minor))).slice(0, 6).map((i): Result => ({
      key: 'i-' + i.id, group: 'Invoices · fictional', label: i.number + ' · ' + i.client_name, detail: formatMinor(i.currency, i.total_minor), icon: FileText,
      route: {view: 'invoice', id: i.id}, status: i.status})) : []),
    ...(term && data ? data.clients.filter(c => match(c.name, c.email)).slice(0, 5).map((c): Result => ({
      key: 'c-' + c.id, group: 'Clients · fictional', label: c.name, detail: c.invoice_count + ' invoices', icon: Users, route: {view: 'client', id: c.id}})) : []),
    ...(term ? SETTINGS.flatMap(s => s.rows.flatMap((r): Result[] => r.kind.type === 'panel' && (!local || availableLocally(r.kind.panel)) && (paid || !requiresSubscription(r.kind.panel)) && r.kind.panel !== 'automation' && match(r.label, r.keywords ?? '') ? [{
      key: 's-' + r.id, group: 'Settings', label: r.label, detail: s.title, icon: Settings, route: {view: 'settings', section: r.kind.panel}}] : [])).slice(0, 5) : []),
  ];
  const groups = Array.from(new Set(results.map(r => r.group)));
  function go(result: Result | undefined) {
    if (!result) return;
    onClose();
    if (result.key === 'a-new') onNewInvoice();
    else onOpen(result.route);
  }
  function onKey(event: KeyboardEvent<HTMLElement>) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Enter' && event.target === input.current) {
      event.preventDefault();
      go(results[0]);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    const buttons = list.current?.querySelectorAll('button');
    if (!buttons?.length) return;
    event.preventDefault();
    const index = Array.from(buttons).findIndex(button => button === event.target);
    if (event.key === 'ArrowDown') buttons[index + 1]?.focus();
    else if (index < 0) buttons[buttons.length - 1]?.focus();
    else if (index === 0) input.current?.focus();
    else buttons[index - 1]?.focus();
  }
  return <Dialog open={open} onClose={() => { setQuery(''); onClose(); }} title="Search" size="md">
    <label className="search-field large">
      <span className="visually-hidden">Search Vayad</span>
      <input ref={input} type="search" data-autofocus value={query} onChange={e => setQuery(e.target.value)} onKeyDown={onKey} placeholder="Search invoices, clients, settings…" autoComplete="off"/>
    </label>
    <div ref={list} onKeyDown={onKey} className="search-results" aria-live="polite">
      {results.length === 0 && <p className="muted-note" role="status">No results for “{query}”.</p>}
      {groups.map(group => <section key={group} aria-label={group}>
        <h3 className="result-group">{group}</h3>
        <ul className="rows">{results.filter(r => r.group === group).map(r => <li key={r.key} className="row-item">
          <button type="button" className="row" onClick={() => go(r)}>
            <span className="row-icon"><Icon as={r.icon} size={17}/></span>
            <span className="row-main"><strong>{r.label}</strong><small>{r.detail}</small></span>
            {r.status && <StatusChip status={r.status}/>}
          </button>
        </li>)}</ul>
      </section>)}
    </div>
  </Dialog>;
}
