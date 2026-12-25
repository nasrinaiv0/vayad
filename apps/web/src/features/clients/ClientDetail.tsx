import {useState} from 'react';
import {BadgeCheck, CircleDot, FileText, Mail, Plus, ShieldQuestionMark, Wallet} from 'lucide-react';
import {Avatar, EmptyState, ErrorState, FictionalLabel, Icon, Kpi, Segmented, StatusChip, type IconType} from '../../components/ui/primitives';
import {formatDate, formatInstant, formatMinor, activityText} from '../../lib/format';
import {backLabel, goBack, type Route} from '../../lib/router';
import {BackButton} from '../../components/ui/PageBar';
import {useWorkspaceData, type DemoClient, type DemoWorkspace} from '../../lib/workspace';
import {MonthAxis, TrendChart} from '../home/TrendChart';
import {InvoiceRow} from '../invoices/InvoiceRow';
import {DetailSkeleton} from '../../components/ui/Skeletons';
import './clients.css';

const CERTAINTY: Record<string, string> = {
  verified: 'Verified', provider_reported: 'Provider reported', owner_recorded: 'Recorded by owner', observed: 'Observed', unverified: 'Unverified',
};

function activityIcon(kind: string): IconType {
  if (kind.startsWith('payment')) return Wallet;
  if (kind.startsWith('email')) return Mail;
  if (kind.endsWith('unverified') || kind.includes('proof')) return ShieldQuestionMark;
  if (kind.startsWith('automation')) return CircleDot;
  return BadgeCheck;
}

type ClientActions = {onOpen: (route: Route) => void; onInvoiceClient: (name: string) => void};

export function ClientSummary({client, currency, compact = false, onOpen, onInvoiceClient}: ClientActions & {client: DemoClient; currency: string; compact?: boolean}) {
  return <div className="client-summary">
    <div className="client-hero">
      <Avatar name={client.name} size="lg"/>
      <div>
        {compact ? <h2>{client.name}</h2> : <h1>{client.name}</h1>}
        <p>Business customer · Since {formatDate(client.since)}{compact ? '' : ' · '}{!compact && <FictionalLabel/>}</p>
        <p className={client.outstanding_minor > 0 ? 'tone-warning' : 'tone-positive'}>{client.outstanding_minor > 0 ? 'Balance outstanding' : 'Active customer · settled'}</p>
      </div>
    </div>
    <div className="client-actions">
      {compact
        ? <button type="button" className="button secondary small" onClick={() => onOpen({view: 'client', id: client.id})}>Open client</button>
        : <BackButton label={backLabel({view: 'clients'})} onClick={() => goBack({view: 'clients'})}/>}
      <button type="button" className="button primary small" aria-label={'New invoice for ' + client.name} onClick={() => onInvoiceClient(client.name)}>
        <Icon as={Plus} size={16}/>New invoice
      </button>
    </div>
    <div className="kpis">
      <Kpi label="Total invoiced" value={formatMinor(currency, client.invoiced_minor)}/>
      <Kpi label="Total collected" value={formatMinor(currency, client.collected_minor)} tone="positive"/>
      <Kpi label="Outstanding" value={formatMinor(currency, client.outstanding_minor)} tone={client.outstanding_minor > 0 ? 'warning' : 'default'}/>
      <Kpi label="Average payment time" value={client.avg_days_to_pay === null ? '—' : client.avg_days_to_pay + ' days'}/>
    </div>
    <div className="history">
      <div className="section-header"><h3>Collection history</h3><span className="muted-note">Last 6 months</span></div>
      <TrendChart series={client.series} currency={currency}/>
      <MonthAxis series={client.series}/>
    </div>
  </div>;
}

type Tab = 'overview' | 'invoices' | 'payments' | 'activity';

export function ClientDetail({id, demoActive, onOpen, onInvoiceClient}: ClientActions & {id: string; demoActive: boolean}) {
  const {state, retry} = useWorkspaceData();
  const [tab, setTab] = useState<Tab>('overview');
  if (demoActive && state.status === 'loading') return <DetailSkeleton label="Loading client"/>;
  if (demoActive && state.status === 'error') return <ErrorState message={state.message} onRetry={retry}/>;
  const client = demoActive && state.status === 'ready' ? state.data.clients.find(c => c.id === id) : undefined;
  if (state.status !== 'ready' || !client) {
    return <EmptyState level={1} title="Client not found" action={<button type="button" className="button secondary" onClick={() => onOpen({view: 'clients'})}>Back to clients</button>}>
      This client may belong to another workspace.
    </EmptyState>;
  }
  const currency = state.data.totals[0]?.currency ?? 'PHP';
  return <section className="client-detail" aria-label={client.name}>
    <div className="detail-grid">
      <ClientSummary client={client} currency={currency} onOpen={onOpen} onInvoiceClient={onInvoiceClient}/>
      <div className="detail-side">
        <Segmented label="Client sections" value={tab} onChange={setTab} options={[
          {value: 'overview', label: 'Overview'}, {value: 'invoices', label: 'Invoices'}, {value: 'payments', label: 'Payments'}, {value: 'activity', label: 'Activity'}]}/>
        <div className="card tab-panel" role="region" aria-label={tab[0]!.toUpperCase() + tab.slice(1)}>
          <ClientTab tab={tab} client={client} data={state.data} currency={currency} onOpen={onOpen}/>
        </div>
      </div>
    </div>
  </section>;
}

function ClientTab({tab, client, data, currency, onOpen}: {tab: Tab; client: DemoClient; data: DemoWorkspace; currency: string; onOpen: (route: Route) => void}) {
  const invoices = data.invoices.filter(i => i.client_id === client.id);
  const activity = tab === 'payments' ? client.activity.filter(a => a.kind.startsWith('payment')) : client.activity;
  if (tab === 'invoices') {
    return invoices.length ? <ul className="rows">{invoices.map(i => <InvoiceRow key={i.id} invoice={i} onOpen={() => onOpen({view: 'invoice', id: i.id})}/>)}</ul>
      : <EmptyState small title="No invoices yet"/>;
  }
  if (tab === 'overview') {
    const open = invoices.filter(i => i.outstanding_minor > 0);
    return <>
      <h3 className="block-title">Open balances</h3>
      {open.length ? <ul className="rows">{open.map(i => <li key={i.id} className="row-item"><button type="button" className="row" onClick={() => onOpen({view: 'invoice', id: i.id})}>
        <span className="row-main"><strong>{i.number}</strong><small>Due {formatDate(i.due_date)}{i.next_send_local ? ' · Next reminder ' + formatInstant(i.next_send_local, data.timezone) : ''}</small></span>
        <span className="row-end"><strong className="amount">{formatMinor(currency, i.outstanding_minor)}</strong><StatusChip status={i.status}/></span>
      </button></li>)}</ul> : <p className="muted-note">No outstanding balance.</p>}
      <h3 className="block-title">Recent activity</h3>
      <Timeline items={activity.slice(0, 4)} timezone={data.timezone}/>
    </>;
  }
  return activity.length ? <Timeline items={activity} timezone={data.timezone}/> : <EmptyState small title={tab === 'payments' ? 'No payments recorded' : 'No activity yet'}/>;
}

function Timeline({items, timezone}: {items: DemoClient['activity']; timezone: string}) {
  return <ol className="timeline">{items.map((item, i) => <li key={i} className={'certainty-' + item.certainty}>
    <span className="timeline-dot"><Icon as={activityIcon(item.kind)} size={16}/></span>
    <span className="timeline-body">
      <strong>{activityText(item.summary)}</strong>
      <small>{item.invoice_number ? item.invoice_number + ' · ' : ''}{formatInstant(item.at, timezone)} · <span className="certainty">{CERTAINTY[item.certainty] ?? item.certainty}</span></small>
    </span>
  </li>)}</ol>;
}
