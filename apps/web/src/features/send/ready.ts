import {localToday} from '../../lib/format';
import type {MessagePlan, PlannedMessage} from './plans';

export interface Ready {plan: MessagePlan; step: PlannedMessage}
const person = (plan: MessagePlan) => plan.client?.id ?? plan.id;

/**
 * The messages to send now, one for each client. Someone with two open estimates gets the oldest one first,
 * and the other waits until tomorrow: nobody gets two reminders on one day.
 */
export function readyMessages(plans: readonly MessagePlan[], today: string): readonly Ready[] {
  const served = new Set(plans.filter(plan => plan.steps.some(step => step.status === 'sent' && step.settled_at !== null &&
    localToday(new Date(step.settled_at)) === today)).map(person));
  const first = new Map<string, Ready>();
  for (const plan of plans) {
    const step = plan.steps.find(({position}) => position === plan.ready), key = person(plan);
    if (!step || served.has(key)) continue;
    const other = first.get(key);
    if (!other || plan.due_date < other.plan.due_date) first.set(key, {plan, step});
  }
  return [...first.values()].sort((a, b) => a.plan.due_date.localeCompare(b.plan.due_date));
}
