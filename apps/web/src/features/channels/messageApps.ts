import {useCallback, useEffect, useState} from 'react';
import {ApiError, hasFields, isArrayOf, isInt, isObject, isString, nullable, type Guard} from '../../lib/api';
import {t} from '../../lib/i18n';
import {isUuid, personalRequest} from '../../lib/personalRecords';
import type {components} from '../../schema';
import {CHANNELS} from '../automation/channels';
import {isProvider, isWay, type Provider, type Way} from './ways';

type Schema = components['schemas'];
export type MessageApps = Schema['MessageApps'];
export type ConnectedApp = Schema['ConnectedAccount'];
export type ClientWays = Schema['ClientWays'];
export type Sending = Schema['Sending'];
export type PlannedSend = Schema['PlannedSend'];
export type Why = NonNullable<PlannedSend['why']>;

const isBool = (v: unknown) => typeof v === 'boolean';
const isTime = (v: unknown) => isString(v) && Number.isFinite(Date.parse(v));
const oneOf = (...values: readonly string[]) => { const known = new Set<unknown>(values); return (v: unknown) => known.has(v); };
const isApp = oneOf(...CHANNELS.map(({value}) => value));
const isAccount = (v: unknown) => hasFields(v, {way: isWay, provider: isProvider, name: isString, address: isString, details: isObject,
  state: oneOf('ready', 'waiting', 'reconnect'), connected_at: isTime, replies_url: nullable(isString), verify_code: nullable(isString)});
const isApps: Guard<MessageApps> = (v): v is MessageApps => hasFields(v, {available: isBool, template_name: isString, template_text: isString}) &&
  isArrayOf(v.ways, (way): way is MessageApps['ways'][number] => hasFields(way, {way: isWay, account: nullable(isAccount)}) && isArrayOf(way.providers, isProvider));
/** A client's own page of this Vayad. Nothing else is ever sent to a client from here. */
const isPageLink = (v: unknown) => isString(v) && /^https:\/\/[^/]+\/#reminders\/[A-Za-z0-9_-]{43}$/.test(v);
const isClientWays: Guard<ClientWays> = (v): v is ClientWays => hasFields(v, {client: isString, business: isString}) &&
  isArrayOf(v.ways, (way): way is ClientWays['ways'][number] => hasFields(way, {way: isWay, state: isString, since: nullable(isTime), link: nullable(isPageLink)}));
const isSending: Guard<Sending> = (v): v is Sending => hasFields(v, {plan_id: isUuid, client_id: nullable(isUuid), client: nullable(isString), label: isString, amount: isString,
  state: oneOf('off', 'on', 'changed'), approved_at: nullable(isTime), seen: seen => isString(seen) && /^[0-9a-f]{64}$/.test(seen)}) &&
  isArrayOf(v.messages, (one): one is PlannedSend => hasFields(one, {position: isInt, send_on: isString, channel: isApp, text: isString, by: oneOf('vayad', 'you'),
    why: nullable(isString), sms_parts: nullable(isInt), open: isBool, result: nullable(oneOf('claimed', 'accepted', 'unknown', 'refused')), result_at: nullable(isTime)}));

const PATH = '/api/v1/message-apps';
const LONGEST_MS = 20_000;
/** A change is never cancelled halfway: the service finishes it even when the page moves on. */
const change = <T>(owner: string, path: string, guard: Guard<T>, body: unknown = {}) => personalRequest(owner, PATH + path, 'POST', guard, AbortSignal.timeout(LONGEST_MS), body);

export const listApps = (owner: string, signal: AbortSignal) => personalRequest(owner, PATH, 'GET', isApps, signal);
export const connectApp = (owner: string, provider: Provider, fields: Readonly<Record<string, string>>) => change(owner, '', isApps, {provider, fields});
export const disconnectApp = (owner: string, way: Way) => change(owner, `/${way}/disconnect`, isApps);
export const askClient = (owner: string, client: string, way: Way) => change(owner, `/clients/${client}/${way}`, isClientWays);
export const readSending = (owner: string, plan: string, signal: AbortSignal) => personalRequest(owner, `${PATH}/plans/${plan}`, 'GET', isSending, signal);
export const approveSending = (owner: string, plan: string, seen: string, positions: readonly number[]) => change(owner, `/plans/${plan}`, isSending, {seen, positions});
export const stopSending = (owner: string, plan: string) => change(owner, `/plans/${plan}/stop`, isSending);

/** The service words its refusals for the person. */
export function appError(error: unknown): string {
  if (!(error instanceof ApiError) || error.status === 0) return t('Vayad didn’t get an answer. Check your connection and try again.');
  if (error.status === 401) return t('Your session ended. Sign in again to continue.');
  return /[.?!]$/.test(error.message) ? error.message : error.message + '.';
}

export type AppsState = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: MessageApps};

export function useMessageApps(owner: string) {
  const [state, setState] = useState<AppsState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    listApps(owner, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({status: 'ready', data}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({status: 'error', message: appError(error)}); });
    return () => controller.abort();
  }, [owner, attempt]);
  return {state, reload: useCallback(() => setAttempt(n => n + 1), []), replace: useCallback((data: MessageApps) => setState({status: 'ready', data}), [])};
}
