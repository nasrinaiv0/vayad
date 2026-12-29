import {captureAddition, returnToAddition} from './addAccountReturn';
import {android, androidSessionKey, androidStorage, isVaultBlocked, openAndroidProvider, cancelAndroidProvider, takeAndroidProvider} from '../../utils/android';
import {accountStatus, type Suspended} from './recovery';
import {useCallback, useEffect, useRef, useState} from 'react';
import {isAuthSessionMissingError, type AuthError, type Session, type User} from '@supabase/supabase-js';
import {fixtureWorkspace, sessionRecordPresent, validSession, workspace} from '../../utils/supabase/client';
import {priceAtCurrencyPrecision, type Draft} from '../../lib/draft';
import {currencyDigits, isDraftCurrency, isLegacyCurrency} from '../../lib/markets';
import {isObject, observeSessionDenial} from '../../lib/api';
import {storeBeforeLock} from '../../lib/deviceRecords';
import {forgetAccount, leaveForGood} from '../../lib/leftRecords';
import {assertPersonalSession, isUuid} from '../../lib/personalRecords';
import {parseSignInReturn, signInFailure, type SignInReturn} from './signInReturn';
export type {SignInReturn} from './signInReturn';

/* Private, owner-scoped storage. Row-level security limits every query to the signed-in user. */

export function hasSecondFactor(session: Session): boolean {
  const encoded = session.access_token.split('.')[1];
  if (!encoded) return false;
  try {
    const claims: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return !!claims && typeof claims === 'object' && 'aal' in claims && claims.aal === 'aal2';
  } catch { return false; }
}

/** Never mount owner data from a cookie alone. Ignore late checks after logout or account changes. */
export function useWorkspaceIdentity(signedOutPath = '/#signin') {
  const [suspended,setSuspended] = useState<Suspended | null>(null);
  const [ready,setReady] = useState(false);
  const accepted = useRef<Session | null>(null);
  const hasCurrentSession = useCallback((owner: string) => validSession(accepted.current, owner), []);
  const [session, setSession] = useState<Session | null>(null);
  const [resolved, setResolved] = useState(workspace === null);
  const [rejection, setRejection] = useState(0);
  const [unavailable, setUnavailable] = useState<'denied' | 'network' | null>(null);
  useEffect(() => {
    const client = workspace;
    if (!client) return;
    let generation = 0;
    let expiry: number | undefined;
    let denied: string | undefined;
    let verifying: string | undefined;
    const stopObserving = observeSessionDenial((token,status) => {
      if (fixtureWorkspace || (accepted.current?.access_token !== token && verifying !== token)) return;
      // The SDK may already be using a replacement token before getUser
      // completes. Lock the editor immediately in either case. Only invalidate
      // the in-flight check if its own grant was rejected.
      if (verifying === token) {
        verifying = undefined;
        generation++;
      }
      window.clearTimeout(expiry);
      denied = token;
      storeBeforeLock();
      accepted.current = null;
      setUnavailable('denied');
      if (status === 423) location.reload();
    });
    function accept(next: Session | null) {
      verifying = undefined;
      window.clearTimeout(expiry);
      accepted.current = next;
      if (next) setRejection(0); else { setSuspended(null); setReady(false); }
      setSession(next);
      setResolved(true);
      denied = undefined;
      setUnavailable(null);
      if (next && !fixtureWorkspace) checkAccess();
    }
    function checkAccess() {
      const verified = accepted.current;
      if (!verified || fixtureWorkspace) return;
      window.clearTimeout(expiry);
      if (!sessionRecordPresent()) {
        generation++;
        history.replaceState(null, '', signedOutPath);
        accept(null);
        return;
      }
      const remaining = (verified.expires_at ?? 0) * 1000 - Date.now();
      if (!(remaining > 0)) {
        // Preserve the draft while the provider retries a refresh. Only a newly
        // verified, current session may reopen the editor.
        storeBeforeLock();
        accepted.current = null;
        setUnavailable('network');
        return;
      }
      expiry = window.setTimeout(checkAccess, Math.min(remaining, 2_147_483_647));
    }
    const subscription = client.auth.onAuthStateChange((event, next) => {
      if (next && next.access_token === denied) return;
      const current = ++generation;
      verifying = next?.access_token;
      if (!next) {
        if (event === 'SIGNED_OUT') {
          // Rejecting an unverified session also emits SIGNED_OUT. Keep a
          // deletion retry in existing-account mode until the owner logs out.
          const retryDeletion = !accepted.current && location.hash === '#settings/delete';
          accept(null);
          if (!fixtureWorkspace && !retryDeletion) history.replaceState(null, '', signedOutPath);
        } else void signInRedirect.then(() => { if (current === generation) accept(null); });
        return;
      }
      if (fixtureWorkspace) { accept(next); return; }
      const verified = accepted.current;
      if (verified?.access_token === next.access_token && event === 'SIGNED_IN' && validSession(verified,next.user.id)) {
        accept(verified);
        return;
      }
      if (verified?.user.id !== next.user?.id) {
        accepted.current = null;
        setResolved(false);
      }
      // Do not hold the Supabase auth callback lock during network I/O.
      void Promise.resolve().then(async () => {
        const {data, error} = await client.auth.getUser(next.access_token);
        // A remote revocation emits SIGNED_OUT inside getUser. Only that immediate
        // transition can remove the revoked owner's records, never a later login.
        if (isAuthSessionMissingError(error) && generation === current + 1 && !accepted.current && !verifying) {
          forgetAccount(next.user.id);
        }
        if (generation !== current) return;
        if (error || !data.user || data.user.is_anonymous || data.user.id !== next.user?.id) {
          if (error && error.status !== 401 && error.status !== 403 && error.status !== 404) throw error;
          // A fast rejection can batch the pending and resolved renders. Give
          // every denial a fresh form even when the loading view never mounted.
          setRejection(current);
          // The account is gone, so nobody can come back for its records.
          if (error?.code === 'user_not_found') forgetAccount(next.user.id);
          accept(null);
          await client.auth.signOut({scope:'local'});
          return;
        }
        let grant = next;
        // Supabase can emit the raw MFA response without the expiry that it
        // persisted. Only accept the matching saved grant, never extend it.
        if (event === 'MFA_CHALLENGE_VERIFIED' && !next.expires_at) {
          const saved = (await client.auth.getSession()).data.session;
          if (generation !== current) return;
          if (!validSession(saved, data.user.id) || saved.access_token !== next.access_token) throw new Error();
          grant = saved;
        }
        const challenge = data.user.factors?.some(factor => factor.status === 'verified') && !hasSecondFactor(next);
        const status = challenge ? null : await accountStatus(next.access_token);
        if (generation !== current) return;
        const locked = status && status.status !== 'active' ? status : null;
        if (locked) forgetAccount(data.user.id);
        setSuspended(locked);
        setReady(status?.status === 'active' && status.ready);
        accept({...grant, user:data.user});
      }).catch(() => {
        if (generation !== current) return;
        verifying = undefined;
        accepted.current = null;
        setUnavailable('network');
      });
    });
    const restore = (event: PageTransitionEvent) => { if (event.persisted) location.reload(); else checkAccess(); };
    const events = ['focus', 'popstate', 'hashchange'];
    for (const name of events) window.addEventListener(name,checkAccess);
    document.addEventListener('visibilitychange',checkAccess);
    window.addEventListener('pageshow', restore);
    return () => {
      generation++;
      accepted.current = null;
      window.clearTimeout(expiry);
      for (const name of events) window.removeEventListener(name,checkAccess);
      document.removeEventListener('visibilitychange',checkAccess);
      stopObserving();
      subscription.data.subscription.unsubscribe();
      window.removeEventListener('pageshow', restore);
    };
  }, [signedOutPath]);
  const user = session?.user ?? null;
  const challenge = session && user?.factors?.some(factor => factor.status === 'verified') && !hasSecondFactor(session);
  return {hasCurrentSession, suspended, ready, user: challenge ? null : user, challengeFor: challenge ? session.user.id : null, resolved, unavailable, rejection, setRejection};
}

export const privateStorageConfigured = workspace !== null;

/** What tells saved drafts apart in a list. */
export interface DraftSummary {client: string; number: string; total: string}
/** Reads only those three values. A page can hold 50 drafts, and each whole document can be large. */
export const DRAFT_SUMMARY: string = 'draft_id,client:snapshot->content->>client_name,number:snapshot->content->>draft_number,total:snapshot->totals->>total';
export function draftSummary(row: Record<string, unknown>): DraftSummary | undefined {
  const {client, number, total} = row;
  return typeof total === 'string' && /^(0|[1-9]\d{0,16})(\.\d{1,4})?$/.test(total)
    ? {client: typeof client === 'string' ? client.trim() : '', number: typeof number === 'string' ? number.trim() : '', total} : undefined;
}

export interface SavedDraft {
  id: string;
  created_at: string;
  currency: string;
  complete?: boolean;
  earlier?: boolean;
  summary?: DraftSummary;
  items: Array<{quantity: string; unit_price: string}>;
}

function isSavedDraft(row: unknown): row is SavedDraft {
  if (!row || typeof row !== 'object') return false;
  const d = row as Partial<SavedDraft>;
  return typeof d.id === 'string' && typeof d.created_at === 'string' && Number.isFinite(Date.parse(d.created_at)) &&
    isDraftCurrency(d.currency) && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 50 &&
    d.items.every(x => x && typeof x.quantity === 'string' && typeof x.unit_price === 'string' &&
      /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(x.quantity) && Number(x.quantity) > 0 &&
      /^(0|[1-9]\d{0,8})(\.\d{1,4})?$/.test(x.unit_price) &&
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
          client.from('invoice_draft_snapshots').select(DRAFT_SUMMARY).eq('owner_id', owner)
            .in('draft_id', ids).abortSignal(signal),
          client.from('invoice_draft_snapshots').select('previous_draft_id').eq('owner_id', owner)
            .in('previous_draft_id', ids).abortSignal(signal),
        ]);
        signal.throwIfAborted();
        if (owned.error || successors.error) throw owned.error ?? successors.error;
        const documents: unknown[] = owned.data ?? [];
        const complete = new Map(documents.filter(isObject).map(row => [row.draft_id, draftSummary(row)]));
        const superseded = new Set((successors.data ?? []).filter(isObject).map(row => row.previous_draft_id));
        for (const row of rows) {
          const earlier = superseded.has(row.id);
          // Only the archive UI exposes earlier revisions. Automation and other
          // pickers must continue to offer current drafts exclusively.
          const summary = complete.get(row.id);
          if (!earlier || folder) drafts.set(row.id, {...row, complete: complete.has(row.id), earlier, ...(summary && {summary})});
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

/* ---- Sign-in: providers and email codes ------------------------- */

export type OAuthProvider = 'apple' | 'google';
const returnUrl = () => window.location.origin + '/';

/** Invalidate even a native result already in flight when Back or another method wins. */
export async function cancelProviderAttempt() {
  if (android) { androidAttempt++; await cancelAndroidProvider(); }
}

export async function signInWithProvider(provider: OAuthProvider): Promise<boolean> {
  if (!workspace || exchanging) return false;
  if (android) {
    androidAttempt++;
    return openAndroidProvider(provider);
  }
  const {error} = await workspace.auth.signInWithOAuth({provider, options: {
    redirectTo: returnUrl(), ...(provider === 'apple' ? {scopes: 'name email'} : {queryParams:{prompt:'select_account'}}),
  }});
  return !error;
}

/** Why an email sign-in step failed, from Supabase Auth's error code (never its raw message). */
export type EmailAuthFailure = 'rate-limited' | 'invalid-address' | 'email-unavailable' | 'disabled' | 'code-wrong' | 'unknown';
export type EmailAuthResult = {ok: true} | {ok: false; reason: EmailAuthFailure};

function failureFrom(error: AuthError): EmailAuthFailure {
  switch (error.code) {
    case 'over_email_send_rate_limit': case 'over_request_rate_limit': return 'rate-limited';
    case 'email_address_invalid': case 'validation_failed': return 'invalid-address';
    // Supabase's built-in sender only mails project members; a failing custom SMTP reports unexpected_failure.
    case 'email_address_not_authorized': case 'unexpected_failure': case 'hook_timeout': case 'hook_timeout_after_retry': return 'email-unavailable';
    case 'email_provider_disabled': case 'otp_disabled': case 'signup_disabled': return 'disabled';
    // The service answers a mistyped code, a used one and an expired one the same way.
    case 'otp_expired': return 'code-wrong';
    default:
      if (error.status === 429) return 'rate-limited';
      if (error.status !== undefined && error.status >= 500) return 'email-unavailable';
      return 'unknown';
  }
}

export function emailResult(error: AuthError | null): EmailAuthResult {
  if (!error) return {ok: true};
  const reason = failureFrom(error);
  // The code and status (no address, no message text) help diagnose delivery setup from the console.
  if (reason === 'unknown' || reason === 'email-unavailable') console.warn('Email sign-in failed', {code: error.code, status: error.status});
  return {ok: false, reason};
}

/** Sends a 6-digit code and a sign-in link; creates the account on first use. */
export async function sendEmailCode(email: string, existingOnly = false): Promise<EmailAuthResult> {
  if (!workspace) return {ok: false, reason: 'disabled'};
  if (exchanging) return {ok:false,reason:'unknown'};
  if (android) androidAttempt++;
  await cancelAndroidProvider();
  const {error} = await workspace.auth.signInWithOtp({email, options: {shouldCreateUser: !existingOnly, emailRedirectTo: returnUrl() + (existingOnly ? '?request=delete-account' : '')}});
  return emailResult(error);
}

export async function verifyEmailCode(email: string, token: string): Promise<EmailAuthResult> {
  if (!workspace) return {ok: false, reason: 'disabled'};
  const {error} = await workspace.auth.verifyOtp({email, token, type: 'email'});
  if (error?.status === 403) return {ok: false, reason: 'code-wrong'};
  return emailResult(error);
}

/** Apple, Google and email-link sign-ins come back with ?code= (PKCE). The client does not read URLs
 * itself, so the code is exchanged here exactly once, and removed from the address bar first. */
async function completeSignInRedirect(): Promise<SignInReturn> {
  const parsed = parseSignInReturn(window.location.href);
  if (parsed.kind === 'none') return 'none';
  window.history.replaceState(window.history.state, '', window.location.origin + parsed.path);
  if (captureAddition(parsed.kind==='code' ? parsed.code : null)) return 'none';
  if (parsed.kind !== 'code') return parsed.kind;
  try {
    if (workspace) {
      const {error} = await workspace.auth.exchangeCodeForSession(parsed.code);
      if (!error) return 'signed-in';
      return signInFailure(error.code);
    }
    return 'failed';
  } finally {
    // A bare callback belongs to the sign-in page. The account gate routes verified
    // sessions to Home and leaves an existing deletion or other deep link intact.
    if (!location.hash) history.replaceState(history.state, '', location.pathname + location.search + '#signin');
  }
}

// Capacitor delivers the cold-start intent before React mounts and signals warm
// returns without exposing any credential in a browser event or the WebView URL.
let exchanging = false;
// Native cancellation clears the verifier, but a bridge response can already be on its way.
let androidAttempt = 0;
async function completeAndroidReturn(attempt:number): Promise<SignInReturn> {
  if (!workspace || !androidStorage || exchanging) return 'none';
  const result = await takeAndroidProvider();
  if (attempt !== androidAttempt || !result || (!result.retry && !result.code)) return 'none';
  if (exchanging || location.hash==='#settings/delete') return 'none';
  exchanging = true;
  const key = androidSessionKey + '-code-verifier';
  try {
    const {data, error} = await workspace.auth.getSession();
    if (attempt !== androidAttempt || isVaultBlocked() || error) return 'none';
    if (data.session) {
      if (validSession(data.session,data.session.user.id)) {
        returnToAddition(data.session.user.id, result.code && result.verifier && /^[a-zA-Z0-9_-]{43}$/.test(result.verifier)
          ? {code:result.code, verifier:result.verifier} : null);
      }
      return 'none';
    }
    if (!result.code || !result.verifier || !/^[a-zA-Z0-9_-]{43}$/.test(result.verifier)) return 'denied';
    // Restore the SDK's in-memory PKCE slot only for this one native exchange.
    await androidStorage.setItem(key, JSON.stringify(result.verifier));
    const reply = await workspace.auth.exchangeCodeForSession(result.code);
    if (reply.error) return signInFailure(reply.error.code);
    return reply.data.session ? 'signed-in' : 'failed';
  } finally {
    await androidStorage.removeItem(key);
    exchanging = false;
  }
}

async function androidReturn(): Promise<SignInReturn> {
  const attempt = androidAttempt;
  const result = await completeAndroidReturn(attempt).catch(()=>'failed' as const);
  if (attempt !== androidAttempt) return 'none';
  if (result !== 'none' && result !== 'signed-in') {
    if (!location.hash) history.replaceState(history.state, '', '/#signin');
    window.dispatchEvent(new CustomEvent('vayadProviderFailed'));
  }
  return result;
}

if (android) window.addEventListener('vayadProviderReturn', () => void androidReturn());

export const signInRedirect: Promise<SignInReturn> =
  typeof window === 'undefined' ? Promise.resolve('none') : android ? androidReturn() : completeSignInRedirect().catch(() => 'failed' as const);

/** Ends the sign-in. What the account keeps on this device stays, locked, for when the same person signs in again. */
export async function endSignIn(): Promise<boolean> {
  if (!workspace) return false;
  if (android) androidAttempt++;
  const {error} = await workspace.auth.signOut({scope: 'local'});
  return !error && !isVaultBlocked();
}

/** Logs out, and takes what the account keeps on this device. Every place that offers this says so first. */
export const signOut = (owner: string): Promise<boolean> => leaveForGood(owner, endSignIn);

/** Premium may remember a place, never a second credential or the outgoing workspace. */
export const switchPremiumAccount = (owner: string): Promise<boolean> => leaveForGood(owner, endSignIn, true);
