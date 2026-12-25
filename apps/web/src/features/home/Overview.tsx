import {useState, type ReactNode} from 'react';
import {CalendarClock, ChevronDown, Clock, FileText, Layers, TrendingDown, TrendingUp, Users} from 'lucide-react';
import {EmptyState, Icon, Kpi, PageHeader, SectionHeader} from '../../components/ui/primitives';
import {formatBasisPoints, formatInstant, formatMinor, formatToday} from '../../lib/format';
import {useCountUp} from '../../lib/motion';
import {usePreferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {primaryTotals, type DemoWorkspace} from '../../lib/workspace';
import {InvoiceRow} from '../invoices/InvoiceRow';
import {TrendChart} from './TrendChart';

/** The sample workspace at a glance. Its figures come from the demo engine, never from an account. */
export function Overview({data, newButton, resume, onOpen}: {data: DemoWorkspace; newButton: ReactNode; resume: ReactNode; onOpen: (route: Route) => void}) {
  const totals = primaryTotals(data);
  const [period, setPeriod] = useState<'all' | '30d'>('all');
  const [preferences] = usePreferences();
  const collected = useCountUp(totals ? (period === 'all' ? totals.collected_minor : totals.collected_30d_minor) : 0);
  const recent = data.invoices.filter(i => i.lifecycle !== 'void').slice(0, 6);
  const overdue = data.invoices.filter(i => i.lifecycle === 'issued' && i.overdue);
  const upcoming = preferences.paymentReminders ? data.upcoming.slice(0, 4) : [];
  if (!totals) return <EmptyState level={1} title="No issued invoices yet">Issued invoices will appear here.</EmptyState>;
  const currency = totals.currency;
  const trend = totals.trend_bp;
  return <section aria-labelledby="overview-title" className="home">
    <PageHeader title="Home" action={newButton}/>
    <p className="visually-hidden">As of {formatToday(data.as_of, data.timezone)}</p>
    <h2 id="overview-title" className="visually-hidden">Workspace summary</h2>
    {resume}
    <div className="home-grid">
      <article className="card total" aria-label="Total collected">
        <div className="total-head">
          <span className="kpi-label">Total collected <span className="sample-tag" title="Values come from the demo engine with fictional clients">Sample<span className="visually-hidden"> · fictional sample data</span></span></span>
          <label className="period"><span className="visually-hidden">Period</span>
            <select value={period} onChange={e => setPeriod(e.target.value === '30d' ? '30d' : 'all')}>
              <option value="all">All time</option><option value="30d">Last 30 days</option>
            </select><Icon as={ChevronDown} size={15}/></label>
        </div>
        <strong className="total-value" aria-live="off">{formatMinor(currency, collected, {cents: true})}</strong>
        <span className={'trend-note ' + (trend !== null && trend > 0 ? 'tone-positive' : 'tone-muted')}>
          {trend === null ? 'No collections in the previous 30 days' : <><Icon as={trend >= 0 ? TrendingUp : TrendingDown} size={15}/>{formatBasisPoints(trend)} vs. previous 30 days</>}
        </span>
        <TrendChart series={totals.series} currency={currency}/>
      </article>
      <div className="kpis">
        <Kpi icon={FileText} label="Invoiced" onClick={() => onOpen({view: 'invoices', filter: 'issued'})} value={formatMinor(currency, totals.invoiced_minor, {cents: true})}/>
        <Kpi icon={Layers} label="Outstanding" onClick={() => onOpen({view: 'invoices', filter: 'outstanding'})} value={formatMinor(currency, totals.outstanding_minor, {cents: true})} tone="warning"/>
        <Kpi icon={Clock} label="Overdue" onClick={() => onOpen({view: 'invoices', filter: 'overdue'})} value={formatMinor(currency, totals.overdue_minor, {cents: true})} tone="danger"/>
        <Kpi icon={Users} label="Active clients" onClick={() => onOpen({view: 'clients'})} value={data.active_clients.toString()}/>
      </div>
      <section className="card list-card recent" aria-labelledby="recent-title">
        <SectionHeader id="recent-title" title="Recent invoices" action={<button type="button" className="link-button" onClick={() => onOpen({view: 'invoices'})}>View all</button>}/>
        <ul className="rows">{recent.map((invoice, index) => <InvoiceRow key={invoice.id} invoice={invoice} showDate onOpen={() => onOpen({view: 'invoice', id: invoice.id})} extra={index >= 3}/>)}</ul>
      </section>
      {preferences.inAppAlerts && <section className="card list-card upcoming" aria-labelledby="upcoming-title">
        <SectionHeader id="upcoming-title" title="Follow-ups" action={<button type="button" className="link-button" onClick={() => onOpen({view: 'automation'})}>Reminders</button>}/>
        <ul className="plain-list">
          {preferences.overdueAlerts && overdue.length > 0 && <li><button type="button" className="row" onClick={() => onOpen({view: 'invoices', filter: 'overdue'})}>
            <span className="row-icon ghost"><Icon as={Clock} size={18}/></span>
            <span className="row-main"><strong>Overdue invoices</strong><small>Review {overdue.length} outstanding {overdue.length === 1 ? 'payment' : 'payments'}</small></span>
          </button></li>}
          {upcoming.map(item => <li key={item.invoice_number + item.local}>
            <button type="button" className="row" onClick={() => onOpen({view: 'invoice', id: item.invoice_id})}>
              <span className="row-icon ghost"><Icon as={CalendarClock} size={18}/></span>
              <span className="row-main"><strong>{item.step}</strong><small>{item.invoice_number} · {item.client_name} · {formatInstant(item.local, data.timezone)}</small></span>
            </button>
          </li>)}
          {upcoming.length === 0 && !(preferences.overdueAlerts && overdue.length > 0) && <li className="muted-note">Nothing needs attention.</li>}
        </ul>
      </section>}
      <section className="card receivables wide-only-block" aria-labelledby="receivables-title">
        <h2 id="receivables-title">Receivables at a glance</h2>
        <dl>
          <div><dt>Due in 7 days</dt><dd className="tone-warning">{formatMinor(currency, totals.due_soon_minor)}</dd></div>
          <div><dt>Overdue</dt><dd className="tone-danger">{formatMinor(currency, totals.overdue_minor)}</dd></div>
          <div><dt>Collection rate</dt><dd className="tone-positive">{(totals.collection_rate_bp / 100).toFixed(1)}%</dd></div>
          <div><dt>Average days to pay</dt><dd>{data.avg_days_to_pay === null ? '—' : data.avg_days_to_pay + ' days'}</dd></div>
        </dl>
      </section>
    </div>
  </section>;
}
