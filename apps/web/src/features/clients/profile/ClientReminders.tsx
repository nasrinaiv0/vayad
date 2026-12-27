import {useCallback, useState} from 'react';
import {Dialog} from '../../../components/ui/Dialog';
import {ErrorState, SectionHeader} from '../../../components/ui/primitives';
import {LoadingRegion, RowsSkeleton} from '../../../components/ui/Skeletons';
import {useToast} from '../../../components/ui/Toast';
import {localToday} from '../../../lib/format';
import type {Route} from '../../../lib/router';
import {useWorkspaceData} from '../../../lib/workspace';
import {UndoNote} from '../../automation/UndoNote';
import {SendForMe} from '../../channels/SendForMe';
import {PlanCard} from '../../send/PlanCard';
import {changePlan, planProblem, startPlan, type MessagePlan} from '../../send/plans';
import {readyMessages} from '../../send/ready';
import {PlanSheet, type PlannedEstimate} from '../../send/PlanSheet';
import {ReadyList} from '../../send/ReadyList';
import {usePlans} from '../../send/usePlans';
import type {ClientCard} from '../contacts';
import type {ClientProfile} from './clientProfile';

const OPEN: ReadonlySet<string> = new Set(['due', 'partly_paid', 'overdue']);
/** Only an untouched plan can come back exactly as it was. */
const canReturn = (plan: MessagePlan) => plan.steps.every(step => step.status === 'planned' && step.send_on >= localToday());

/** The reminders of one client: what is ready now, the plans, and a new one for what is still open. */
export function ClientReminders({owner, client, profile, onOpen, onSettings}: {
  owner: string; client: ClientCard; profile: ClientProfile; onOpen: (route: Route) => void; onSettings: () => void;
}) {
  const {plans, change, reload} = usePlans(owner);
  const sends = (useWorkspaceData().capabilities?.message_apps ?? []).length > 0;
  const toast = useToast();
  const [planning, setPlanning] = useState(false);
  const [asking, setAsking] = useState<MessagePlan | null>(null);
  const [busy, setBusy] = useState('');
  const [removed, setRemoved] = useState<{id: number; plan: MessagePlan} | null>(null);
  const closeNote = useCallback(() => setRemoved(null), []);

  const list = plans.status === 'ready' ? plans.plans.filter(plan => plan.client?.id === client.id) : [];
  const planned = new Set(list.filter(plan => plan.state !== 'finished').map(plan => plan.estimate_id));
  const [first, ...others]: PlannedEstimate[] = profile.estimates.filter(estimate => OPEN.has(estimate.state) && !planned.has(estimate.root_id));

  async function run(plan: MessagePlan, action: () => Promise<void>, failure: string) {
    if (busy) return false;
    setBusy(plan.id);
    try { await action(); return true; } catch (error) { toast(planProblem(error, failure), 'error'); return false; } finally { setBusy(''); }
  }
  async function switchTo(plan: MessagePlan, action: 'pause' | 'continue') {
    const done = await run(plan, () => change((account, signal) => changePlan(account, plan.id, action, signal)), 'Vayad couldn’t change these reminders. Try again.');
    if (done) toast(action === 'pause' ? 'Reminders paused' : 'Reminders are on again');
  }
  async function remove(plan: MessagePlan) {
    const done = await run(plan, () => change((account, signal) => changePlan(account, plan.id, 'remove', signal)), 'Vayad couldn’t remove these reminders. Try again.');
    setAsking(null);
    if (done && canReturn(plan)) setRemoved({id: Date.now(), plan});
    else if (done) toast('Reminders removed');
  }
  /** The service has deleted it, so the same days start again as a new plan. */
  async function bringBack(plan: MessagePlan) {
    if (await run(plan, async () => {
      closeNote();
      const id = crypto.randomUUID();
      await change((account, signal) => startPlan(account, {id, estimate_id: plan.estimate_id, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        steps: plan.steps.map(({send_on, channel, words}) => ({send_on, channel, words}))}, signal));
      if (plan.state === 'paused') await change((account, signal) => changePlan(account, id, 'pause', signal));
    }, 'Vayad couldn’t bring these reminders back. Start them again.')) toast('Reminders are back');
  }

  const ready = readyMessages(list, localToday());
  const nothing = !first && !list.length;
  return <>
    {ready.length > 0 && <section className="card list-card" aria-labelledby="client-ready"><SectionHeader id="client-ready" title="Ready to send"/>
      <ReadyList owner={owner} ready={ready} onOpen={onOpen} named={false}/></section>}
    {!nothing && <section className="card list-card" aria-labelledby="client-plans">
      <SectionHeader id="client-plans" title="Reminders" action={plans.status === 'ready' && first && !client.opted_out && list.length > 0 &&
        <button type="button" className="link-button" onClick={() => setPlanning(true)}>Start reminders</button>}/>
      {plans.status === 'loading' ? <LoadingRegion label="Loading reminders"><RowsSkeleton rows={1} end={false}/></LoadingRegion>
        : plans.status === 'error' ? <ErrorState message="The reminders could not be loaded." onRetry={() => void reload().catch(() => { /* the card says so */ })}/>
        : client.opted_out ? <div className="plan-start"><p>{`${client.name} doesn’t want reminders, so Vayad prepares none.`}</p>
          <button type="button" className="button secondary" onClick={onSettings}>Client settings</button></div>
        : !list.length ? <div className="plan-start"><p>Choose the days. Vayad gets each message ready, and you send it yourself.</p>
          <button type="button" className="button secondary" onClick={() => setPlanning(true)}>Start reminders</button></div> : null}
      {list.map(plan => <PlanCard key={plan.id} plan={plan} busy={busy === plan.id} onPause={() => void switchTo(plan, 'pause')} onContinue={() => void switchTo(plan, 'continue')}
        onRemove={() => canReturn(plan) ? void remove(plan) : setAsking(plan)}>
        {sends && <SendForMe owner={owner} plan={plan} onChanged={() => void reload().catch(() => { /* the card says so */ })}/>}</PlanCard>)}
    </section>}
    <UndoNote note={removed ? {id: removed.id, text: 'Reminders removed', undo: true} : undefined} close={closeNote} onUndo={() => { if (removed) void bringBack(removed.plan); }}/>
    {planning && first && <PlanSheet owner={owner} estimates={[first, ...others]} client={client.name} to={client} preferred={client.channel} onClose={() => setPlanning(false)}/>}
    {asking && <Dialog open size="sm" title="Remove these reminders?" busy={busy !== ''} onClose={() => setAsking(null)}
      description="The days that are left and what you marked as sent are deleted. You can’t undo this."
      footer={<div className="button-row stretch"><button type="button" className="button secondary" data-autofocus disabled={busy !== ''} onClick={() => setAsking(null)}>Keep them</button>
        <button type="button" className="button danger" disabled={busy !== ''} onClick={() => void remove(asking)}>Remove</button></div>}><></></Dialog>}
  </>;
}
