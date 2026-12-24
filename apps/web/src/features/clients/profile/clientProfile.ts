import type {components} from '../../../schema';
import {hasFields, isInt, isObject, isString, nullable} from '../../../lib/api';
import {isUuid, personalRequest} from '../../../lib/personalRecords';
import {isBackground} from '../../design/background';
import {isTemplateSpec} from '../../design/spec';

export type ClientProfile = components['schemas']['ClientProfile'];
export type ClientDesign = components['schemas']['ClientDesign'];
export type ClientEstimate = components['schemas']['ClientEstimate'];
export type ClientEvent = components['schemas']['ClientEvent'];

const isDesign = (value: unknown): value is ClientDesign => isObject(value) &&
  (value.design === null || isTemplateSpec(value.design)) &&
  (value.background == null || (value.design !== null && isBackground(value.background)));
const STATES: ReadonlySet<unknown> = new Set<ClientEstimate['state']>(['due', 'partly_paid', 'overdue', 'paid', 'archived', 'nothing_to_pay']);
const KINDS: ReadonlySet<unknown> = new Set<ClientEvent['kind']>(['saved', 'updated', 'payment', 'reminder']);
const isMoney = (value: unknown) => hasFields(value, {currency: isString, collected: isString, due: isString, overdue: isString});
const isEstimate = (value: unknown) => hasFields(value, {id: isUuid, number: nullable(isString), issue_date: isString, due_date: isString,
  currency: isString, total: isString, balance: isString, state: state => STATES.has(state)});
const optional = (check: (value: unknown) => boolean) => (value: unknown) => value == null || check(value);
const isEvent = (value: unknown) => isObject(value) && KINDS.has(value.kind) && isString(value.at) && isString(value.label) &&
  [value.currency, value.amount, value.paid_on].every(optional(isString)) && optional(isUuid)(value.payment_id);

function isClientProfile(value: unknown): value is ClientProfile {
  return isObject(value) && isUuid(value.id) && isString(value.name) && isString(value.email) && nullable(isDesign)(value.design) &&
    isInt(value.estimate_count) && Array.isArray(value.money) && value.money.every(isMoney) &&
    Array.isArray(value.estimates) && value.estimates.every(isEstimate) && Array.isArray(value.activity) && value.activity.every(isEvent);
}
const isNothing = (value: unknown): value is undefined => value === undefined;
const isNamed = (value: unknown): value is components['schemas']['NamedClient'] => isObject(value) && isUuid(value.id) && isString(value.name);

/** The person's own calendar day: "overdue" follows it. */
export function localToday(now = new Date()): string {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10);
}
const path = (id: string, rest = '') => `/api/v1/personal/clients/${encodeURIComponent(id)}${rest}`;
const day = () => '?today=' + localToday();

export const loadClient = (owner: string, id: string, signal: AbortSignal) =>
  personalRequest(owner, path(id, day()), 'GET', isClientProfile, signal);
export const saveClientDesign = (owner: string, id: string, design: ClientDesign, signal: AbortSignal) =>
  personalRequest(owner, path(id, '/design'), 'POST', isNothing, signal, design);
/** Makes a design the default for the client with this name, adding them to the directory if they are new. */
export const keepDesignFor = (owner: string, body: components['schemas']['NamedClientDesign'], signal: AbortSignal) =>
  personalRequest(owner, '/api/v1/personal/clients/design', 'POST', isNamed, signal, body);
export const recordPayment = (owner: string, id: string, payment: components['schemas']['NewPayment'], signal: AbortSignal) =>
  personalRequest(owner, path(id, '/payments' + day()), 'POST', isClientProfile, signal, payment);
export const removePayment = (owner: string, id: string, payment: string, signal: AbortSignal) =>
  personalRequest(owner, path(id, '/payments/' + encodeURIComponent(payment) + day()), 'DELETE', isClientProfile, signal);
