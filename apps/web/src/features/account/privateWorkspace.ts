import {useEffect, useState} from 'react';
import type {Session, User} from '@supabase/supabase-js';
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
  currency: 'PHP' | 'USD' | 'EUR';
  items: Array<{quantity: string; unit_price: string}>;
}

function isSavedDraft(row: unknown): row is SavedDraft {
  if (!row || typeof row !== 'object') return false;
  const d = row as Partial<SavedDraft>;
  return typeof d.id === 'string' && typeof d.created_at === 'string' && Number.isFinite(Date.parse(d.created_at)) &&
    ['PHP', 'EUR', 'USD'].includes(d.currency ?? '') && Array.isArray(d.items) && d.items.length > 0 && d.items.length <= 50 &&
    d.items.every(x => x && typeof x.quantity === 'string' && typeof x.unit_price === 'string' &&
      /^(0|[1-9]\d{0,5})(\.\d{1,3})?$/.test(x.quantity) && Number(x.quantity) > 0 &&
      /^(0|[1-9]\d{0,6})(\.\d{1,2})?$/.test(x.unit_price));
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

/** Sends a 6-digit code and a sign-in link; creates the account on first use. */
export async function sendEmailCode(email: string): Promise<boolean> {
  if (!workspace) return false;
  const {error} = await workspace.auth.signInWithOtp({email, options: {shouldCreateUser: true, emailRedirectTo: returnUrl()}});
  return !error;
}

export async function verifyEmailCode(email: string, token: string): Promise<boolean> {
  if (!workspace) return false;
  const {error} = await workspace.auth.verifyOtp({email, token, type: 'email'});
  return !error;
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
