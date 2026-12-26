import type {Link, Stub} from './mapLayout';
import {answerAction, hasBranches, ownClauses} from './planModel';
import {describeCondition, OPEN, PRESETS, sameCondition, type Action, type Condition, type RuleInput, type Step} from './ruleModel';

/** One way a step can go: a check that is true, or "Else" when none is. */
export interface Branch { word: 'If' | 'Else if' | 'Else'; short: string; full: string; action: Action }
export interface MapStep { index: number; key: number; step: Step; branches: readonly Branch[] }
/**
 * The map in three parts, as the owner drew it: the dates in a row, the card "Still due" for the
 * day 30 step, and every later step below it.
 */
export interface PlanShape { dates: readonly MapStep[]; due: MapStep; after: readonly MapStep[]; answer: Action | undefined; thanks: boolean }

const SHORT: Readonly<Record<string, string>> = {
  unpaid: 'Still owed', open: 'Still owed', disputed: 'Disputed', partial: 'Part paid', overdue: 'Late', reply: 'They replied',
  proof: 'Proof sent', extension: 'Needs time', answered: 'They answered', large: 'Large balance',
};
const shortCondition = (when: Condition) => SHORT[PRESETS.find(p => sameCondition(p.condition, when))?.id ?? ''] ?? 'Own check';

export function branchesOf(step: Step, answer: Action | undefined): Branch[] {
  return [...ownClauses(step, answer).map(({when, then}, i): Branch => ({word: i ? 'Else if' : 'If', action: then, short: shortCondition(when),
    full: sameCondition(when, OPEN) ? 'Money is owed and nobody answered' : describeCondition(when)})),
  {word: 'Else', short: 'No match', full: 'Nothing above matches', action: step.otherwise}];
}

export function planShape(rule: RuleInput, keys: readonly number[]): PlanShape {
  const answer = answerAction(rule);
  const steps = rule.steps.map((step, index): MapStep => ({index, key: keys[index]!, step,
    branches: hasBranches(step, answer) ? branchesOf(step, answer) : []}));
  // A business keeps a check on day 30. A person's own plan can have any day last.
  const found = steps.findIndex(({step}) => step.profile_checkpoint === 30 || (step.schedule.anchor === 'due_date' && step.schedule.offset_days === 30));
  const place = found < 0 ? steps.length - 1 : found;
  return {dates: steps.slice(0, place), due: steps[place]!, after: steps.slice(place + 1), answer, thanks: rule.policy?.acknowledge_payment === true};
}

const box = ({key}: MapStep) => `step-${key}`;
/** Where the line leaves a step: from its branches when it has them. */
const ends = (item: MapStep) => item.branches.length ? item.branches.map((_, i) => `branch-${item.key}-${i}`) : [box(item)];

/** `answers` says whether something can follow "Paid in full" and "Needs review". */
export function mapLinks({dates, due, after, answer, thanks}: PlanShape, people: number, editable: boolean, answers = editable): {links: Link[]; stubs: Stub[]} {
  const persons = Array.from({length: people}, (_, i) => `person-${i}`);
  const chain = [due, ...after], last = chain.at(-1)!;
  const split = [...dates, ...chain].filter(item => item.branches.length)
    .map((item): Link => ({id: `split-${item.key}`, stage: 0, from: [box(item)], to: ends(item)}));
  const links: Link[] = [
    ...(dates.length ? [{id: 'start', stage: 1, from: ['source'], to: dates.map(box)}] : []),
    {id: 'people', stage: 2, from: dates.length ? dates.flatMap(ends) : ['source'], to: persons},
    {id: 'check', stage: 4, from: persons, to: ['check']},
    {id: 'end', stage: 5, from: ['check'], to: ['paid', 'answered', box(due)]},
    ...split,
    ...after.map((item, i): Link => ({id: `next-${item.key}`, stage: 6, from: ends(chain[i]!), to: [box(item)]})),
    ...(thanks || answers ? [{id: 'thanks', stage: 6, from: ['paid'], to: ['after-paid']}] : []),
    ...(answer || answers ? [{id: 'answer', stage: 6, from: ['answered'], to: ['after-answered']}] : []),
    ...(editable ? [{id: 'more', stage: 6, from: ends(last), to: ['plus-end']}] : []),
  ];
  const first = dates[0], final = dates.at(-1);
  const stubs: Stub[] = editable && first && final
    ? [{id: 'before', box: box(first), side: 'left', from: 'plus-start'}, {id: 'after', box: box(final), side: 'right', from: 'plus-dates'}] : [];
  return {links, stubs};
}
