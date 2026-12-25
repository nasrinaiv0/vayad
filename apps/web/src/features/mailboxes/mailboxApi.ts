import {useCallback, useEffect, useState} from 'react';
import {ApiError, hasFields, isArrayOf, isObject, isString, type Guard} from '../../lib/api';
import {isUuid, personalRequest} from '../../lib/personalRecords';
import type {components} from '../../schema';

type Schema = components['schemas'];
export type Mailbox = Schema['MailboxView'];
export type MailboxList = Schema['Mailboxes'];
export type Disconnected = Schema['Disconnected'];
export type MailboxProvider = Mailbox['provider'];
export type OAuthProvider = Schema['MailProviderStatus']['id'];
export type PasswordProvider = Schema['PasswordMailbox']['provider'];
export type PasswordDetails = Schema['PasswordMailbox'];

export const MAILBOX_NAME: Record<MailboxProvider, string> = {
  gmail: 'Gmail', outlook: 'Outlook', yahoo: 'Yahoo Mail', icloud: 'iCloud Mail', other: 'Another mailbox',
};
export const usesSignIn = (provider: MailboxProvider): provider is OAuthProvider => provider === 'gmail' || provider === 'outlook';

/** A mail server's name. */
export const HOST = /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
const PATH = '/api/v1/mailboxes';
const isProvider = (v: unknown): v is MailboxProvider => typeof v === 'string' && Object.hasOwn(MAILBOX_NAME, v);
const isBool = (v: unknown) => typeof v === 'boolean';
export const isMailbox: Guard<Mailbox> = (v): v is Mailbox => isObject(v) && isUuid(v.id) && isProvider(v.provider) &&
  isString(v.address) && v.address.length <= 254 && isBool(v.ready) && isString(v.connected_at) && Number.isFinite(Date.parse(v.connected_at)) && (v.reads_version == null || isString(v.reads_version));
const isList: Guard<MailboxList> = (v): v is MailboxList => isObject(v) && isArrayOf(v.items, isMailbox) &&
  isArrayOf(v.providers, (p): p is MailboxList['providers'][number] => hasFields(p, {id: isProvider, available: isBool}));
const isDisconnected: Guard<Disconnected> = (v): v is Disconnected => isObject(v) && isBool(v.withdrawn) && isList(v);
const isAuthorization: Guard<Schema['MailAuthorization']> = (v): v is Schema['MailAuthorization'] => isObject(v) &&
  isString(v.authorization_url) && /^https:\/\/(accounts\.google\.com|login\.microsoftonline\.com)\//.test(v.authorization_url);

export const listMailboxes = (owner: string, signal: AbortSignal) => personalRequest(owner, PATH, 'GET', isList, signal);
export const authorizeMailbox = (owner: string, provider: OAuthProvider, signal: AbortSignal, followUps?: string) =>
  personalRequest(owner, `${PATH}/${provider}/authorize`, 'POST', isAuthorization, signal, followUps ? {follow_ups: followUps} : {});
// Never cancelled: the service uses up the one-time sign-in, or stores the mailbox, even if the page moves on.
export const completeMailbox = (owner: string, provider: OAuthProvider, code: string, state: string) =>
  personalRequest(owner, `${PATH}/${provider}/complete`, 'POST', isMailbox, new AbortController().signal, {code, state});
export const connectPassword = (owner: string, details: PasswordDetails) =>
  personalRequest(owner, `${PATH}/password`, 'POST', isMailbox, new AbortController().signal, details);
export const disconnectMailbox = (owner: string, id: string) =>
  personalRequest(owner, `${PATH}/${id}/disconnect`, 'POST', isDisconnected, new AbortController().signal, {});

/** The service words each refusal for the person. A lost connection leaves the result unknown. */
export function mailboxError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Vayad couldn’t reach the server. Check your connection and try again.';
  if (error.status === 401) return 'Your session expired. Sign in again to continue.';
  return error.status === 0 ? 'Vayad didn’t get an answer. Check your mailboxes before you try again.' : error.message;
}

export type MailboxesState = {status: 'loading'} | {status: 'error'; message: string} | {status: 'ready'; data: MailboxList};

/** A signed-in person's mailboxes. `owner` is null until there is a reason to ask. */
export function useMailboxes(owner: string | null) {
  const [state, setState] = useState<MailboxesState>({status: 'loading'});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!owner) return undefined;
    const controller = new AbortController();
    setState(current => current.status === 'ready' ? current : {status: 'loading'});
    listMailboxes(owner, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({status: 'ready', data}); })
      .catch((error: unknown) => { if (!controller.signal.aborted) setState({status: 'error', message: mailboxError(error)}); });
    return () => controller.abort();
  }, [owner, attempt]);
  return {state, reload: useCallback(() => setAttempt(n => n + 1), []), replace: useCallback((data: MailboxList) => setState({status: 'ready', data}), [])};
}
