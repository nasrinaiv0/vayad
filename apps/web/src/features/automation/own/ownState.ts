import type {Plans} from '../../send/usePlans';

export interface PlanStatus {badge: string; tone: 'positive' | 'warning' | 'neutral'}
/** Whether reminders run, in the words of the badge. While that isn't known, it says nothing. */
export function planState(plans: Plans): PlanStatus {
  if (plans.status === 'loading' || plans.status === 'error') return {badge: '', tone: 'neutral'};
  const all = plans.status === 'ready' ? plans.plans : [], running = all.filter(({state}) => state === 'running').length;
  if (running) return {badge: running === 1 ? 'On for 1 invoice' : `On for ${running} invoices`, tone: 'positive'};
  return all.some(({state}) => state === 'paused') ? {badge: 'Paused', tone: 'warning'} : {badge: 'Off', tone: 'neutral'};
}
