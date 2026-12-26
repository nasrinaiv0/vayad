import {useCallback, useState} from 'react';
import {useToast} from '../../../components/ui/Toast';
import {localToday} from '../../../lib/format';
import {changePlan, planProblem, startPlan, type MessagePlan} from '../../send/plans';
import {usePlans} from '../../send/usePlans';

/** Only a plan that sent nothing yet can come back exactly as it was. */
export const canReturn = (plan: MessagePlan) => plan.steps.every(({status, send_on}) => status === 'planned' && send_on >= localToday());

/** Pause, continue and remove for the reminders that are on, one at a time. */
export function useRunning(owner: string | null) {
  const {plans, change, reload} = usePlans(owner);
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const [removed, setRemoved] = useState<{id: number; plan: MessagePlan}>();
  const closeNote = useCallback(() => setRemoved(undefined), []);

  async function run(plan: MessagePlan, action: () => Promise<void>, failure: string): Promise<boolean> {
    if (busy) return false;
    setBusy(plan.id);
    try { await action(); return true; } catch (error) { toast(planProblem(error, failure), 'error'); return false; } finally { setBusy(''); }
  }
  const tell = (plan: string, action: 'pause' | 'continue' | 'remove') => change((account, signal) => changePlan(account, plan, action, signal));
  async function pause(plan: MessagePlan) {
    if (await run(plan, () => tell(plan.id, 'pause'), 'Vayad couldn’t pause these reminders. Try again.')) toast('Reminders paused');
  }
  async function resume(plan: MessagePlan) {
    if (await run(plan, () => tell(plan.id, 'continue'), 'Vayad couldn’t continue these reminders. Try again.')) toast('Reminders are on again');
  }
  async function remove(plan: MessagePlan) {
    if (!await run(plan, () => tell(plan.id, 'remove'), 'Vayad couldn’t remove these reminders. Try again.')) return;
    if (canReturn(plan)) setRemoved({id: Date.now(), plan});
    else toast('Reminders removed');
  }
  /** The service has deleted it, so the same days start again as a new plan. */
  async function bringBack() {
    if (!removed) return;
    const {plan} = removed, id = crypto.randomUUID();
    if (await run(plan, async () => {
      // Not before: while another change is on its way nothing happens here, and the note stays for the next tap.
      closeNote();
      await change((account, signal) => startPlan(account, {id, estimate_id: plan.estimate_id, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        steps: plan.steps.map(({send_on, channel, words}) => ({send_on, channel, words}))}, signal));
      if (plan.state === 'paused') await tell(id, 'pause');
    }, 'Vayad couldn’t bring these reminders back. Start them again.')) toast('Reminders are back');
  }
  const note = removed && {id: removed.id, text: 'Reminders removed', undo: true};
  return {plans, busy, note, closeNote, pause, resume, remove, bringBack, reload};
}
