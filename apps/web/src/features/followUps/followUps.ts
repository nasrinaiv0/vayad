import {useCallback, useEffect, useState} from 'react';
import type {components} from '../../schema';
import {hasFields, isArrayOf, isObject, isString, type Guard} from '../../lib/api';
import {formatDate} from '../../lib/format';
import {isUuid, personalRequest} from '../../lib/personalRecords';
import {isMailbox, mailboxError, MAILBOX_NAME, type Mailbox, type MailboxProvider} from '../mailboxes/mailboxApi';

type Schema = components['schemas'];
export type FollowUp = Schema['FollowUp'];
export type FollowUps = Schema['FollowUps'];
export type NewFollowUp = Schema['NewFollowUp'];
export type ReminderKind = Schema['PlannedReminder']['kind'];
export type Action = 'pause' | 'continue' | 'remove';

const PATH = '/api/v1/follow-ups';
const DAY = 86_400_000;
const isDay = (v: unknown): v is string => isString(v) && /^\d{4}-\d{2}-\d{2}$/.test(v);
const orNull = (check: (v: unknown) => boolean) => (v: unknown) => v === null || check(v);
const oneOf = (...values: string[]) => (v: unknown) => isString(v) && values.includes(v);
const isFollowUp: Guard<FollowUp> = (v): v is FollowUp => hasFields(v, {
  id: isUuid, mailbox: isString, client: isString, label: isString, amount: isString, due_date: isDay, created_at: isString,
  status: oneOf('active', 'paused', 'ended'), reason: orNull(oneOf('person', 'paid', 'question', 'stop', 'unclear', 'refused', 'finished')),
  problem: orNull(oneOf('check_failed', 'send_failed', 'unknown')), checked_at: orNull(isString), more_time_at: orNull(isString),
  pay_on: orNull(isDay), next_on: orNull(isDay), last_sent_on: orNull(isDay),
});
const isFollowUps: Guard<FollowUps> = (v): v is FollowUps => isObject(v) && typeof v.available === 'boolean' && typeof v.paused === 'boolean' &&
  isString(v.version) && isArrayOf(v.providers, (p): p is MailboxProvider => isString(p) && Object.hasOwn(MAILBOX_NAME, p)) && isArrayOf(v.items, isFollowUp);

// Writes are never cancelled: the service may already have made the change when the page moves on.
const send = <T>(owner: string, path: string, guard: Guard<T>, body: unknown) =>
  personalRequest(owner, PATH + path, 'POST', guard, new AbortController().signal, body);
export const changeFollowUp = (owner: string, id: string, action: Action) => send(owner, `/${id}/${action}`, isFollowUps, {});
export const pauseAll = (owner: string, paused: boolean) => send(owner, '/pause-all', isFollowUps, {paused});
export const startFollowUp = (owner: string, request: NewFollowUp) => send(owner, '', isFollowUp, request);
export const acceptReading = (owner: string, mailbox: string, version: string, incoming?: string) =>
  send(owner, '/mailboxes/' + mailbox, isMailbox, {version, ...(incoming ? {incoming} : {})});

/** The person agreed to the current page for this mailbox, and it still works. */
export const canFollowUp = (box: Mailbox, data: FollowUps) => box.ready && box.reads_version === data.version && data.providers.includes(box.provider);

export type FollowUpsState = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: FollowUps};
export function useFollowUps(owner: string | null) {
  const [state, setState] = useState<FollowUpsState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    setState(current => current.status === 'ready' ? current : {status: 'loading'});
    personalRequest(owner, PATH, 'GET', isFollowUps, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({status: 'ready', data}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({status: 'error', message: mailboxError(error)}); });
    return () => controller.abort();
  }, [owner, attempt]);
  return {state, reload: useCallback(() => setAttempt(n => n + 1), []), show: useCallback((data: FollowUps) => setState({status: 'ready', data}), [])};
}

// ---- Planning --------------------------------------------------------------------------------------

const plus = (day: string, days: number) => new Date(Date.parse(day) + days * DAY).toISOString().slice(0, 10);

/** The same days as the service works out. It refuses a plan whose days differ from its own. */
export function reminderDays(due: string, today: string): Partial<Record<ReminderKind, string>> {
  if (due <= today) return {after: plus(today, 7)};
  const days: Record<ReminderKind, string> = {before: plus(due, -3), due, after: plus(due, 7)};
  return Object.fromEntries(Object.entries(days).filter(([, day]) => day > today));
}

export const REMINDER_NAME: Record<ReminderKind, string> = {before: '3 days before', due: 'On the due date', after: 'A week after'};
export type Wording = Record<ReminderKind | 'weekly' | 'chosen', string>;
export const WORDING_NAME: Record<keyof Wording, string> = {
  before: '3 days before', due: 'On the due date', after: 'A week after', weekly: 'If they ask for more time', chosen: 'On the day they choose to pay',
};
/** Plain first drafts. Vayad can't see payments, so none of them says that the client hasn't paid. */
export function defaultWording(client: string): Wording {
  const hello = `Hi ${client.trim() || 'there'},\n\n`;
  return {
    before: hello + 'A friendly reminder that this is due in 3 days. Let me know if you have any questions.',
    due: hello + 'A friendly reminder that this is due today.',
    after: hello + 'I’m following up on this one. If it’s already settled, just reply and let me know.',
    weekly: hello + 'Thanks for letting me know that you need more time. Here is a friendly reminder.',
    chosen: hello + 'This is the day you chose to pay. Thank you.',
  };
}

// ---- What happened ---------------------------------------------------------------------------------

type Tone = 'quiet' | 'good' | 'attention';
const REASON: Record<NonNullable<FollowUp['reason']>, {text: string; tone: Tone}> = {
  person: {text: 'Paused by you', tone: 'quiet'},
  paid: {text: 'Reported as paid. Paused', tone: 'good'},
  question: {text: 'They have a question. Paused', tone: 'attention'},
  stop: {text: 'They asked to stop. Paused', tone: 'attention'},
  unclear: {text: 'Read their email. Paused', tone: 'attention'},
  refused: {text: 'Your mailbox refused a reminder. Paused', tone: 'attention'},
  finished: {text: 'Follow-up finished', tone: 'quiet'},
};
const PROBLEM: Record<NonNullable<FollowUp['problem']>, string> = {
  check_failed: 'Couldn’t check for their emails. Trying again',
  send_failed: 'Couldn’t send. Trying again',
  unknown: 'A reminder may not have arrived. Check your Sent folder',
};

const HELD: Record<NonNullable<FollowUp['problem']>, string> = {
  check_failed: 'Couldn’t finish the check. Paused',
  send_failed: 'Couldn’t send. Paused',
  unknown: 'Paused. Check your Sent folder',
};

/** One line for the list: the thing the person most needs to know. */
export function summary(item: FollowUp): {text: string; tone: Tone} {
  if (item.status === 'ended' && item.problem === 'unknown') return {text: 'Follow-up ended. Check your Sent folder', tone: 'attention'};
  if (item.status === 'paused' && item.problem && (item.reason === 'unclear' || (item.reason === 'person' && item.problem === 'unknown'))) {
    return {text: HELD[item.problem], tone: 'attention'};
  }
  if (item.reason) return REASON[item.reason];
  if (item.problem) return {text: PROBLEM[item.problem], tone: 'attention'};
  const next = item.next_on ? formatDate(item.next_on, 'short') : null;
  if (item.pay_on) return {text: `Will pay ${formatDate(item.pay_on, 'short')}`, tone: 'good'};
  if (item.more_time_at) return {text: 'Asked for more time' + (next ? `. Next ${next}` : ''), tone: 'quiet'};
  return {text: next ? `Next reminder ${next}` : 'Waiting', tone: 'quiet'};
}

export function beforeContinuing(item: FollowUp): string | null {
  if (item.status !== 'paused') return null;
  if (item.reason === 'stop') return 'They don’t want reminders. Continue only if they told you they changed their mind.';
  if (item.reason === 'refused') return 'Check the client’s address and your mailbox before continuing. Vayad will only check new replies.';
  if (item.problem || item.reason === 'paid') return 'Check the invoice and any replies before continuing. Vayad will only check new replies.';
  return item.reason === 'person' ? null : 'Read their email first. Continuing ignores everything they sent until now.';
}
