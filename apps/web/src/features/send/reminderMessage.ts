import {invoiceName} from '../../lib/invoiceName';
import {paymentText, type ProfileState} from '../../lib/profile';
import type {Reach} from './links';
import type {MessagePlan} from './plans';
import type {Facts} from './WriteStep';

const NOBODY: Reach = {email: '', phone: '', messenger: '', instagram: '', telegram: ''};
export const reachOf = ({client}: MessagePlan): Reach => client ?? NOBODY;
export const labelOf = ({number}: MessagePlan) => number || 'Invoice';

/** What Vayad adds to a reminder: today's balance, and how this business is paid. Null until the business is known. */
export function reminderFacts(plan: MessagePlan, state: ProfileState): Facts | null {
  if (state.status !== 'ready') return null;
  const {profile} = state, payment = profile ? paymentText(profile, true) : '';
  return {business: profile?.name ?? '', label: labelOf(plan), currency: plan.currency, balance: plan.balance, dueDate: plan.due_date,
    payments: payment ? [{name: '', details: payment, code: null}] : []};
}
export const reminderSubject = (plan: MessagePlan, business: string) => {
  const name = invoiceName(labelOf(plan));
  return business ? `${name} from ${business}` : name;
};
