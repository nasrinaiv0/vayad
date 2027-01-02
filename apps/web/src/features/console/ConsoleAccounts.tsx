import {useState} from 'react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, EmptyState, SearchField, Segmented} from '../../components/ui/primitives';
import {formatDate} from '../../lib/format';
import {canChangeAccess, hasAccess, type Account, type ConsoleData, type Term} from './consoleData';
import type {Save} from './useConsole';

const day = (value: string | null) => value ? formatDate(value) : 'Never';
const nameOf = (account: Account) => account.email ?? 'No email address';

export function ConsoleAccounts({accounts, search, onSearch, busy, save}: {
  accounts: ConsoleData['accounts']; search: string; onSearch: (value: string) => void; busy: boolean; save: Save;
}) {
  const [chosen, setChosen] = useState<Account | null>(null);
  return <section className="panel-stack" aria-label="Accounts">
    <h2>Subscriptions</h2>
    {accounts.premium !== undefined && <p className="field-hint">{accounts.premium} active Premium · {accounts.expiring} expire within 7 days</p>}
    <SearchField label="Search accounts" value={search} onChange={onSearch} placeholder="Search by email"/>
    {accounts.rows.length ? <ul className="card grouped">{accounts.rows.map(account => <li key={account.id} className="grouped-row-wrap">
      <button type="button" className="grouped-row" onClick={() => setChosen(account)}>
        <span className="grouped-label"><span className="console-email">{nameOf(account)}</span>
          <small>{hasAccess(account) ? 'Premium until ' + day(account.until) : account.ended ? 'Access ended' : account.started && Date.parse(account.started)>Date.now() ? 'Starts '+day(account.started) : account.until ? 'Expired '+day(account.until) : 'No Premium access'}</small></span>
        {account.owner && <Badge>Owner</Badge>}
      </button></li>)}</ul>
      : <EmptyState title={search ? 'No matching account' : 'No accounts yet'}>{search ? 'Check the spelling, or search part of the address.' : 'People appear here after they sign in.'}</EmptyState>}
    <p className="fine-print">{accounts.rows.length < accounts.total ? `Showing ${accounts.rows.length} of ${accounts.total} accounts. ` : ''}Invoices and clients are private and never shown here.</p>
    <Dialog open={chosen !== null} onClose={() => setChosen(null)} busy={busy} size="sm" title={chosen ? nameOf(chosen) : ''}>
      {chosen && <AccessForm key={chosen.id} account={chosen} busy={busy} onSave={async term => {
        const done = term === 'end' ? 'Premium access ended.' : `Premium access added for ${nameOf(chosen)}.`;
        await save({type: 'access', account: chosen, term}, done);
        setChosen(null);
      }}/>}
    </Dialog>
  </section>;
}

function AccessForm({account, busy, onSave}: {account: Account; busy: boolean; onSave: (term: Term) => Promise<void>}) {
  const active = hasAccess(account);
  const [term, setTerm] = useState<Term>('month');
  const options: {value: Term; label: string}[] = [{value: 'month', label: 'Add a month'}, {value: 'year', label: 'Add a year'}];
  if (active) options.push({value: 'end', label: 'End access'});
  const length = term === 'year' ? 'One year' : 'One month';
  return <div className="panel-stack">
    <dl className="facts">
      <div><dt>Premium</dt><dd>{active ? 'Until ' + day(account.until) : 'No access'}</dd></div>
      {account.plan && <div><dt>Plan</dt><dd>{account.plan==='annual'?'Annual':'Monthly'}</dd></div>}
      {account.started && <div><dt>Started</dt><dd>{day(account.started)}</dd></div>}
      {account.ended && <div><dt>Ended</dt><dd>{day(account.ended)}</dd></div>}
      <div><dt>Joined</dt><dd>{day(account.joined)}</dd></div>
      <div><dt>Last sign-in</dt><dd>{day(account.last_seen)}</dd></div>
    </dl>
    {account.source==='external' ? <p>Managed outside Vayad. Verify the purchase with the original billing provider. Changes here cannot cancel a renewal or issue a refund.</p>
      : !canChangeAccess(account) ? <p>Check the subscription source before changing access. Close this account and refresh the console.</p>
      : <>
    <p className="field-hint">Complimentary access across all devices. Store billing stays unchanged.</p>
    <Segmented label="Change access" value={term} onChange={setTerm} options={options} disabled={busy}/>
    <p className="fine-print">{term === 'end' ? 'Premium features stop straight away. Their saved work is kept and comes back if you add access again.'
      : `${length} free, counted from ${active ? day(account.until) : 'today'}. They aren’t charged.`}</p>
    <button type="button" className={'button ' + (term === 'end' ? 'danger' : 'primary')} disabled={busy} onClick={() => void onSave(term)}>
      {busy ? 'Saving…' : term === 'end' ? 'End access' : 'Add access'}</button></>}
  </div>;
}
