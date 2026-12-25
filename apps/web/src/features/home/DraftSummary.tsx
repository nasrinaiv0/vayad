import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {Bone, LoadingRegion} from '../../components/ui/Skeletons';
import {formatDecimal} from '../../lib/format';
import type {Period, TotalsState} from './useDraftTotals';
import './draft-summary.css';

const PERIODS: ReadonlyArray<{value: Period; label: string}> = [
  {value: '7d', label: 'Last 7 days'}, {value: '30d', label: 'Last 30 days'}, {value: '90d', label: 'Last 90 days'},
];

export function DraftSummary({period, totals, onPeriod, onRetry, onSignIn}: {
  period: Period; totals: TotalsState; onPeriod: (period: Period) => void; onRetry: () => void; onSignIn: () => void;
}) {
  return <section className="card draft-summary" aria-labelledby="totals-title">
    <div className="total-head">
      <h2 id="totals-title">Draft totals</h2>
      <label className="period">
        <span className="visually-hidden">Draft period</span>
        <select value={period} onChange={event => {
          const next = PERIODS.find(({value}) => value === event.target.value);
          if (next) onPeriod(next.value);
        }}>{PERIODS.map(({value, label}) => <option key={value} value={value}>{label}</option>)}</select><Icon as={ChevronDown} size={15}/>
      </label>
    </div>
    <SummaryResults totals={totals} onRetry={onRetry} onSignIn={onSignIn}/>
  </section>;
}

function SummaryResults({totals, onRetry, onSignIn}: {totals: TotalsState; onRetry: () => void; onSignIn: () => void}) {
  if (totals.status === 'loading') return <LoadingRegion label="Loading draft totals" className="summary-wait"><Bone w="58%" h={22} r={8}/><Bone w="40%" h={12}/></LoadingRegion>;
  if (totals.status !== 'ready') return <div role="alert">
    <p>{totals.status === 'auth' ? 'Sign in again to see private draft totals.' :
      totals.status === 'limit' ? 'This summary exceeds the limit. A shorter period can reduce the draft count. The client limit applies to the whole account.' :
      'Draft totals are unavailable right now.'}</p>
    {totals.status === 'auth' && <button type="button" className="link-button" onClick={onSignIn}>Sign in again</button>}
    {totals.status !== 'limit' && <button type="button" className="link-button" onClick={onRetry}>Try again</button>}
  </div>;

  const {currencies, personal_client_count: clients} = totals.summary;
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
