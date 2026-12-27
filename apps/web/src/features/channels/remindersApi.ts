import type {components} from '../../schema';
import {ApiError, hasFields, isString, nullable, postJson, type Guard} from '../../lib/api';
import {t} from '../../lib/i18n';
import {isWay} from './ways';

export type ReminderChoice = components['schemas']['ReminderChoice'];
const STATES: ReadonlySet<unknown> = new Set<ReminderChoice['state']>(['asked', 'waiting', 'agreed', 'stopped']);
/** The only places a client is sent to from their page. */
const isChat = (v: unknown) => isString(v) && /^https:\/\/(t\.me|line\.me)\//.test(v);
const isChoice: Guard<ReminderChoice> = (v): v is ReminderChoice => hasFields(v, {way: isWay, business: isString, sender: isString, address: isString,
  number: isString, state: state => STATES.has(state), open: open => typeof open === 'boolean', link: nullable(isChat),
  code: nullable(code => isString(code) && /^[A-Z2-9]{8}$/.test(code))});

const PATH = '/api/v1/reminders/';
export const readChoice = (token: string, signal: AbortSignal) => postJson(PATH + 'lookup', {token}, isChoice, signal);
/** The time zone comes from the client's own device, so that nothing arrives at night. */
export const sayYes = (token: string) => postJson(PATH + 'agree', {token, time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone}, isChoice);
export const stopReminders = (token: string) => postJson(PATH + 'stop', {token}, isChoice);

export const isClosedLink = (error: unknown) => error instanceof ApiError && (error.status === 404 || error.status === 422);
export const reminderError = (error: unknown) => error instanceof ApiError && error.status > 0 ? error.message : t('This didn’t work. Check your connection and try again.');
