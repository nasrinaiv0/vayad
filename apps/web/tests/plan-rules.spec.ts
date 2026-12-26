import {expect, test} from '@playwright/test';
import type {MessagePlan} from '../src/features/send/plans';
import {readyMessages} from '../src/features/send/ready';
import {fromDue, oneMore, planProblem, READY_MADE, readyMade} from '../src/features/send/planDays';

/* The days of a plan and what is ready today, without a browser. */
const start = {dueDate: '2027-01-10', today: '2027-01-01', client: 'Dirk', channel: 'whatsapp'} as const;
const days = (kind: 'gentle' | 'standard' | 'firm', dueDate: string = start.dueDate) => readyMade(kind, {...start, dueDate}).map(day => day.send_on);

test('ready-made plans count from the due date, or from today once it has passed', () => {
  expect(days('gentle')).toEqual(['2027-01-10', '2027-01-17', '2027-02-09']);
  expect(days('standard')).toEqual(['2027-01-07', '2027-01-10', '2027-01-17', '2027-02-09']);
  expect(days('firm')).toEqual(['2027-01-07', '2027-01-10', '2027-01-13', '2027-01-17', '2027-01-24', '2027-02-09']);
  expect(days('standard', '2026-12-01')).toEqual(['2027-01-01', '2027-01-08', '2027-01-31']);
  expect(days('standard', '2027-01-02')).toEqual(['2027-01-02', '2027-01-09', '2027-02-01']);
  for (const {value} of READY_MADE) for (const due of ['2026-06-01', '2026-12-31', '2027-01-01', '2027-01-03', '2027-05-31'])
    expect(planProblem(readyMade(value, {...start, dueDate: due}), start.today), `${value} ${due}`).toBe('');
  expect(readyMade('gentle', {...start, dueDate: '2026-12-01'})[0]!.words).toContain('I’m following up on this one.');
  expect(readyMade('standard', start)[0]!.words).toBe('Hi Dirk,\n\nA quick note that this one is due soon. Let me know if you have any questions.');
});

test('a plan never sends twice a day, more than three times a week, or in the past', () => {
  const plan = (...on: string[]) => on.map(send_on => ({send_on, channel: 'whatsapp' as const, words: 'Hello'}));
  const problem = (...on: string[]) => planProblem(plan(...on), start.today);
  expect(problem()).toBe('Add a reminder first.');
  expect(problem('2027-01-05', '2027-01-05')).toBe('Send one message a day at most.');
  expect(problem('2026-12-31')).toBe('Choose days from today on.');
  expect(problem('')).toBe('Choose days from today on.');
  expect(problem('2029-01-05')).toBe('Choose days within two years.');
  expect(problem('2027-01-01', '2027-01-02', '2027-01-03', '2027-01-07')).toBe('Send three messages a week at most.');
  expect(problem('2027-01-01', '2027-01-02', '2027-01-03', '2027-01-08')).toBe('');
  expect(planProblem([{...plan('2027-01-05')[0]!, words: ' \n'}], start.today)).toBe('Write something in every reminder.');
  expect(oneMore(plan('2027-01-05'), start).send_on).toBe('2027-01-12');
  expect(oneMore([], start).send_on).toBe(start.today);
});

test('a day is named by its distance to the due date', () => {
  expect(['2027-01-07', '2027-01-09', '2027-01-10', '2027-01-11', '2027-01-17'].map(day => fromDue(day, start.dueDate))).toEqual(
    ['3 days before the due date', 'The day before the due date', 'On the due date', 'The day after the due date', '7 days after the due date']);
});

test('one message a day for each client, the oldest estimate first', () => {
  const plan = (n: number, more: Partial<MessagePlan> = {}): MessagePlan => ({id: `ee000000-0000-4000-8000-00000000000${n}`, estimate_id: `dd000000-0000-4000-8000-00000000000${n}`, number: `EST-${n}`,
    client: {id: 'cc000000-0000-4000-8000-000000000001', name: 'Dirk', email: '', phone: '', messenger: '', instagram: '', telegram: '', channel: '', opted_out: false},
    currency: 'PHP', balance: '10.00', due_date: `2027-01-0${n}`, state: 'running', ready: 1,
    steps: [{position: 1, send_on: '2027-01-01', channel: 'whatsapp', words: 'Hello', status: 'planned', settled_at: null}], ...more});
  const ready = (...plans: MessagePlan[]) => readyMessages(plans, '2027-01-09').map(({plan: {number}}) => number);
  expect(ready(plan(3), plan(2))).toEqual(['EST-2']);
  expect(ready(plan(3), plan(2, {client: null}))).toEqual(['EST-2', 'EST-3']);
  expect(ready(plan(3, {ready: null}), plan(4, {ready: null, state: 'paused'}))).toEqual([]);
  const sent = (settled_at: string) => plan(2, {ready: null, steps: [{position: 1, send_on: '2027-01-01', channel: 'whatsapp', words: 'Hello', status: 'sent', settled_at}]});
  expect(ready(plan(3), sent(new Date(2027, 0, 9, 8).toISOString()))).toEqual([]);
  expect(ready(plan(3), sent(new Date(2027, 0, 8, 8).toISOString()))).toEqual(['EST-3']);
});
