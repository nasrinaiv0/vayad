import {CHECK_DAYS, sends} from './planModel';
import {OPEN, type Action, type RuleInput, type Step} from './ruleModel';

/** Ready-made flows. Each one starts from the service's own plan, so only the steps and the limit differ. */
export interface Starter { id: 'gentle' | 'standard' | 'firm' | 'deposit'; label: string; hint: string; rule: RuleInput }

function step(name: string, day: number, action: Action): Step {
  const check = CHECK_DAYS.find(d => d === day);
  return {name, schedule: {anchor: 'due_date', offset_days: day, local_time: '09:00'},
    clauses: [{when: OPEN, then: action}], otherwise: 'record_activity', ...(check ? {profile_checkpoint: check} : {})};
}

export function startersFor(template: RuleInput): readonly Starter[] {
  const plan = (name: string, steps: Step[]): RuleInput => ({...template, name, steps,
    policy: {...template.policy!, max_sends: steps.filter(sends).length}});
  const partPaid: Step = {...step('Check the deposit', -7, 'send_reminder'), clauses: [
    {when: {fact: 'payment_status', any_of: ['partially_paid']}, then: 'record_activity'}, {when: OPEN, then: 'send_reminder'}]};
  return [
    {id: 'gentle', label: 'Gentle', hint: 'Three friendly messages, and none before the due date.', rule: plan('Gentle reminders', [
      step('Due today', 0, 'send_due_notice'), step('Friendly reminder', 7, 'send_reminder'), step('Second reminder', 30, 'send_reminder')])},
    {id: 'standard', label: 'Standard', hint: 'The plan Vayad starts with. Four messages over a month.', rule: template},
    {id: 'firm', label: 'Firm', hint: 'Six messages, closer together, with a final notice on day 30.', rule: plan('Firm collection', [
      step('Courtesy reminder', -3, 'send_invoice'), step('Due today', 0, 'send_due_notice'), step('First reminder', 3, 'send_reminder'),
      step('Second reminder', 7, 'send_reminder'), step('Third reminder', 14, 'send_reminder'), step('Final notice', 30, 'send_final_notice')])},
    {id: 'deposit', label: 'Deposit first', hint: 'Starts two weeks early and checks if part was paid.', rule: plan('Deposit first', [
      step('Ask for the deposit', -14, 'send_invoice'), partPaid, step('Rest due today', 0, 'send_due_notice'),
      step('Reminder', 7, 'send_reminder'), step('Final notice', 30, 'send_final_notice')])},
  ];
}

/** Which ready-made flow a plan still is. A new name or time zone doesn't make it another flow. */
export function starterOf(rule: RuleInput, starters: readonly Starter[]): Starter | undefined {
  const shape = (value: RuleInput) => JSON.stringify([value.steps.map(s => [s.name, s.schedule.anchor, s.schedule.offset_days, s.schedule.local_time,
    s.clauses ?? [], s.otherwise, s.channel ?? 'email']), value.policy?.max_sends]);
  return starters.find(starter => shape(starter.rule) === shape(rule));
}

/** The steps of a ready-made flow. The owner's own name, time zone and other choices stay as they are. */
export function withStarter(rule: RuleInput, {rule: ready}: Starter, starters: readonly Starter[]): RuleInput {
  const own = !starters.some(starter => starter.rule.name === rule.name);
  return {...rule, name: own ? rule.name : ready.name, steps: ready.steps, policy: {...rule.policy!, max_sends: ready.policy?.max_sends ?? 5}};
}
