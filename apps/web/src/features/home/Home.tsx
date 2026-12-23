import type {CSSProperties, ReactNode} from 'react';
import {useState} from 'react';
import {CalendarClock, ChevronDown, Clock, FileText, LayoutGrid, Layers, Palette, Plus, TrendingDown, TrendingUp, Users} from 'lucide-react';
import {FoxChase} from '../../components/ui/FoxChase';
import {EmptyState, ErrorState, Icon, Kpi, PageHeader, SectionHeader} from '../../components/ui/primitives';
import {formatBasisPoints, formatInstant, formatMinor, formatToday} from '../../lib/format';
import type {Route} from '../../lib/router';
import {primaryTotals, useWorkspaceData, type DemoWorkspace} from '../../lib/workspace';
import {useCountUp} from '../../lib/motion';
import {usePreferences} from '../../lib/preferences';
import {DraftInProgress} from '../invoices/DraftInProgress';
import {InvoiceRow} from '../invoices/InvoiceRow';
import {TrendChart} from './TrendChart';
import {DraftSummary} from './DraftSummary';
import {HomeSkeleton} from '../../components/ui/Skeletons';

interface HomeProps {
  owner: string | null;
  onSignIn: () => void;
  demoActive: boolean;
  onNewInvoice: () => void;
  onOpen: (route: Route) => void;
}

// Home keeps its header to the title and one action (owner direction): the workspace is switched from
// the profile button, and sample data is marked inside the totals card instead of a separate row.
export function Home({owner, onSignIn, demoActive, onNewInvoice, onOpen}: HomeProps) {
  const {state, retry, capabilities} = useWorkspaceData();
  const personal = !!owner && !demoActive;
  const newButton = <button type="button" className="button primary" onClick={onNewInvoice}><Icon as={Plus} size={18}/>New invoice</button>;
  const resume = <DraftInProgress onOpen={() => onOpen({view: 'invoice-editor'})}/>;
  if (personal && capabilities?.personal_summary_configured === true) {
    return <section className="home">
      <PageHeader title="Home" action={newButton}/>
      {resume}
      <DraftSummary owner={owner} onSignIn={onSignIn} onSaved={() => onOpen({view: 'invoices'})}/>
      <QuickStart personal onOpen={onOpen}/>
    </section>;
  }
  if (!demoActive || state.status === 'empty') {
    return <section aria-labelledby="home-title" className="home">
      <PageHeader title="Home"/>
      {resume}
      <div className="card welcome">
        <div className="welcome-copy">
          <h2 id="home-title">Your invoices, organised</h2>
          <p>Add a client and line items, then review the totals and share a draft estimate. {personal ? 'Save drafts to your private workspace.' : 'Your draft stays on this device.'}</p>
          <div className="button-row">{newButton}
            {personal && <button type="button" className="link-button" onClick={() => onOpen({view: 'invoices'})}>Saved drafts</button>}
          </div>
        </div>
        <FoxChase moment="setup"/>
      </div>
      <QuickStart personal={personal} onOpen={onOpen}/>
    </section>;
  }
  if (state.status === 'loading') {
    return <section aria-label="Overview loading" className="home">
      <PageHeader title="Home"/>
      <HomeSkeleton/>
    </section>;
  }
  if (state.status === 'error') return <section className="home"><PageHeader title="Home"/><ErrorState message={state.message} onRetry={retry}/></section>;
  return <Overview data={state.data} newButton={newButton} resume={resume} onOpen={onOpen}/>;
}

function Overview({data, newButton, resume, onOpen}: {data: DemoWorkspace; newButton: ReactNode; resume: ReactNode; onOpen: (route: Route) => void}) {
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

/** Next steps for a new workspace, each leading somewhere the welcome card does not. */
const QUICK_START: ReadonlyArray<{icon: typeof Palette; title: string; detail: string; route: Route}> = [
  {icon: Palette, title: 'Set up your business', detail: 'Add your business details and choose a design', route: {view: 'welcome'}},
  {icon: Users, title: 'Invoice a client', detail: 'Start a draft from a saved contact', route: {view: 'clients'}},
  {icon: LayoutGrid, title: 'Explore templates', detail: 'Start an invoice with a saved design', route: {view: 'templates'}},
];

function QuickStart({personal, onOpen}: {personal: boolean; onOpen: (route: Route) => void}) {
  const shortcuts = QUICK_START.filter(item => personal || item.route.view !== 'clients');
  return <section className="quick-start" aria-labelledby="quick-start-title">
    <h2 id="quick-start-title" className="block-title">{personal ? 'Shortcuts' : 'Get started'}</h2>
    <ul className="card grouped quick-start-list">{shortcuts.map((item, i) => <li key={item.title} style={{'--i': i} as CSSProperties}>
      <button type="button" className="quick-start-row" onClick={() => onOpen(item.route)}>
        <span className="quick-start-icon"><Icon as={item.icon} size={20}/></span>
        <span className="row-main"><strong>{item.title}</strong><small>{item.detail}</small></span>
      </button>
    </li>)}</ul>
  </section>;
}
