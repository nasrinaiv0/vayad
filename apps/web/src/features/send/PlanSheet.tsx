import {useRef, useState} from 'react';
import {Plus} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Icon, Segmented} from '../../components/ui/primitives';
import {useToast} from '../../components/ui/Toast';
import {ApiError} from '../../lib/api';
import {dotted, formatDate, formatDecimal, localToday} from '../../lib/format';
import {t} from '../../lib/i18n';
import {useWorkspaceData} from '../../lib/workspace';
import {channelLabel} from '../automation/channels';
import type {Channel, Reach} from './links';
import {choicesFor, thisDevice} from './apps';
import {fromDue, inOrder, MOST_DAYS, oneMore, planProblem, READY_MADE, readyMade, type PlanDay, type ReadyMade} from './planDays';
import {PlanDayFields} from './PlanDayFields';
import {startPlan} from './plans';
import {PlanTimeline} from './PlanTimeline';
import {usePlans} from './usePlans';

export interface PlannedEstimate {id: string; number: string | null; due_date: string; currency: string; balance: string}
const nameOf = ({number}: PlannedEstimate) => number || 'Invoice';

function failure(error: unknown): string {
  if (error instanceof ApiError && (error.status === 409 || error.status === 422)) return error.message + '.';
  return 'Vayad couldn’t start these reminders. Your days are still here.';
}

/** Chooses the days, the apps and the words. Vayad gets each message ready on its day, and the person sends it. */
export function PlanSheet({owner, estimates, client, to, preferred, onClose}: {
  owner: string;
  /** The open invoices without a plan. With more than one, the person chooses. */
  estimates: readonly [PlannedEstimate, ...PlannedEstimate[]];
  client: string; to: Reach; preferred: Channel | ''; onClose: () => void;
}) {
  const toast = useToast();
  const {change} = usePlans(owner);
  const sends = (useWorkspaceData().capabilities?.message_apps ?? []).length > 0;
  const [today] = useState(localToday);
  const [device] = useState(thisDevice);
  const [estimate, setEstimate] = useState(estimates[0]);
  const start = {today, client, channel: choicesFor(to, preferred, device)[0]?.place ?? 'whatsapp'} as const;
  const [kind, setKind] = useState<ReadyMade>('standard');
  const [days, setDays] = useState<readonly PlanDay[]>(() => readyMade('standard', {...start, dueDate: estimate.due_date}));
  const [editing, setEditing] = useState<{index: number; day: PlanDay} | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  /** The same plan keeps its ID when it is tried again, so it can't start twice. */
  const tried = useRef({plan: '', id: ''});

  const show = (next: ReadyMade, one: PlannedEstimate) => { setKind(next); setEstimate(one); setDays(readyMade(next, {...start, dueDate: one.due_date})); setError(''); };
  const keep = (next: readonly PlanDay[]) => { setDays(inOrder(next)); setEditing(null); setError(''); };

  async function begin() {
    const problem = planProblem(days, today);
    if (problem) { setError(problem); return; }
    const plan = {estimate_id: estimate.id, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone, steps: days.map(day => ({...day, words: day.words.trim()}))};
    const written = JSON.stringify(plan);
    if (tried.current.plan !== written) tried.current = {plan: written, id: crypto.randomUUID()};
    setBusy(true);
    setError('');
    try {
      await change((account, signal) => startPlan(account, {id: tried.current.id, ...plan}, signal));
      onClose();
      toast(days[0]!.send_on === today ? 'Reminders planned. The first one is ready.' : `Reminders planned. The first one is ready on ${formatDate(days[0]!.send_on, 'short')}.`, 'success');
    } catch (reason) {
      setError(failure(reason));
      setBusy(false);
    }
  }

  if (editing) {
    const {index, day} = editing, others = days.filter((_, i) => i !== index), next = [...others, day];
    const added = index === days.length;
    return <Dialog open size="sm" title={added ? 'Add a reminder' : 'Change this reminder'} onClose={onClose} onBack={() => { setEditing(null); setError(''); }}
      footer={<><p role="alert" className="inline-error">{error}</p><div className="button-row stretch">
        {!added && <button type="button" className="button secondary" onClick={() => keep(others)}>Remove</button>}
        <button type="button" className="button primary" onClick={() => { const problem = planProblem(next, today); if (problem) setError(problem); else keep(next); }}>Done</button></div></>}>
      <PlanDayFields key={index} day={day} today={today} to={to} client={client} device={device} onChange={changed => { setEditing({index, day: changed}); setError(''); }}/>
    </Dialog>;
  }
  return <Dialog open size="sm" title="Start reminders" onClose={onClose} busy={busy}
    description={`${nameOf(estimate)} · ${formatDecimal(estimate.currency, estimate.balance)} · due ${formatDate(estimate.due_date)}`}
    footer={<><p role="alert" className="inline-error">{error}</p>
      <button type="button" className="button primary block" disabled={busy} onClick={() => void begin()}>{busy ? 'Starting…' : 'Start reminders'}</button></>}>
    <div className="sheet-content plan-sheet">
      {estimates.length > 1 && <label className="field"><span className="field-label">Invoice</span>
        <select value={estimate.id} onChange={event => show(kind, estimates.find(({id}) => id === event.target.value) ?? estimate)}>
          {estimates.map(one => <option key={one.id} value={one.id}>{`${nameOf(one)}, ${formatDecimal(one.currency, one.balance)}`}</option>)}</select></label>}
      <Segmented label="Ready-made plans" value={kind} options={READY_MADE} onChange={next => show(next, estimate)}/>
      <p className="field-hint plan-hint">{READY_MADE.find(({value}) => value === kind)?.hint}</p>
      <PlanTimeline label="Reminders in order" items={days.map((day, index) => ({key: day.send_on + index, dot: index + 1, title: formatDate(day.send_on),
        detail: dotted(day.send_on === today ? 'Today' : fromDue(day.send_on, estimate.due_date), channelLabel(day.channel)),
        onOpen: () => { setEditing({index, day}); setError(''); }}))}/>
      {days.length < MOST_DAYS && <button type="button" className="button secondary small plan-more" onClick={() => setEditing({index: days.length, day: oneMore(days, start)})}><Icon as={Plus} size={17}/>Add a reminder</button>}
      <p className="fine-print">{sends ? t('On each day Vayad has the message ready, and you send it. After you start, you can let Vayad send it for you. Reminders stop when nothing is left to pay.')
        : 'On each day Vayad has the message ready, and you send it yourself. Reminders stop when nothing is left to pay.'}</p>
    </div>
  </Dialog>;
}
