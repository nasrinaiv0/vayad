import type {CSSProperties} from 'react';
import {formatDecimal} from '../../../lib/format';
import {usePreferences} from '../../../lib/preferences';
import type {ClientProfile} from './clientProfile';

/** Collected, due and overdue. Currencies are never added together. */
export function ClientMoney({money}: {money: ClientProfile['money']}) {
  const [{homeCurrency}] = usePreferences();
  const rows = money.length ? money : [{currency: homeCurrency, collected: '0', due: '0', overdue: '0'}];
  return <section className="client-money" aria-label="Money summary">
    {rows.map(row => {
      const parts = [['Collected', row.collected, 'positive'], ['Due', row.due, 'warning'], ['Overdue', row.overdue, 'danger']] as const;
      return <dl key={row.currency} className="card">{parts.map(([label, value, tone]) => {
        const shown = formatDecimal(row.currency, value);
        return <div key={label}><dt><span className={'money-dot tone-' + tone} aria-hidden="true"/>{label}</dt>
          <dd className={Number(value) > 0 ? 'tone-' + tone : undefined} style={{'--chars': shown.length} as CSSProperties}>{shown}</dd></div>;
      })}</dl>;
    })}
    <p className="fine-print">From your saved estimates and the payments you record here.</p>
  </section>;
}
