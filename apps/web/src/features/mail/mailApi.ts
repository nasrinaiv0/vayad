import {ApiError, isArrayOf, isObject, privateJson, type Guard} from '../../lib/api';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import type {components} from '../../schema';
import type {Membership} from '../automation/collection';

type Schema = components['schemas'];
export type MailProvider = Schema['MailProviderStatus']['id'];
export type Mailbox = Schema['MailConnectionView'];
export type Mailboxes = Schema['MailConnections'];

export const MAIL_PROVIDERS: readonly MailProvider[] = ['gmail', 'outlook'];
export const PROVIDER_NAME: Record<MailProvider, string> = {gmail: 'Gmail', outlook: 'Outlook'};
/** Where the provider's consent screen lives, for the button label. */
export const PROVIDER_HOST: Record<MailProvider, string> = {gmail: 'Google', outlook: 'Microsoft'};

const PATH = '/api/v1/mail/connections';
const isProvider = (v: unknown): v is MailProvider => v === 'gmail' || v === 'outlook';

const isMailbox = (v: unknown): v is Mailbox => isObject(v) && isUuid(v.id) && isProvider(v.provider) &&
  typeof v.sender === 'string' && v.sender.length <= 254 && typeof v.ready === 'boolean' &&
  ['connected', 'expired', 'error', 'revoked'].includes(String(v.status)) &&
  typeof v.connected_at === 'string' && Number.isFinite(Date.parse(v.connected_at));

const isMailboxes: Guard<Mailboxes> = (v): v is Mailboxes => isObject(v) && isArrayOf(v.items, isMailbox) &&
  isArrayOf(v.providers, (p): p is Mailboxes['providers'][number] => isObject(p) && isProvider(p.id) && typeof p.available === 'boolean');

const isAuthorization = (v: unknown): v is Schema['MailAuthorization'] => isObject(v) &&
  typeof v.authorization_url === 'string' &&
  /^https:\/\/(accounts\.google\.com|login\.microsoftonline\.com)\//.test(v.authorization_url);

async function mailRequest<T>(member: Membership, url: string, guard: Guard<T>, signal: AbortSignal,
  method: 'GET' | 'POST' = 'GET', body?: unknown): Promise<T> {
  if (!isUuid(member.id) || !member.manage) throw new ApiError('Workspace owner or admin required', 403);
  const token = await assertPersonalSession(member.owner, signal);
  const response = await privateJson(url, token, method, guard, signal, body, member.id);
  await assertPersonalSession(member.owner, signal);
  return response;
}

export const listMailboxes = (member: Membership, signal: AbortSignal) => mailRequest(member, PATH, isMailboxes, signal);

export const authorizeMailbox = (member: Membership, provider: MailProvider, signal: AbortSignal) =>
  mailRequest(member, `${PATH}/${provider}/authorize`, isAuthorization, signal, 'POST', {});

export const completeMailbox = (member: Membership, provider: MailProvider, code: string, state: string, signal: AbortSignal) =>
  mailRequest(member, `${PATH}/${provider}/complete`, isMailbox, signal, 'POST', {code, state});

export const disconnectMailbox = (member: Membership, id: string, signal: AbortSignal) =>
  mailRequest(member, `${PATH}/${id}/disconnect`, isMailbox, signal, 'POST', {});

/** Plain-language reason for a failed mailbox request. */
export function mailError(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Vayad could not reach the server. Check your connection and try again.';
  switch (error.status) {
    case 401: return 'Your session expired. Sign in again to continue.';
    case 403: return 'Only a workspace owner or admin can manage email accounts.';
    case 404: return 'That email account is no longer connected.';
    case 409: return 'This connection request expired. Start again.';
    case 502: return 'The email provider didn’t confirm the connection. Try again.';
    case 503: return 'Email connections aren’t set up on this deployment yet.';
    default: return 'Something went wrong. Try again.';
  }
}
