import {ANSWERED, checkCount, dateLabel, OPEN, remainingChecks, RULE_LIMITS, sameCondition,
  type Action, type Clause, type RuleInput, type Step} from './ruleModel';

/**
 * Every change a person can make to a plan, as plain functions. The service checks the result again
 * and has the last word; these rules only keep a new step from landing somewhere it can't stay.
 */
export interface Plan {
  rule: RuleInput;
  /** One number for each step, kept while it moves, so the map can show where it went. */
  keys: readonly number[];
  /**
   * What the person wrote for a step, by its number. Only a person's own plan has this. Its steps are reminders the
   * person sends with one tap, so it holds nothing that only the service could do.
   */
  words?: Readonly<Record<number, string>>;
}
export type StepKind = 'reminder' | 'wait' | 'condition' | 'tell' | 'review' | 'stop';
export type Change = {plan: Plan; key?: number; note?: string} | {problem: string};
interface Row { key: number; step: Step }

const DAY = 24 * 60;
const HOUR = 60;
const MAX_MESSAGES = 10;
const WEEKLY_MESSAGES = 3;
const SAFE_HOURS = {start: 9 * HOUR, end: 20 * HOUR};
export const CHECK_DAYS = [7, 30] as const;

const minutes = (clock: string) => Number(clock.slice(0, 2)) * HOUR + Number(clock.slice(3, 5));
const at = ({schedule}: Step) => schedule.offset_days * DAY + minutes(schedule.local_time);
const fromDue = (step: Step) => step.schedule.anchor === 'due_date';
export const isMessage = (action: Action) => action.startsWith('send_');
export const sends = (step: Step) => isMessage(step.otherwise) || !!step.clauses?.some(c => isMessage(c.then));
export const messageCount = (rule: RuleInput) => rule.steps.filter(sends).length;
/** The day 7 and day 30 checks fill the client's page. This one does nothing else. */
export const isQuietCheck = (step: Step) => step.profile_checkpoint != null && !step.clauses?.length && step.otherwise === 'record_activity';

export const planOf = (rule: RuleInput): Plan => ({rule, keys: rule.steps.map((_, i) => i + 1)});
const rows = (plan: Plan): Row[] => plan.rule.steps.map((step, i) => ({step, key: plan.keys[i]!}));
const nextKey = (plan: Plan) => Math.max(0, ...plan.keys) + 1;
const spacing = (rule: RuleInput) => Math.max(20, rule.policy?.min_spacing_hours ?? 20) * HOUR;

/** Steps in date order, each check on its day, and room in the message limit for a message just added. */
function settle(plan: Plan, changed: Row[], note?: string): Change {
  const ordered = changed.every(row => fromDue(row.step)) ? [...changed].sort((a, b) => at(a.step) - at(b.step)) : changed;
  if (plan.words) return settleOwn(plan, ordered);
  let key = Math.max(nextKey(plan), ...changed.map(row => row.key + 1));
  const kept: Row[] = ordered.map(({key: own, step: {profile_checkpoint: _, ...step}}) => ({key: own, step}));
  const notes = note ? [note] : [];
  for (const day of CHECK_DAYS) {
    const held = kept.find(row => fromDue(row.step) && row.step.schedule.offset_days === day);
    if (held) { held.step = {...held.step, profile_checkpoint: day}; continue; }
    const index = kept.findIndex(row => fromDue(row.step) && row.step.schedule.offset_days > day);
    const place = index < 0 ? kept.length : index;
    kept.splice(place, 0, {key: key++, step: quietCheck(day, kept[place - 1]?.step, kept[place]?.step, spacing(plan.rule))});
    notes.push(`The day ${day} check stays, because the client’s page shows it. It sends nothing.`);
  }
  if (kept.length > RULE_LIMITS.steps) return {problem: fullPlan};
  const steps = kept.map(row => row.step);
  const before = messageCount(plan.rule), now = steps.filter(sends).length;
  const limit = plan.rule.policy?.max_sends ?? 5;
  // A new message is meant to go out. A limit the owner set lower than the plan stays as it is.
  const policy = now > before && limit >= before ? {policy: {...plan.rule.policy!, max_sends: Math.min(MAX_MESSAGES, Math.max(limit, now))}} : {};
  return {plan: {rule: {...plan.rule, ...policy, steps}, keys: kept.map(row => row.key)}, ...(notes.length ? {note: notes.join(' ')} : {})};
}

/** A person's own plan: reminders only, one a day at most, each named after its day. */
function settleOwn(plan: Plan, list: Row[]): Change {
  if (!list.length) return {problem: 'Keep at least one reminder.'};
  if (new Set(list.map(({step}) => step.schedule.offset_days)).size !== list.length) return {problem: 'There is already a reminder on this day. Choose another day.'};
  if (crowded(list.map(({step}) => at(step)))) return {problem: 'A client gets at most 3 messages in 7 days. Choose another day.'};
  const steps = list.map(({step}): Step => ({...step, name: dateLabel(step.schedule)}));
  return {plan: {...plan, rule: {...plan.rule, steps, policy: {...plan.rule.policy!, max_sends: steps.length}}, keys: list.map(({key}) => key)}};
}

const fullPlan = `A plan can have up to ${RULE_LIMITS.steps} steps. Remove one to make room.`;
const clock = (value: number) => String(Math.floor(value / HOUR)).padStart(2, '0') + ':' + String(value % HOUR).padStart(2, '0');

function quietCheck(day: 7 | 30, before: Step | undefined, after: Step | undefined, gap: number): Step {
  const fits = (time: number) => (!before || !fromDue(before) || day * DAY + time - at(before) >= gap) &&
    (!after || !fromDue(after) || at(after) - day * DAY - time >= gap);
  const time = [9 * HOUR, ...Array.from({length: 24}, (_, hour) => hour * HOUR)].find(fits) ?? 9 * HOUR;
  return {name: `Day ${day} check`, clauses: [], otherwise: 'record_activity', profile_checkpoint: day,
    schedule: {anchor: 'due_date', offset_days: day, local_time: clock(time)}};
}

/** The day a new step gets between its neighbours, or nothing when no day keeps the distance clients are promised. */
function freeDay(steps: Step[], place: number, message: boolean, gap: number): Step['schedule'] | undefined {
  const before = steps.slice(0, place).filter(fromDue).at(-1), after = steps.slice(place).find(fromDue);
  const time = Math.min(SAFE_HOURS.end, Math.max(SAFE_HOURS.start, minutes((before ?? after)?.schedule.local_time ?? '09:00')));
  const low = before?.schedule.offset_days ?? -60, high = after?.schedule.offset_days ?? 120;
  const wish = !before ? high - 4 : !after || high - low > 14 ? low + 7 : Math.trunc((low + high) / 2);
  const sent = steps.filter(step => fromDue(step) && sends(step)).map(at);
  return Array.from({length: high - low + 1}, (_, i) => low + i)
    .sort((a, b) => Math.abs(a - wish) - Math.abs(b - wish) || a - b)
    .filter(day => (!before || day * DAY + time - at(before) >= gap) && (!after || at(after) - day * DAY - time >= gap))
    .filter(day => !message || !crowded([...sent, day * DAY + time]))
    .map(day => ({anchor: 'due_date' as const, offset_days: day, local_time: clock(time)}))[0];
}

/** More than three messages within any seven days. */
function crowded(times: number[]) {
  const sorted = [...times].sort((a, b) => a - b);
  return sorted.some((time, i) => i >= WEEKLY_MESSAGES && time - sorted[i - WEEKLY_MESSAGES]! < 7 * DAY);
}

const NEW_STEPS: Record<StepKind, Pick<Step, 'name' | 'otherwise'> & {clauses: Clause[]}> = {
  reminder: {name: 'Reminder', clauses: [{when: OPEN, then: 'send_reminder'}], otherwise: 'record_activity'},
  wait: {name: 'Check again', clauses: [], otherwise: 'record_activity'},
  condition: {name: 'Check a condition', otherwise: 'record_activity', clauses: [
    {when: {fact: 'reply_observed', equals: true}, then: 'request_review'},
    {when: {fact: 'payment_status', any_of: ['partially_paid']}, then: 'notify_owner'}]},
  tell: {name: 'Tell me', clauses: [], otherwise: 'notify_owner'},
  review: {name: 'Ask me to review', clauses: [], otherwise: 'request_review'},
  stop: {name: 'Stop after a reply', clauses: [{when: {fact: 'reply_observed', equals: true}, then: 'stop'}], otherwise: 'record_activity'},
};

/** Put a new step exactly between two others. `place` is the number of steps before it. */
export function insertStep(plan: Plan, place: number, kind: StepKind): Change {
  const last = place === plan.rule.steps.length;
  // Nothing follows the last step, so a stop there needs no condition.
  const fresh = kind === 'stop' && last ? {name: 'Stop here', clauses: [], otherwise: 'stop' as const} : NEW_STEPS[kind];
  const channel = plan.words && kind === 'reminder' ? sharedApp(plan.rule) : undefined;
  return placeStep(plan, place, {...fresh, ...(channel ? {channel} : {}), clauses: [...answerClause(plan.rule, kind === 'reminder'), ...fresh.clauses]});
}
/** The app every reminder of a person's own plan goes out with. Without one, a new reminder is an email. */
function sharedApp({steps}: RuleInput): Step['channel'] {
  const apps = new Set(steps.map(({channel}) => channel ?? 'email'));
  return apps.size === 1 ? steps[0]?.channel : undefined;
}

export function copyStep(plan: Plan, index: number): Change {
  const {name, clauses, otherwise, channel} = plan.rule.steps[index]!, words = plan.words?.[plan.keys[index]!];
  const change = placeStep(plan, index + 1, {name: name.slice(0, 73) + ' (copy)', clauses: clauses ?? [], otherwise, ...(channel ? {channel} : {})});
  return 'plan' in change && change.key !== undefined && words !== undefined ? {...change, plan: withWords(change.plan, change.key, words)} : change;
}
/** The words of one step. Without any, the step says what fits its day. */
function withWords(plan: Plan, key: number, words: string | undefined): Plan {
  const {[key]: _, ...others} = plan.words ?? {};
  return {...plan, words: words === undefined ? others : {...others, [key]: words}};
}

function placeStep(plan: Plan, place: number, content: Omit<Step, 'schedule'>): Change {
  const {steps} = plan.rule;
  if (steps.length >= RULE_LIMITS.steps) return {problem: fullPlan};
  const step = {...content, schedule: {anchor: 'due_date' as const, offset_days: 0, local_time: '09:00'}} satisfies Step;
  const message = sends(step);
  if (message && messageCount(plan.rule) >= MAX_MESSAGES) return {problem: `A plan sends up to ${MAX_MESSAGES} messages for one invoice. Remove one to add another.`};
  const needed = (step.clauses ?? []).reduce((total, clause) => total + checkCount(clause.when), 0);
  if (needed > remainingChecks(plan.rule)) return {problem: `This plan already holds ${RULE_LIMITS.checks} checks, the most it can. Remove one first.`};
  const gap = spacing(plan.rule);
  const schedule = freeDay(steps, place, message, gap);
  if (!schedule) return {problem: message && freeDay(steps, place, false, gap)
    ? 'A client gets at most 3 messages in 7 days, so there is no free day here. Move a reminder first.'
    : 'There is no free day between these two steps. Move one of them first.'};
  const key = nextKey(plan), list = rows(plan);
  list.splice(place, 0, {key, step: {...step, schedule}});
  const change = settle(plan, list);
  return 'plan' in change ? {...change, key} : change;
}

/** The step's dates stay where they are; what it does changes places with its neighbour. */
export function moveStep(plan: Plan, index: number, by: -1 | 1): Change {
  const list = rows(plan), here = list[index], there = list[index + by];
  if (!here || !there) return {problem: by < 0 ? 'This is the first step.' : 'This is the last step.'};
  if (isQuietCheck(here.step)) return {problem: `The day ${here.step.profile_checkpoint} check stays on its day. The client’s page shows it.`};
  list[index + by] = {key: here.key, step: {...here.step, schedule: there.step.schedule}};
  // A quiet check belongs to its day, so nothing has to move the other way.
  if (isQuietCheck(there.step)) list.splice(index, 1);
  else list[index] = {key: there.key, step: {...there.step, schedule: here.step.schedule}};
  const change = settle(plan, list);
  return 'plan' in change ? {...change, key: here.key} : change;
}

export function removeStep(plan: Plan, index: number): Change {
  const step = plan.rule.steps[index]!;
  if (isQuietCheck(step)) return {problem: `The day ${step.profile_checkpoint} check has to stay. The client’s page shows it, and it sends nothing.`};
  const list = rows(plan);
  if (step.profile_checkpoint == null) return settle(plan, list.filter((_, i) => i !== index));
  // The card stays where it is and only stops sending, so nobody looks for a step that vanished.
  const quiet = quietCheck(step.profile_checkpoint, list[index - 1]?.step, list[index + 1]?.step, spacing(plan.rule));
  list[index] = {key: list[index]!.key, step: {...quiet, schedule: step.schedule}};
  return settle(plan, list, `The day ${step.profile_checkpoint} check stays, because the client’s page shows it. It sends nothing.`);
}

/** Saves one reminder of a person's own plan, with its words. */
export function saveReminder(plan: Plan, index: number, step: Step, words: string | undefined): Change {
  return saveStep(withWords(plan, plan.keys[index]!, words), index, step);
}

export function saveStep(plan: Plan, index: number, step: Step): Change {
  const list = rows(plan);
  const key = list[index]!.key;
  list[index] = {key, step};
  const change = settle(plan, list);
  return 'plan' in change ? {...change, key} : change;
}

/** What every message step does first when the client answered, if the plan says so. */
export function answerAction(rule: RuleInput): Action | undefined {
  const [first, ...others] = rule.steps.filter(sends).map(step => step.clauses?.[0])
    .map(clause => clause && sameCondition(clause.when, ANSWERED) ? clause.then : undefined);
  return first && others.every(action => action === first) ? first : undefined;
}

const answerClause = (rule: RuleInput, wanted: boolean): Clause[] => {
  const action = wanted ? answerAction(rule) : undefined;
  return action ? [{when: ANSWERED, then: action}] : [];
};
/** The step's own checks, without the one the "Needs review" branch of the map already shows. */
export const ownClauses = (step: Step, answer: Action | undefined): Clause[] =>
  (step.clauses ?? []).filter((clause, i) => !(i === 0 && answer && clause.then === answer && sameCondition(clause.when, ANSWERED)));

export function setAnswerAction(plan: Plan, action: Action | undefined): Change {
  const old = answerAction(plan.rule);
  const steps = plan.rule.steps.map(step => sends(step)
    ? {...step, clauses: [...(action ? [{when: ANSWERED, then: action}] : []), ...ownClauses(step, old)]} : step);
  if (steps.some(step => step.clauses && step.clauses.length > RULE_LIMITS.clauses)) return {problem: `A step can hold up to ${RULE_LIMITS.clauses} checks, and one here is full. Remove a check first.`};
  const rule = {...plan.rule, steps};
  if (remainingChecks(rule) < 0) return {problem: `This plan already holds ${RULE_LIMITS.checks} checks, the most it can. Remove one first.`};
  return {plan: {...plan, rule}};
}

/** Steps with a choice of their own are drawn as branches. The usual "is it still owed" check is not one. */
export function hasBranches(step: Step, answer: Action | undefined): boolean {
  const clauses = ownClauses(step, answer);
  if (clauses.length !== 1) return clauses.length > 1;
  const {when} = clauses[0]!;
  return !sameCondition(when, OPEN) && !sameCondition(when, UNPAID);
}
const UNPAID = {all: [{fact: 'payment_status' as const, any_of: ['unpaid' as const, 'partially_paid' as const]}, {fact: 'recipient_valid' as const, equals: true}]};

/** The one thing a step is there for, used for its icon and its line on the map. */
export function mainAction(step: Step, answer?: Action): Action {
  const clauses = ownClauses(step, answer);
  return clauses.find(c => isMessage(c.then))?.then ?? (isMessage(step.otherwise) ? step.otherwise : clauses[0]?.then ?? step.otherwise);
}
