import {useEffect, useState} from 'react';
import type {AuthError, Session, User} from '@supabase/supabase-js';
import {workspace} from '../../utils/supabase/client';
import type {Draft} from '../../lib/draft';

/* Private, owner-scoped storage. Row-level security limits every query to the signed-in user. */

function hasSecondFactor(session: Session): boolean {
  const encoded = session.access_token.split('.')[1];
  if (!encoded) return false;
  try {
    const claims: unknown = JSON.parse(atob(encoded.replace(/-/g, '+').replace(/_/g, '/')));
    return !!claims && typeof claims === 'object' && 'aal' in claims && claims.aal === 'aal2';
  } catch { return false; }
}

export function useWorkspaceIdentity() {
  const [session, setSession] = useState<Session | null>(null);
  useEffect(() => {
    const subscription = workspace?.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => subscription?.data.subscription.unsubscribe();
  }, []);
  const user = session?.user ?? null;
  if (session && user?.factors?.some(factor => factor.status === 'verified') && !hasSecondFactor(session)) {
    return {user: null, challengeFor: user.id};
  }
  return {user, challengeFor: null};
}

export const privateStorageConfigured = workspace !== null;

export interface SavedDraft {
  id: string;
  created_at: string;
  /** ISO 4217 code: PHP, USD or EUR from the older save; any priceable currency from complete drafts. */
  currency: string;
  items: Array<{quantity: string; unit_price: string}>;
}

function isSavedDraft(row: unknown): row is SavedDraft {
  if (!row || typeof row !== 'object') return false;
  const d = row as Partial<SavedDraft>;
  return typeof d.id === 'string' && typeof d.created_at === 'string' && Number.isFinite(Date.parse(d.created_at)) &&
    /^[A-Z]{3}$/.test(d.currency ?? '') && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 100 &&
    d.items.every(x => x && typeof x.quantity === 'string' && typeof x.unit_price === 'string' &&
      /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(x.quantity) && !/^0(\.0+)?$/.test(x.quantity) &&
      /^(0|[1-9]\d{0,8})(\.\d{1,4})?$/.test(x.unit_price));
}

export type DraftsState = {status: 'idle'} | {status: 'loading'} | {status: 'error'} | {status: 'ready'; rows: SavedDraft[]};

export function useSavedDrafts(user: User | null, refresh = 0): DraftsState {
  const [state, setState] = useState<DraftsState>({status: 'idle'});
  useEffect(() => {
    if (!workspace || !user) { setState({status: 'idle'}); return undefined; }
    const controller = new AbortController();
    setState({status: 'loading'});
    void workspace.from('invoice_drafts').select('id,created_at,currency,items').order('created_at', {ascending: false}).limit(50)
      .abortSignal(controller.signal).then(({data, error}) => {
        if (controller.signal.aborted) return;
        setState(error ? {status: 'error'} : {status: 'ready', rows: (data ?? []).filter(isSavedDraft)});
      });
    return () => controller.abort();
  }, [user, refresh]);
  return state;
}

/** Saved drafts keep currency, quantities and unit prices (the stored schema); text stays on device. */
export async function saveDraft(id: string, draft: Draft): Promise<void> {
  if (!workspace) throw new Error('Private storage is not configured');
  const {error} = await workspace.from('invoice_drafts').insert({
    id, currency: draft.currency,
    items: draft.lines.map(line => ({quantity: line.quantity.trim(), unit_price: line.unit_price.trim()})),
  });
  if (error && error.code !== '23505') throw error;
}

/* ---- Passwordless sign-in: Apple, Google, or an emailed code/link ---------------------------------- */

export type OAuthProvider = 'apple' | 'google';
const returnUrl = () => window.location.origin + '/';

export async function signInWithProvider(provider: OAuthProvider): Promise<boolean> {
  if (!workspace) return false;
  const {error} = await workspace.auth.signInWithOAuth({provider, options: {redirectTo: returnUrl()}});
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
export async function sendEmailCode(email: string): Promise<EmailAuthResult> {
  if (!workspace) return {ok: false, reason: 'disabled'};
  const {error} = await workspace.auth.signInWithOtp({email, options: {shouldCreateUser: true, emailRedirectTo: returnUrl()}});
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
  if (fragment.has('error') || fragment.has('error_code')) {
    const expired = fragment.get('error_code') === 'otp_expired';
    window.history.replaceState(window.history.state, '', url.pathname + url.search + '#home');
    return expired ? 'expired' : 'failed';
  }
  const code = url.searchParams.get('code');
  const failed = url.searchParams.has('error') || url.searchParams.has('error_description');
  if (!code && !failed) return 'none';
  for (const key of ['code', 'error', 'error_code', 'error_description', 'state']) url.searchParams.delete(key);
  window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  if (!code || !workspace) return 'failed';
  const {error} = await workspace.auth.exchangeCodeForSession(code);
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

/* ---- Session health for private panels ---------------------------------------------------- */

export type SessionHealth = 'ok' | 'session' | 'assurance';

/**
 * Asks the auth provider why a private request may have failed: an ended or revoked session, or a
 * second factor the account requires but this session has not verified. 'ok' means the cause is elsewhere.
 */
export async function sessionHealth(owner: string): Promise<SessionHealth> {
  if (!workspace) return 'ok';
  try {
    const {data, error} = await workspace.auth.getUser();
    if (error || data.user?.id !== owner) return 'session';
    const assurance = await workspace.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance.error) return 'ok';
    return assurance.data.nextLevel === 'aal2' && assurance.data.currentLevel !== 'aal2' ? 'assurance' : 'ok';
  } catch { return 'ok'; }
}

/** Re-checks the session whenever a panel's load fails, so the panel can ask for the right step. */
export function useSessionHealth(owner: string | undefined, failed: boolean): SessionHealth {
  const [health, setHealth] = useState<{owner: string; value: SessionHealth} | null>(null);
  useEffect(() => {
    if (!failed || !owner) return undefined;
    let live = true;
    void sessionHealth(owner).then(value => { if (live) setHealth({owner, value}); });
    return () => { live = false; };
  }, [owner, failed]);
  return failed && health && health.owner === owner ? health.value : 'ok';
}
