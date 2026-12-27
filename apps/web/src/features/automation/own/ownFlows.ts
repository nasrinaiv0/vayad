import type {Channel} from '../channels';
import {emptyScope, type Rule} from '../collection';
import type {Plan} from '../planModel';
import type {Draft} from '../planState';
import {dateLabel, OPEN, type Step} from '../ruleModel';
import type {Starter} from '../starters';

const policy: Rule['policy'] = {acknowledge_payment: false, business_days_only: false, include_owner_email: false, include_owner_phone: false,
  include_payment_link: false, max_sends: 1, min_spacing_hours: 20, missed_run_grace_hours: 24};

/** One reminder a person sends themselves. It has a day and an app. The hour is only the place it takes in the plan. */
export function ownStep(day: number, app: Channel): Step {
  const schedule = {anchor: 'due_date' as const, offset_days: day, local_time: '09:00'};
  return {name: dateLabel(schedule), schedule, clauses: [{when: OPEN, then: 'send_reminder'}], otherwise: 'record_activity', ...(app === 'email' ? {} : {channel: app})};
}
export const ownRule = (steps: Step[]): Rule =>
  ({name: 'Payment reminders', timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, policy: {...policy, max_sends: steps.length}, steps});
const flow = (days: readonly number[]) => ownRule(days.map(day => ownStep(day, 'email')));

/** The same three plans as "Start reminders" on a client's page. */
export const OWN_FLOWS: readonly Starter[] = [
  {id: 'gentle', label: 'Gentle', hint: 'Three friendly messages, and none before the due date.', rule: flow([0, 7, 30])},
  {id: 'standard', label: 'Standard', hint: 'Four messages over a month. One comes before the due date.', rule: flow([-3, 0, 7, 30])},
  {id: 'firm', label: 'Firm', hint: 'Six messages, closer together.', rule: flow([-3, 0, 3, 7, 14, 30])},
];
export const firstDraft = (): Draft => ({rule: flow([-3, 0, 7, 30]), scope: emptyScope, connection_id: null, words: [null, null, null, null]});

const daysOf = ({steps}: Pick<Rule, 'steps'>) => steps.map(({schedule}) => schedule.offset_days).join();
/** Which flow a plan still is. Another app doesn't make it another flow. */
export const flowOf = ({rule}: Plan): Starter | undefined => OWN_FLOWS.find(({rule: ready}) => daysOf(ready) === daysOf(rule));

/** The days of a ready-made flow. An app that every reminder used stays. */
export function withFlow({rule, keys}: Plan, {rule: ready}: Starter): Plan {
  const apps = new Set(rule.steps.map(({channel}) => channel ?? 'email')), [app = 'email'] = apps;
  const steps = ready.steps.map(({schedule}) => ownStep(schedule.offset_days, apps.size === 1 ? app : 'email'));
  // New numbers, so the map brings the new steps in instead of stretching the old ones into them.
  const first = Math.max(0, ...keys) + 1;
  return {rule: ownRule(steps), keys: steps.map((_, i) => first + i), words: {}};
}

export const withApp = (plan: Plan, app: Channel): Plan => ({...plan, rule: {...plan.rule, steps: plan.rule.steps.map(({schedule}) => ownStep(schedule.offset_days, app))}});
