import {useEffect, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {ApiError, isInt, isObject} from '../../lib/api';
import {formatDecimal} from '../../lib/format';
import {currencyDigits, isDraftCurrency} from '../../lib/markets';
import {personalRequest} from '../../lib/personalRecords';
import type {components, operations} from '../../schema';
import './draft-summary.css';

type Summary = components['schemas']['PersonalSummary'];
type Period = NonNullable<NonNullable<operations['getPersonalSummary']['parameters']['query']>['period']>;
type State = {status: 'loading' | 'unavailable' | 'limit' | 'auth'} | {status: 'ready'; summary: Summary};

function isSummary(value: unknown): value is Summary {
  if (!isObject(value) || !Array.isArray(value.currencies) ||
      !isInt(value.personal_client_count) || value.personal_client_count < 0 || value.personal_client_count > 10000 ||
      typeof value.starts_at !== 'string' || typeof value.as_of !== 'string' ||
      !(Date.parse(value.starts_at) < Date.parse(value.as_of))) return false;
  const seen = new Set<string>();
  let count = 0;
  for (const row of value.currencies) {
    if (!isObject(row) || !isDraftCurrency(row.currency) || seen.has(row.currency) ||
        !isInt(row.complete_count) || row.complete_count < 0 ||
        !isInt(row.legacy_count) || row.legacy_count < 0 || row.complete_count + row.legacy_count === 0) return false;
    seen.add(row.currency);
    count += row.complete_count + row.legacy_count;
    if (count > 2000) return false;
    const total = row.provisional_total;
    if (row.complete_count === 0) {
      if (total !== null) return false;
    } else if (typeof total !== 'string' || !/^(0|[1-9]\d{0,15})(\.\d{1,4})?$/.test(total) ||
        (total.split('.')[1]?.length ?? 0) !== currencyDigits(row.currency)) return false;
  }
  return true;
}

interface SummaryProps {
  owner: string;
  onSignIn: () => void;
  onSaved: () => void;
}

export function DraftSummary({owner, onSignIn, onSaved}: SummaryProps) {
  const [period, setPeriod] = useState<Period>('30d');
  return <section className="card draft-summary" aria-labelledby="home-title">
    <div className="total-head">
      <h2 id="home-title">Provisional draft totals</h2>
      <label className="period">
        <span className="visually-hidden">Draft period</span>
        <select value={period} onChange={event => {
          const next = event.target.value;
          if (next === '7d' || next === '30d' || next === '90d') setPeriod(next);
        }}>
          <option value="7d">Last 7 days</option>
          <option value="30d">Last 30 days</option>
          <option value="90d">Last 90 days</option>
        </select><Icon as={ChevronDown} size={15}/>
      </label>
    </div>
    {/* Remount the private results immediately on owner or period changes. */}
    <SummaryResults key={owner + period} owner={owner} period={period} onSignIn={onSignIn}/>
    <button type="button" className="link-button" onClick={onSaved}>Saved drafts</button>
  </section>;
}

function SummaryResults({owner, period, onSignIn}: {owner: string; period: Period; onSignIn: () => void}) {
  const [state, setState] = useState<State>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const {signal} = controller;
    void personalRequest(owner, '/api/v1/personal/summary?period=' + period, 'GET', isSummary, signal)
      .then(summary => { if (!signal.aborted) setState({status: 'ready', summary}); })
      .catch((error: unknown) => {
        if (signal.aborted) return;
        const code = error instanceof ApiError ? error.status : 0;
        setState({status: code === 401 || code === 403 ? 'auth' : code === 422 ? 'limit' : 'unavailable'});
      });
    return () => controller.abort();
  }, [owner, period, attempt]);

  if (state.status === 'loading') return <p role="status" className="muted-note">Loading draft totals…</p>;
  if (state.status !== 'ready') return <div role="alert">
    <p>{state.status === 'auth' ? 'Sign in again to see private draft totals.' :
      state.status === 'limit' ? 'This summary exceeds the limit. A shorter period can reduce the draft count. The client limit applies to the whole account.' :
      'Draft totals are unavailable right now.'}</p>
    {state.status === 'auth' && <button type="button" className="link-button" onClick={onSignIn}>Sign in again</button>}
    {state.status !== 'limit' && <button type="button" className="link-button" onClick={() => {
      setState({status: 'loading'});
      setAttempt(n => n + 1);
    }}>Try again</button>}
  </div>;

  const {currencies, personal_client_count: clients} = state.summary;
  return <div aria-live="polite">
    {currencies.length === 0 ? <p>No saved drafts in this period.</p> :
      <dl>{currencies.map(({currency, provisional_total: total, complete_count: complete, legacy_count: older}) =>
        <div key={currency}>
          <dt>{currency}</dt>
          <dd>
            <strong dir="ltr">{total === null ? 'No total' : formatDecimal(currency, total)}</strong>
            <span className="muted-note">
              {complete > 0 && <>{complete} {complete === 1 ? 'draft' : 'drafts'}</>}
              {complete > 0 && older > 0 && ' · '}
              {older > 0 && <>{older} older {older === 1 ? 'draft' : 'drafts'} excluded</>}
            </span>
          </dd>
        </div>)}</dl>}
    <p className="muted-note">{clients} {clients === 1 ? 'client' : 'clients'} across your account</p>
  </div>;
}
