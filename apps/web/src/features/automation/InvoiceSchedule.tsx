import {useMemo, useState} from 'react';
import {BellRing, Repeat} from 'lucide-react';
import type {Draft} from '../../lib/draft';
import {navigate} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import type {MessagePlan} from '../send/plans';
import {usePlans} from '../send/usePlans';
import {LinkRow} from '../settings/SettingsParts';
import {firstDraft} from './own/ownFlows';
import {isActive, stateLine} from './own/ownState';
import {savedPlan} from './own/savedMap';
import {StartSheet} from './own/StartSheet';
import {recallPlan} from './planMemory';
import {workingOf} from './planState';

/** The reminders of a saved invoice, and the invoices that repeat it. The editor says when both are possible. */
export function InvoiceSchedule({draft, due, onRecurring}: {draft: Draft; due: string; templateName: string; onRecurring?: (() => void) | undefined}) {
  const {owner} = useWorkspaceData();
  if (!owner || !draft.cloud || !onRecurring) return null;
  return <Rows owner={owner} saved={draft.cloud.id} number={draft.snapshot?.draft_number ?? ''} due={due} onRecurring={onRecurring}/>;
}

/** A plan knows the first save of its invoice. The number and the due date find it after later ones. */
const isAbout = (saved: string, number: string, due: string) => (plan: MessagePlan) =>
  plan.estimate_id === saved || (number !== '' && plan.number === number && plan.due_date === due);

function Rows({owner, saved, number, due, onRecurring}: {owner: string; saved: string; number: string; due: string; onRecurring: () => void}) {
  const {plans} = usePlans(owner);
  const [starting, setStarting] = useState(false);
  const running = plans.status === 'ready' ? plans.plans.filter(isActive).find(isAbout(saved, number, due)) : undefined;
  const open = () => {
    if (!running) return setStarting(true);
    navigate(running.client ? {view: 'client', id: running.client.id} : {view: 'automation'});
  };
  return <>
    <ul className="card grouped" aria-label="After you send it">
      <LinkRow icon={BellRing} title="Reminders" sub={running ? stateLine(running) : 'Plan messages until it’s paid'} onClick={open}/>
      <LinkRow icon={Repeat} title="Recurring invoices" sub="Make this invoice again on a schedule" onClick={onRecurring}/>
    </ul>
    {starting && <Start owner={owner} saved={saved} close={() => setStarting(false)}/>}
  </>;
}

/** The person's own plan from the Automation page, for this one invoice. */
function Start({owner, saved, close}: {owner: string; saved: string; close: () => void}) {
  const [{plan}] = useState(() => recallPlan(owner)?.now ?? savedPlan(owner) ?? workingOf(firstDraft()));
  const wanted = useMemo(() => ({invoice: saved}), [saved]);
  return <StartSheet owner={owner} plan={plan} wanted={wanted} onClose={close} onOpen={navigate}/>;
}
