import {useEffect, useState} from 'react';
import type {AuthError, Session, User} from '@supabase/supabase-js';
import {fixtureWorkspace, workspace} from '../../utils/supabase/client';
import {priceAtCurrencyPrecision, type Draft} from '../../lib/draft';
import {currencyDigits, isDraftCurrency, isLegacyCurrency} from '../../lib/markets';
import {isObject} from '../../lib/api';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';

/* Private, owner-scoped storage. Row-level security limits every query to the signed-in user. */

function hasSecondFactor(session: Session): boolean {
  const encoded = session.access_token.split('.')[1];
  if (!encoded) return false;
  try {
    const claims: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return !!claims && typeof claims === 'object' && 'aal' in claims && claims.aal === 'aal2';
  } catch { return false; }
}

/** Never mount owner data from a cookie alone. Ignore late checks after logout or account changes. */
export function useWorkspaceIdentity() {
  const [session, setSession] = useState<Session | null>(null);
  const [resolved, setResolved] = useState(workspace === null);
  const [unavailable, setUnavailable] = useState(false);
  useEffect(() => {
    const client = workspace;
    if (!client) return;
    let generation = 0;
    let verified: Session | null = null;
    function accept(next: Session | null) {
      verified = next;
      setSession(next);
      setResolved(true);
      setUnavailable(false);
    }
    const subscription = client.auth.onAuthStateChange((event, next) => {
      const current = ++generation;
      if (!next) {
        if (event === 'SIGNED_OUT') {
          accept(null);
          if (!fixtureWorkspace) history.replaceState(null, '', '/#signin');
        } else void signInRedirect.then(() => { if (current === generation) accept(null); });
        return;
      }
      if (fixtureWorkspace) { accept(next); return; }
      if (verified?.access_token === next.access_token && event === 'SIGNED_IN') {
        accept(verified);
        return;
      }
      if (verified?.user.id !== next.user.id) setResolved(false);
      // Do not hold the Supabase auth callback lock during network I/O.
      void Promise.resolve().then(async () => {
        const {data, error} = await client.auth.getUser(next.access_token);
        if (generation !== current) return;
        if (error || data.user.id !== next.user.id) {
          if (error && error.status !== 401 && error.status !== 403 && error.status !== 404) throw error;
          accept(null);
          await client.auth.signOut({scope:'local'});
          return;
        }
        accept({...next, user:data.user});
      }).catch(() => { if (generation === current) setUnavailable(true); });
    });
    const restore = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); };
    window.addEventListener('pageshow', restore);
    return () => {
      generation++;
      subscription.data.subscription.unsubscribe();
      window.removeEventListener('pageshow', restore);
    };
  }, []);
  const user = session?.user ?? null;
  const challenge = session && user?.factors?.some(factor => factor.status === 'verified') && !hasSecondFactor(session);
  return {user: challenge ? null : user, challengeFor: challenge ? session.user.id : null, resolved, unavailable};
}

export const privateStorageConfigured = workspace !== null;

export interface SavedDraft {
  id: string;
  created_at: string;
  currency: string;
  complete?: boolean;
  earlier?: boolean;
  items: Array<{quantity: string; unit_price: string}>;
}

function isSavedDraft(row: unknown): row is SavedDraft {
  if (!row || typeof row !== 'object') return false;
  const d = row as Partial<SavedDraft>;
  return typeof d.id === 'string' && typeof d.created_at === 'string' && Number.isFinite(Date.parse(d.created_at)) &&
    isDraftCurrency(d.currency) && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 50 &&
    d.items.every(x => x && typeof x.quantity === 'string' && typeof x.unit_price === 'string' &&
      /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(x.quantity) && Number(x.quantity) > 0 &&
      /^(0|[1-9]\d{0,6})(\.\d{1,4})?$/.test(x.unit_price) &&
      (x.unit_price.split('.')[1]?.length ?? 0) <= (currencyDigits(d.currency ?? '') ?? 0));
}

export type DraftsState = {status: 'idle'} | {status: 'loading'} | {status: 'error'} |
  {status: 'ready'; rows: SavedDraft[]; hasMore: boolean};
const DRAFT_PAGE_SIZE = 50;

export type DraftFolder = 'active' | 'archived';

/** Only change list membership. Stored revisions and recurring rules remain untouched. */
export async function setDraftArchived(owner:string, id:string, archived:boolean, signal:AbortSignal) {
  if (!workspace || !isUuid(id)) throw new Error('Draft unavailable');
  const token = await assertPersonalSession(owner, signal);
  const archive = workspace.from('invoice_draft_archive');
  const query = archived ? archive.insert({draft_id:id}) : archive.delete().eq('owner_id',owner).eq('draft_id',id);
  const {error, data} = await query.select('draft_id').setHeader('Authorization','Bearer '+token).abortSignal(signal);
  await assertPersonalSession(owner, signal);
  if (error || data?.length !== 1 || data[0]?.draft_id !== id) throw new Error('Archive update unavailable');
}

export function useSavedDrafts(user: User | null, refresh = 0, includeComplete = false, pages = 1, folder?:DraftFolder): DraftsState {
  const [state, setState] = useState<DraftsState>({status: 'idle'});
  const owner = user?.id;
  useEffect(() => {
    if (!workspace || !owner) { setState({status: 'idle'}); return undefined; }
    const client = workspace;
    const controller = new AbortController();
    const {signal} = controller;
    setState({status: 'loading'});

    async function load() {
      const drafts = new Map<string, SavedDraft>();
      let hasMore = true;
      for (let page = 0; page < pages && hasMore; page++) {
        const start = page * DRAFT_PAGE_SIZE;
        // Filter in PostgreSQL before paginating. Recurring rule sources still see both folders.
        const fields: string = folder ? 'id,created_at,currency,items,archive:invoice_draft_archive(draft_id)' : 'id,created_at,currency,items';
        const query = client.from('invoice_drafts').select(fields).eq('owner_id', owner);
        if (folder === 'active') query.is('archive',null);
        if (folder === 'archived') query.not('archive','is',null);
        const {data, error} = await query
          .order('created_at', {ascending: false}).order('id', {ascending: false})
          .range(start, start + DRAFT_PAGE_SIZE - 1).abortSignal(signal);
        signal.throwIfAborted();
        if (error) throw error;
        hasMore = data?.length === DRAFT_PAGE_SIZE;
        const raw: unknown[] = data ?? [];
        const rows = raw.filter(isSavedDraft);
        if (!includeComplete || !rows.length) {
          rows.forEach(row => drafts.set(row.id, row));
          continue;
        }
        const ids = rows.map(row => row.id);
        const [owned, successors] = await Promise.all([
          client.from('invoice_draft_snapshots').select('draft_id').eq('owner_id', owner)
            .in('draft_id', ids).abortSignal(signal),
          client.from('invoice_draft_snapshots').select('previous_draft_id').eq('owner_id', owner)
            .in('previous_draft_id', ids).abortSignal(signal),
        ]);
        signal.throwIfAborted();
        if (owned.error || successors.error) throw owned.error ?? successors.error;
        const complete = new Set((owned.data ?? []).filter(isObject).map(row => row.draft_id));
        const superseded = new Set((successors.data ?? []).filter(isObject).map(row => row.previous_draft_id));
        for (const row of rows) {
          const earlier = superseded.has(row.id);
          // Only the archive UI exposes earlier revisions. Automation and other
          // pickers must continue to offer current drafts exclusively.
          if (!earlier || folder) drafts.set(row.id, {...row, complete: complete.has(row.id), earlier});
        }
      }
      if (!signal.aborted) setState({status: 'ready', rows: [...drafts.values()], hasMore});
    }

    void load().catch(() => { if (!signal.aborted) setState({status: 'error'}); });
    return () => controller.abort();
  }, [owner, refresh, includeComplete, pages, folder]);
  return state;
}

/** Saved drafts keep currency, quantities and unit prices (the stored schema); text stays on device. */
export async function saveDraft(owner: string, id: string, draft: Draft, signal: AbortSignal): Promise<void> {
  if (!workspace || !isLegacyCurrency(draft.currency)) throw new Error('Legacy draft storage is unavailable for this currency');
  const token = await assertPersonalSession(owner, signal);
  const items = draft.lines.map(line => ({quantity: line.quantity.trim(), unit_price: priceAtCurrencyPrecision(line.unit_price.trim(), draft.currency)}));
  const {error} = await workspace.from('invoice_drafts').insert({id, currency: draft.currency, items})
    .setHeader('Authorization', 'Bearer ' + token).abortSignal(signal);
  if (error?.code === '23505') {
    const retry = await workspace.from('invoice_drafts').select('id,created_at,currency,items').eq('id', id)
      .eq('owner_id', owner).setHeader('Authorization', 'Bearer ' + token).abortSignal(signal).maybeSingle();
    if (retry.error || !isSavedDraft(retry.data) || retry.data.currency !== draft.currency ||
      retry.data.items.length !== items.length || !retry.data.items.every((item, index) =>
        item.quantity === items[index]?.quantity && item.unit_price === items[index]?.unit_price)) throw error;
  } else if (error) {
    throw error;
  }
  await assertPersonalSession(owner, signal);
}

/* ---- Passwordless sign-in: Apple, Google, or an emailed code/link ---------------------------------- */

export type OAuthProvider = 'apple' | 'google';
const returnUrl = () => window.location.origin + '/';

export async function signInWithProvider(provider: OAuthProvider): Promise<boolean> {
  if (!workspace) return false;
  const {error} = await workspace.auth.signInWithOAuth({provider, options: {
    redirectTo: returnUrl(), ...(provider === 'apple' ? {scopes: 'name email'} : {queryParams:{prompt:'select_account'}}),
  }});
  return !error;
}

/** Why an email sign-in step failed, from Supabase Auth's error code (never its raw message). */
export type EmailAuthFailure = 'rate-limited' | 'invalid-address' | 'email-unavailable' | 'disabled' | 'code-expired' | 'code-wrong' | 'unknown';
export type EmailAuthResult = {ok: true} | {ok: false; reason: EmailAuthFailure};

function failureFrom(error: AuthError): EmailAuthFailure {
  switch (error.code) {
    case 'over_email_send_rate_limit': case 'over_request_rate_limit': return 'rate-limited';
    case 'email_address_invalid': case 'validation_failed': return 'invalid-address';
    // Supabase's built-in sender only mails project members; a failing custom SMTP reports unexpected_failure.
    case 'email_address_not_authorized': case 'unexpected_failure': case 'hook_timeout': case 'hook_timeout_after_retry': return 'email-unavailable';
    case 'email_provider_disabled': case 'otp_disabled': case 'signup_disabled': return 'disabled';
    case 'otp_expired': return 'code-expired';
    default:
      if (error.status === 429) return 'rate-limited';
      if (error.status !== undefined && error.status >= 500) return 'email-unavailable';
      return 'unknown';
  }
}

function result(error: AuthError | null): EmailAuthResult {
  if (!error) return {ok: true};
  const reason = failureFrom(error);
  // The code and status (no address, no message text) help diagnose delivery setup from the console.
  if (reason === 'unknown' || reason === 'email-unavailable') console.warn('Email sign-in failed', {code: error.code, status: error.status});
  return {ok: false, reason};
}

/** Sends a 6-digit code and a sign-in link; creates the account on first use. */
export async function sendEmailCode(email: string, existingOnly = false): Promise<EmailAuthResult> {
  if (!workspace) return {ok: false, reason: 'disabled'};
  const {error} = await workspace.auth.signInWithOtp({email, options: {shouldCreateUser: !existingOnly, emailRedirectTo: returnUrl() + (existingOnly ? '?request=delete-account' : '')}});
  return result(error);
}

export async function verifyEmailCode(email: string, token: string): Promise<EmailAuthResult> {
  if (!workspace) return {ok: false, reason: 'disabled'};
  const {error} = await workspace.auth.verifyOtp({email, token, type: 'email'});
  if (error && error.code !== 'otp_expired' && error.status === 403) return {ok: false, reason: 'code-wrong'};
  return result(error);
}

/** Apple, Google and email-link sign-ins come back with ?code= (PKCE). The client does not read URLs
 * itself, so the code is exchanged here exactly once, and removed from the address bar first. */
async function completeSignInRedirect(): Promise<SignInReturn> {
  const url = new URL(window.location.href);
  // Email links that fail at the auth server return the error in the fragment: #error=…&error_code=…
  const fragment = new URLSearchParams(url.hash.slice(1));
  const code = url.searchParams.get('code');
  const errorKeys = ['error', 'error_code', 'error_description'];
  const fragmentError = errorKeys.some(key => fragment.has(key));
  const failed = fragmentError || errorKeys.some(key => url.searchParams.has(key));
  const expired = (fragment.get('error_code') ?? url.searchParams.get('error_code')) === 'otp_expired';
  if (!code && !failed) return 'none';
  const deleting = url.searchParams.get('request') === 'delete-account';
  if (deleting) {
    url.searchParams.delete('request');
    url.hash = '#settings/delete';
  } else if (failed) url.hash = '#signin';
  for (const key of ['code', 'error', 'error_code', 'error_description', 'state']) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  if (expired) return 'expired';
  if (failed || !code || !workspace) return 'failed';
  const {error} = await workspace.auth.exchangeCodeForSession(code);
  if (error && !deleting) window.history.replaceState(null, '', '#signin');
  return error ? 'failed' : 'signed-in';
}

export type SignInReturn = 'none' | 'signed-in' | 'failed' | 'expired';
export const signInRedirect: Promise<SignInReturn> =
  typeof window === 'undefined' ? Promise.resolve('none') : completeSignInRedirect().catch(() => 'failed' as const);

export async function signOut(): Promise<boolean> {
  if (!workspace) return false;
  const {error} = await workspace.auth.signOut({scope: 'local'});
  return !error;
}
