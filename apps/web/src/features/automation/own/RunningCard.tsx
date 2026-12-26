import {useState} from 'react';
import {Ellipsis, Pause, Play, Trash, UserRound} from 'lucide-react';
import {Dialog} from '../../../components/ui/Dialog';
import {MenuButton} from '../../../components/ui/MenuButton';
import {ErrorState, Icon, SectionHeader} from '../../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../../components/ui/Skeletons';
import {formatDate, formatDecimal, localToday} from '../../../lib/format';
import type {MessagePlan} from '../../send/plans';
import {channelLabel} from '../channels';
import {UndoNote} from '../UndoNote';
import {canReturn, type useRunning} from './useRunning';

const FIRST = 4;
const nextOf = (plan: MessagePlan) => plan.steps.find(({position}) => position === plan.ready) ?? plan.steps.find(({status}) => status === 'planned');
/** What is ready comes first, then what is next. Paused reminders have no next day. */
const orderOf = (plan: MessagePlan) => plan.state === 'paused' ? '3' : plan.ready === null ? '2' + (nextOf(plan)?.send_on ?? '') : '1';

function stateLine(plan: MessagePlan): string {
  const next = nextOf(plan);
  if (plan.state === 'paused' || !next) return 'Paused';
  const app = channelLabel(next.channel);
  if (plan.ready !== null) return `Ready to send · ${app}`;
  return `${next.send_on === localToday() ? 'Today' : `Next on ${formatDate(next.send_on, 'short')}`} · ${app}`;
}

function Row({plan, busy, act, onInvoice, onClient, onRemove}: {
  plan: MessagePlan; busy: boolean; act: ReturnType<typeof useRunning>; onInvoice: () => void; onClient: (id: string) => void; onRemove: () => void;
}) {
  const {client, state} = plan, name = client?.name || 'No client', number = plan.number || 'Invoice';
  return <li className="running-row" aria-busy={busy}>
    <button type="button" className="running-open" onClick={onInvoice}><span className="row-main"><strong dir="auto">{name}</strong>
      <small>{number} · {formatDecimal(plan.currency, plan.balance)}</small>
      <small className="running-state" data-state={state === 'paused' ? 'paused' : plan.ready === null ? 'on' : 'ready'}>{stateLine(plan)}</small></span></button>
    <MenuButton label={`More for ${name}, ${number}`} icon={Ellipsis} className="ready-menu" items={[
      state === 'paused' ? {label: 'Continue', icon: Play, act: () => act.resume(plan)} : {label: 'Pause', icon: Pause, act: () => act.pause(plan)},
      ...(client ? [{label: 'Open client', icon: UserRound, act: () => onClient(client.id)}] : []),
      {label: 'Remove', icon: Trash, danger: true, act: onRemove}]}/>
  </li>;
}

/** Every invoice with reminders: what comes next, with which app, and how to stop it. */
export function RunningCard({running, opening, canChange, onInvoice, onClient, onUse}: {
  running: ReturnType<typeof useRunning>; opening: string; canChange: boolean; onInvoice: (plan: MessagePlan) => void; onClient: (id: string) => void; onUse: () => void;
}) {
  const {plans, busy, note, closeNote, remove, bringBack, reload} = running;
  const [all, setAll] = useState(false);
  const [asking, setAsking] = useState<MessagePlan>();
  const list = plans.status !== 'ready' ? [] : plans.plans.filter(({state}) => state === 'running' || state === 'paused').sort((a, b) => orderOf(a).localeCompare(orderOf(b)));
  const undo = <UndoNote note={note} onUndo={bringBack} close={closeNote}/>;
  if (plans.status === 'off' || (plans.status === 'ready' && !list.length)) return undo;
  return <section className="card list-card running-card" aria-labelledby="own-running">
    <SectionHeader id="own-running" title="Running reminders"/>
    {plans.status === 'loading' && <LoadingRegion label="Loading your reminders"><RowsSkeleton rows={2} end={false}/></LoadingRegion>}
    {plans.status === 'error' && <ErrorState message="Your reminders couldn’t be loaded." onRetry={() => void reload().catch(() => { /* the card says so */ })}/>}
    {list.length > 0 && <>
      <ul className="running-list">{list.slice(0, all ? undefined : FIRST).map(plan => <Row key={plan.id} plan={plan} busy={busy === plan.id || opening === plan.id} act={running}
        onInvoice={() => onInvoice(plan)} onClient={onClient} onRemove={() => canReturn(plan) ? void remove(plan) : setAsking(plan)}/>)}</ul>
      {list.length > FIRST && <button type="button" className="link-button" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${list.length}`}</button>}
      <div className="running-foot"><p>Changing the map doesn’t change these reminders.</p>
        {canChange && <button type="button" className="button secondary small" onClick={onUse}>Use for running reminders</button>}</div>
    </>}
    {undo}
    {asking && <Dialog open size="sm" title="Remove these reminders?" busy={busy !== ''} onClose={() => setAsking(undefined)}
      description="The days that are left and what you marked as sent are deleted. You can’t undo this."
      footer={<div className="button-row stretch"><button type="button" className="button secondary" data-autofocus disabled={busy !== ''} onClick={() => setAsking(undefined)}>Keep them</button>
        <button type="button" className="button danger" disabled={busy !== ''} onClick={() => void remove(asking).then(() => setAsking(undefined))}>Remove</button></div>}><></></Dialog>}
  </section>;
}
