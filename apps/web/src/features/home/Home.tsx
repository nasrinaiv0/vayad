import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import type {CSSProperties, ReactNode} from 'react';
import {useState} from 'react';
import {CalendarClock, ChevronDown, ChevronRight, Clock, FileText, LayoutGrid, Layers, Palette, Plus, ScanLine, TrendingDown, TrendingUp, Users} from 'lucide-react';
import {Aries} from '../../Aries';
import {EmptyState, ErrorState, FictionalLabel, Icon, Kpi, PageHeader, SectionHeader} from '../../components/ui/primitives';
import {formatBasisPoints, formatInstant, formatMinor, formatToday} from '../../lib/format';
import type {Route} from '../../lib/router';
import {primaryTotals, useWorkspaceData, type DemoWorkspace} from '../../lib/workspace';
import {useCountUp} from '../../lib/motion';
import {usePreferences} from '../../lib/preferences';
import {InvoiceRow} from '../invoices/InvoiceRow';
import {TrendChart} from './TrendChart';
import {HomeSkeleton} from '../../components/ui/Skeletons';

interface HomeProps {
  demoActive: boolean;
  workspaceLabel: string;
  onSwitchWorkspace: () => void;
  onNewInvoice: () => void;
  onOpen: (route: Route) => void;
  onAsk: () => void;
}

export function Home({demoActive, workspaceLabel, onSwitchWorkspace, onNewInvoice, onOpen, onAsk}: HomeProps) {
  const switcher = <button type="button" className="workspace-switch" onClick={onSwitchWorkspace} aria-haspopup="dialog">{workspaceLabel}<Icon as={ChevronDown} size={16}/></button>;
  const {state, retry} = useWorkspaceData();
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  if (!demoActive || state.status === 'empty') {
    return <section aria-labelledby="home-title" className="home">
      <PageHeader title="Home" subtitle={switcher}/>
      <div className="card welcome">
        <div className="welcome-copy">
          <h2 id="home-title">Your invoices, organised</h2>
          <p>Draft an itemised invoice, check server-calculated totals and keep clients in one private workspace. Issued invoices and payments will appear here once issuance is enabled.</p>
          <div className="button-row">{newButton}<button type="button" className="button secondary" onClick={onAsk}><Icon as={AriesGlyph} size={18}/>Ask the assistant</button></div>
        </div>
        <Aries/>
      </div>
      <QuickStart onOpen={onOpen}/>
    </section>;
  }
  if (state.status === 'loading') {
    return <section aria-label="Overview loading" className="home">
      <PageHeader title="Home" subtitle={switcher}/>
      <HomeSkeleton/>
    </section>;
  }
  if (state.status === 'error') return <section className="home"><PageHeader title="Home" subtitle={switcher}/><ErrorState message={state.message} onRetry={retry}/></section>;
  return <Overview data={state.data} switcher={switcher} newButton={newButton} onNewInvoice={onNewInvoice} onOpen={onOpen}/>;
}

function Overview({data, switcher, newButton, onNewInvoice, onOpen}: {data: DemoWorkspace; switcher: ReactNode; newButton: ReactNode; onNewInvoice: () => void; onOpen: (route: Route) => void}) {
  const totals = primaryTotals(data);
  const [period, setPeriod] = useState<'all' | '30d'>('all');
  const [preferences] = usePreferences();
  const collected = useCountUp(totals ? (period === 'all' ? totals.collected_minor : totals.collected_30d_minor) : 0);
  const recent = data.invoices.filter(i => i.lifecycle !== 'void').slice(0, 6);
  const overdue = data.invoices.filter(i => i.status === 'overdue');
  const upcoming = preferences.paymentReminders ? data.upcoming.slice(0, 4) : [];
  if (!totals) return <EmptyState title="No issued invoices yet">Issued invoices will appear here.</EmptyState>;
  const currency = totals.currency;
  const trend = totals.trend_bp;
  return <section aria-labelledby="overview-title" className="home">
    <PageHeader title="Home" subtitle={switcher} meta={<FictionalLabel/>} action={<span className="wide-only">{newButton}</span>}/>
    <p className="visually-hidden">As of {formatToday(data.as_of, data.timezone)}</p>
    <h2 id="overview-title" className="visually-hidden">Workspace summary</h2>
    <div className="home-grid">
      <article className="card total" aria-label="Total collected">
        <div className="total-head">
          <span className="kpi-label">Total collected</span>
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
        <Kpi icon={FileText} label="Invoiced" value={formatMinor(currency, totals.invoiced_minor, {cents: true})}/>
        <Kpi icon={Layers} label="Outstanding" value={formatMinor(currency, totals.outstanding_minor, {cents: true})} tone="warning"/>
        <Kpi icon={Clock} label="Overdue" value={formatMinor(currency, totals.overdue_minor, {cents: true})} tone="danger"/>
        <Kpi icon={Users} label="Active clients" value={data.active_clients.toString()}/>
      </div>
      <div className="home-actions narrow-only">
        <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>
        <button type="button" className="button secondary" disabled aria-describedby="scan-note"><Icon as={ScanLine} size={18}/>Scan document<span className="soon">Soon</span></button>
        <span id="scan-note" className="visually-hidden">Document scanning isn't available yet.</span>
      </div>
      <section className="card list-card recent" aria-labelledby="recent-title">
        <SectionHeader id="recent-title" title="Recent invoices" action={<button type="button" className="link-button" onClick={() => onOpen({view: 'invoices'})}>View all</button>}/>
        <ul className="rows">{recent.map((invoice, index) => <InvoiceRow key={invoice.id} invoice={invoice} showDate onOpen={() => onOpen({view: 'invoice', id: invoice.id})} extra={index >= 3}/>)}</ul>
      </section>
      {preferences.inAppAlerts && <section className="card list-card upcoming" aria-labelledby="upcoming-title">
        <SectionHeader id="upcoming-title" title="Upcoming" subtitle="Attention and automation"/>
        <ul className="plain-list">
          {overdue.length > 0 && <li><button type="button" className="row" onClick={() => onOpen({view: 'invoices'})}>
            <span className="row-icon ghost"><Icon as={Clock} size={18}/></span>
            <span className="row-main"><strong>Overdue invoices</strong><small>Review {overdue.length} outstanding {overdue.length === 1 ? 'payment' : 'payments'}</small></span>
          </button></li>}
          {upcoming.map(item => <li key={item.invoice_number + item.local}>
            <button type="button" className="row" onClick={() => onOpen({view: 'invoice', id: item.invoice_id})}>
              <span className="row-icon ghost"><Icon as={CalendarClock} size={18}/></span>
              <span className="row-main"><strong>{item.step}</strong><small>{item.invoice_number} · {item.client_name} · {formatInstant(item.local, data.timezone)}</small></span>
            </button>
          </li>)}
          {upcoming.length === 0 && overdue.length === 0 && <li className="muted-note">Nothing needs attention.</li>}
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

/** Next steps for a new workspace, each leading somewhere the welcome card does not. */
const QUICK_START: ReadonlyArray<{icon: typeof Palette; title: string; detail: string; route: Route}> = [
  {icon: Palette, title: 'Choose your invoice design', detail: 'A premium design made for your brand', route: {view: 'welcome'}},
  {icon: Users, title: 'Add your clients', detail: 'Reuse their details on every invoice', route: {view: 'clients'}},
  {icon: LayoutGrid, title: 'Explore templates', detail: 'Layouts for every kind of business', route: {view: 'templates'}},
];

function QuickStart({onOpen}: {onOpen: (route: Route) => void}) {
  return <section className="quick-start" aria-labelledby="quick-start-title">
    <h2 id="quick-start-title" className="block-title">Get started</h2>
    <ul className="card grouped quick-start-list">{QUICK_START.map((item, i) => <li key={item.title} style={{'--i': i} as CSSProperties}>
      <button type="button" className="quick-start-row" onClick={() => onOpen(item.route)}>
        <span className="quick-start-icon"><Icon as={item.icon} size={20}/></span>
        <span className="row-main"><strong>{item.title}</strong><small>{item.detail}</small></span>
        <Icon as={ChevronRight} size={18}/>
      </button>
    </li>)}</ul>
  </section>;
}
