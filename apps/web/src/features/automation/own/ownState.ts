import {dotted, formatDate, localToday} from '../../../lib/format';
import type {MessagePlan} from '../../send/plans';
import type {Plans} from '../../send/usePlans';
import {channelLabel} from '../channels';

export interface PlanStatus {badge: string; tone: 'positive' | 'warning' | 'neutral'}
/** Whether reminders run, in the words of the badge. While that isn't known, it says nothing. */
export function planState(plans: Plans): PlanStatus {
  if (plans.status === 'loading' || plans.status === 'error') return {badge: '', tone: 'neutral'};
  const all = plans.status === 'ready' ? plans.plans : [], running = all.filter(({state}) => state === 'running').length;
  if (running) return {badge: running === 1 ? 'On for 1 invoice' : `On for ${running} invoices`, tone: 'positive'};
  return all.some(({state}) => state === 'paused') ? {badge: 'Paused', tone: 'warning'} : {badge: 'Off', tone: 'neutral'};
}

export const isActive = ({state}: Pick<MessagePlan, 'state'>) => state === 'running' || state === 'paused';
export const nextOf = (plan: MessagePlan) => plan.steps.find(({position}) => position === plan.ready) ?? plan.steps.find(({status}) => status === 'planned');

/** What happens next with one plan: when, and with which app. */
export function stateLine(plan: MessagePlan): string {
  const next = nextOf(plan);
  if (plan.state === 'paused' || !next) return 'Paused';
  const app = channelLabel(next.channel);
  if (plan.ready !== null) return dotted('Ready to send', app);
  return dotted(next.send_on === localToday() ? 'Today' : `Next on ${formatDate(next.send_on, 'short')}`, app);
}
