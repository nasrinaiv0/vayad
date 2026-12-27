import {useEffect, useState, type FormEvent} from 'react';
import {EmptyState, ErrorState} from '../../components/ui/primitives';
import {isObject} from '../../lib/api';
import type {Route} from '../../lib/router';
import {CURRENCIES} from '../../lib/draft';
import {PAYMENT_TERMS, type Preferences} from '../../lib/preferences';
import {workspace} from '../../utils/supabase/client';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {SaveButton} from '../../components/ui/SaveButton';

interface Defaults {
  home_currency: Preferences['homeCurrency'];
  payment_terms_days: Preferences['paymentTermsDays'];
  timezone: string;
}

interface Business extends Defaults {
  id: string;
  name: string;
  workspace_members: Array<{role: string}>;
}

const COLUMNS = 'id,name,home_currency,payment_terms_days,timezone,workspace_members!inner(role)';
const DEFAULT_COLUMNS = 'home_currency,payment_terms_days,timezone';

function isDefaults(value: unknown): value is Defaults {
  return isObject(value) && typeof value.timezone === 'string' && CURRENCIES.some(currency => currency === value.home_currency) &&
    PAYMENT_TERMS.some(days => days === value.payment_terms_days);
}

function isBusiness(value: unknown): value is Business {
  return isObject(value) && typeof value.id === 'string' && typeof value.name === 'string' &&
    Array.isArray(value.workspace_members) && isDefaults(value) &&
    value.workspace_members.every(member => isObject(member) && typeof member.role === 'string');
}

export function BusinessProfiles({userId, onSignIn, onOpen}: {userId: string | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const [rows, setRows] = useState<Business[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!workspace || !userId) return;
    const controller = new AbortController();
    setFailed(false);
    setRows(null);
    void workspace.from('workspaces').select(COLUMNS).eq('workspace_members.user_id', userId)
      .order('name').abortSignal(controller.signal).then(({data, error}) => {
        if (controller.signal.aborted) return;
        if (error || !data?.every(isBusiness)) setFailed(true);
        else setRows(data);
      });
    return () => controller.abort();
  }, [userId, attempt]);

  if (!workspace) return <p className="card panel-card">Shared workspaces aren’t available here.</p>;
  if (!userId) return <SignInPrompt title="Sign in to manage a shared workspace" onSignIn={onSignIn}>
    See the businesses you belong to and set their currency, payment terms and time zone.</SignInPrompt>;
  if (failed) return <ErrorState message="Your shared workspaces couldn’t be loaded. Nothing has changed." onRetry={() => setAttempt(n => n + 1)}/>;
  if (!rows) return <PanelSkeleton label="Loading shared workspaces" rows={3}/>;
  if (rows.length === 0) return <section className="card panel-card"><EmptyState small level={2} title="You’re not in a shared workspace"
    action={<button type="button" className="button secondary" onClick={() => onOpen({view: 'welcome'})}>Open business details</button>}>
    Your own business has its place in Business details & invoice design.</EmptyState></section>;
  return <div className="panel-stack">{rows.map(row => <BusinessDefaults key={row.id} row={row}/>)}</div>;
}

function BusinessDefaults({row}: {row: Business}) {
  const [saved, setSaved] = useState<Defaults>(row);
  const [draft, setDraft] = useState<Defaults>(row);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const role = row.workspace_members[0]?.role;
  const canWrite = role === 'owner' || role === 'admin';
  const patch: Partial<Defaults> = {};
  if (draft.home_currency !== saved.home_currency) patch.home_currency = draft.home_currency;
  if (draft.payment_terms_days !== saved.payment_terms_days) patch.payment_terms_days = draft.payment_terms_days;
  if (draft.timezone.trim() !== saved.timezone) patch.timezone = draft.timezone.trim();
  const changed = Object.keys(patch).length > 0;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!workspace || !canWrite || !changed || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {data, error} = await workspace.from('workspaces').update(patch).eq('id', row.id)
        .select(DEFAULT_COLUMNS).single();
      if (error || !isDefaults(data)) {
        setMessage(error?.code === '23514' ? 'Enter a supported time zone, such as Asia/Manila.' : 'Not saved. Check that you may change this workspace, then try again.');
        return;
      }
      setSaved(data);
      setDraft(data);
      setMessage('Workspace defaults saved.');
    } catch {
      setMessage('Not saved. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  }

  return <form className="card panel-card" onSubmit={event => void submit(event)}>
    <h2>{row.name}</h2>
    <fieldset disabled={!canWrite || busy} className="settings-fields" aria-label={`${row.name} defaults`}>
      <label className="field"><span className="field-label">Home currency</span>
        <select value={draft.home_currency} onChange={e => setDraft({...draft, home_currency: e.target.value as Defaults['home_currency']})}>
          {CURRENCIES.map(currency => <option key={currency}>{currency}</option>)}
        </select></label>
      <label className="field"><span className="field-label">Payment terms</span>
        <select value={draft.payment_terms_days} onChange={e => setDraft({...draft, payment_terms_days: Number(e.target.value) as Defaults['payment_terms_days']})}>
          {PAYMENT_TERMS.map(days => <option key={days} value={days}>{days} days</option>)}
        </select></label>
      <label className="field"><span className="field-label">Time zone</span>
        <input required value={draft.timezone} maxLength={64} placeholder="Asia/Manila" onChange={e => setDraft({...draft, timezone: e.target.value})}/></label>
    </fieldset>
    {canWrite ? <div><SaveButton label="Save defaults" changed={changed} busy={busy}/></div>
      : <p className="fine-print">Owners and admins can edit these defaults.</p>}
    <p className="fine-print">Everyone in this workspace shares these. Your own invoices and preferences stay as they are.</p>
    <p className="field-hint" role="status">{message}</p>
  </form>;
}
