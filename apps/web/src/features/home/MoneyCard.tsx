import {ChevronDown} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {Bone, LoadingRegion} from '../../components/ui/Skeletons';
import {formatDecimal} from '../../lib/format';
import type {Route} from '../../lib/router';
import type {Money, Owed, Period} from './useMoney';
import './money-card.css';

const PERIODS: ReadonlyArray<{value: Period; label: string}> = [
  {value: '7d', label: 'Last 7 days'}, {value: '30d', label: 'Last 30 days'}, {value: '90d', label: 'Last 90 days'},
];
const invoices = (count: number) => count === 1 ? '1 invoice' : `${count} invoices`;

/** What is still to come, what is late and what was invoiced. Each open amount leads to its invoices. */
export function MoneyCard({period, money, onPeriod, onOpen, onSignIn}: {
  period: Period; money: Money; onPeriod: (period: Period) => void; onOpen: (route: Route) => void; onSignIn: () => void;
}) {
  const {owed, invoiced, retry} = money;
  const failed = [owed.status, invoiced.status].find(status => status !== 'ready' && status !== 'loading');
  return <section className="card money-card" aria-labelledby="money-title">
    <h2 id="money-title">Your money</h2>
    {owed.status === 'loading' && <Waiting label="Loading what is due"/>}
    {owed.status === 'ready' && <Open rows={owed.data.money} onOpen={onOpen}/>}
    <div className="money-row">
      <div className="money-what"><h3>Invoiced</h3>
        <label className="period"><span className="visually-hidden">Invoiced in</span>
          <select value={period} onChange={event => {
            const next = PERIODS.find(({value}) => value === event.target.value);
            if (next) onPeriod(next.value);
          }}>{PERIODS.map(({value, label}) => <option key={value} value={value}>{label}</option>)}</select><Icon as={ChevronDown} size={15}/>
        </label></div>
      <div className="money-amounts" aria-live="polite">
        {invoiced.status === 'loading' && <Waiting label="Loading what you invoiced"/>}
        {invoiced.status === 'ready' && (invoiced.data.currencies.length === 0 ? <p className="muted-note">Nothing in this period.</p>
          : invoiced.data.currencies.map(({currency, provisional_total: total, complete_count: count, legacy_count: older}) => <p key={currency}>
            {total !== null && <><strong dir="ltr">{formatDecimal(currency, total)}</strong> <span className="muted-note">{invoices(count)}</span></>}
            {older > 0 && <span className="muted-note">{older === 1 ? `1 older invoice in ${currency} has no total` : `${older} older invoices in ${currency} have no total`}</span>}
          </p>))}
      </div>
    </div>
    {failed && <div role="alert" className="money-problem">
      <p>{failed === 'auth' ? 'Sign in again to see your money.' : failed === 'limit' ? 'That is more than Vayad can add up at once. Choose a shorter period.' : 'Some amounts couldn’t be loaded.'}</p>
      {failed === 'auth' && <button type="button" className="link-button" onClick={onSignIn}>Sign in again</button>}
      {failed !== 'limit' && <button type="button" className="link-button" onClick={retry}>Try again</button>}
    </div>}
  </section>;
}

function Open({rows, onOpen}: {rows: readonly Owed[]; onOpen: (route: Route) => void}) {
  const open = rows.flatMap(({currency, due, overdue, due_count, overdue_count}) => [
    ...(overdue_count ? [{key: currency + ' overdue', filter: 'overdue' as const, label: 'Overdue', amount: formatDecimal(currency, overdue), count: overdue_count}] : []),
    ...(due_count ? [{key: currency + ' due', filter: 'due' as const, label: 'Due', amount: formatDecimal(currency, due), count: due_count}] : []),
  ]);
  if (!open.length) return <p className="money-clear">Nothing is due right now.</p>;
  return <ul>{open.map(({key, filter, label, amount, count}) => <li key={key}>
    <button type="button" className="money-row" data-late={filter === 'overdue' || undefined} onClick={() => onOpen({view: 'invoices', filter})}>
      <span className="money-what"><span>{label}</span> <small>{invoices(count)}</small></span> <strong dir="ltr">{amount}</strong>
    </button>
  </li>)}</ul>;
}

const Waiting = ({label}: {label: string}) => <LoadingRegion label={label} className="money-wait"><Bone w="7rem" h={20} r={8}/></LoadingRegion>;
