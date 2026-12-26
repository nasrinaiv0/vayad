import type {components} from '../../schema';
import {ApiError, hasFields, isArrayOf, isInt, isObject, isString, nullable} from '../../lib/api';
import {localToday} from '../../lib/format';
import {isUuid, personalRequest} from '../../lib/personalRecords';
import {CHANNELS} from '../automation/channels';
import type {Channel} from './links';

export type MessagePlan = components['schemas']['MessagePlan'];
export type PlannedMessage = components['schemas']['PlannedMessage'];
export type NewMessage = components['schemas']['NewMessage'];

const APPS: ReadonlySet<unknown> = new Set(CHANNELS.map(({value}) => value));
const STATES: ReadonlySet<unknown> = new Set<MessagePlan['state']>(['running', 'paused', 'finished', 'paid', 'archived', 'opted_out']);
const STATUSES: ReadonlySet<unknown> = new Set<PlannedMessage['status']>(['planned', 'sent', 'skipped']);
const isApp = (value: unknown) => APPS.has(value);
const isDay = (value: unknown) => isString(value) && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isReach = (value: unknown) => hasFields(value, {id: isUuid, name: isString, email: isString, phone: isString, messenger: isString,
  instagram: isString, telegram: isString, channel: app => app === '' || isApp(app), opted_out: off => typeof off === 'boolean'});
const isStep = (value: unknown): value is PlannedMessage => hasFields(value, {position: isInt, send_on: isDay, channel: isApp, words: isString,
  status: status => STATUSES.has(status), settled_at: nullable(isString)});
const isPlan = (value: unknown): value is MessagePlan => isObject(value) && isArrayOf(value.steps, isStep) && hasFields(value, {
  id: isUuid, estimate_id: isUuid, number: nullable(isString), client: nullable(isReach), currency: isString, balance: isString,
  due_date: isDay, state: state => STATES.has(state), ready: nullable(isInt)});
const isPlans = (value: unknown): value is MessagePlan[] => isArrayOf(value, isPlan);

const PATH = '/api/v1/personal/messages';
const ask = (owner: string, rest: string, method: 'GET' | 'POST', signal: AbortSignal, body?: unknown) =>
  personalRequest(owner, `${PATH}${rest}?today=${localToday()}`, method, isPlans, signal, body);

export const loadPlans = (owner: string, signal: AbortSignal) => ask(owner, '', 'GET', signal);
export const startPlan = (owner: string, plan: components['schemas']['NewMessagePlan'], signal: AbortSignal) => ask(owner, '', 'POST', signal, plan);
export const changePlan = (owner: string, plan: string, action: 'pause' | 'continue' | 'remove', signal: AbortSignal) => ask(owner, `/${plan}/${action}`, 'POST', signal);
/** The service's reason why this can't be done now, or our words when nobody knows it. */
export const planProblem = (error: unknown, words: string): string => error instanceof ApiError && error.status === 409 ? error.message + '.' : words;
/** What the person says they did. Vayad can't know it any other way. */
export const settleMessage = (owner: string, plan: string, position: number, done: {channel: Channel; sent: boolean}, signal: AbortSignal) =>
  ask(owner, `/${plan}/steps/${position}`, 'POST', signal, done);
