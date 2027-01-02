import {checkSessionResponse} from '../../lib/api';
import {AuthClient, createClient, type Session} from '@supabase/supabase-js';
import {android, androidSessionKey, androidSessionPresent, androidStorage} from '../android';
import {createBrowserClient, isChunkLike, parseCookieHeader} from '@supabase/ssr';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishable = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// Match the existing SDK key. Only this project's host-scoped cookies belong to Vayad.
const project = typeof url === 'string' && /^https:\/\/([a-z0-9-]+)\.supabase\.co$/.exec(url)?.[1];
const sessionKey = project ? 'sb-' + project + '-auth-token' : '';

if (android && sessionKey) {
  // Earlier Android builds used the browser client. Retire those cookies and
  // their chunks without importing them into Keystore or touching other apps.
  try {
    const keys = [sessionKey, sessionKey+'-code-verifier', sessionKey+'-user'];
    for (const {name} of parseCookieHeader(document.cookie)) {
      if (keys.some(key=>isChunkLike(name,key))) document.cookie = name+'=; Max-Age=0; Path=/; SameSite=Lax';
    }
  } catch { /* An inaccessible cookie store is never used for Android sign-in. */ }
}

// Absence is an immediate revocation signal. Presence alone never establishes identity.
export function sessionRecordPresent() {
  if (android) return androidSessionPresent();
  try {
    return !!sessionKey && parseCookieHeader(document.cookie).some(({name,value}) =>
      !!value && (name === sessionKey || name === sessionKey+'.0'));
  } catch { return false; }
}

// The SDK refreshes in the background. A retry must not extend the old grant.
export function validSession(session: Session | null | undefined, owner: string): session is Session {
  return !!session && session.user?.id === owner && !session.user.is_anonymous && !!session.access_token &&
    typeof session.expires_at === 'number' && session.expires_at * 1000 > Date.now() && sessionRecordPresent();
}

// A stalled identity check must end in a recoverable lock screen, never a perpetual boot spinner.
const boundedFetch: typeof fetch = async (input, init) => {
  const source = input instanceof Request ? input.url : String(input);
  const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  if (source.startsWith(url + '/rest/v1/')) {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const bearer = /^Bearer (\S+)$/i.exec(headers.get('authorization') ?? '');
    const response = await fetch(input, {...init, cache:'no-store', redirect:'error'});
    if (bearer?.[1]) checkSessionResponse(response, bearer[1], caller);
    return response;
  }
  if (!source.startsWith(url + '/auth/v1/')) return fetch(input, init);
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (caller?.aborted) abort();
  caller?.addEventListener('abort', abort, {once:true});
  const timeout = window.setTimeout(abort, 15000);
  try {
    return await fetch(input, {...init, cache:'no-store', signal:controller.signal});
  } finally {
    clearTimeout(timeout);
    caller?.removeEventListener('abort', abort);
  }
};

export const workspace = project &&
  typeof publishable === 'string' && publishable.startsWith('sb_publishable_')
  ? android
    ? androidStorage ? createClient(url, publishable, {
      auth:{storage:androidStorage, storageKey:androidSessionKey, persistSession:true, detectSessionInUrl:false, flowType:'pkce'},
      global:{fetch:boundedFetch},
    }) : null
    : createBrowserClient(url, publishable, {
    auth:{detectSessionInUrl:false},
    global:{fetch:boundedFetch},
    cookieOptions:{name:sessionKey, sameSite:'lax', secure:window.location.protocol === 'https:'},
  }) : null;

// Explicitly isolated Playwright server. Private workspaces always require a verified session.
export const fixtureWorkspace = import.meta.env.DEV && import.meta.env.MODE === 'fixtures' &&
  url === 'https://vayad-fixture.supabase.co';

/** A separate SDK instance for one pending login. No session writes to cookies, the
 * native vault or browser storage until the person explicitly switches accounts. */
export function temporarySignIn() {
  if (!workspace) throw new Error('Sign-in unavailable');
  const memory = new Map<string,string>();
  const storageKey = 'vayad-add-' + crypto.randomUUID();
  const auth = new AuthClient({
    url: url + '/auth/v1', headers: {apikey:publishable, Authorization:'Bearer '+publishable},
    flowType:'pkce', detectSessionInUrl:false, autoRefreshToken:false, fetch:boundedFetch,
    storageKey, storage:{
      getItem: key => memory.get(key) ?? null,
      setItem: (key,value) => { memory.set(key,value); },
      removeItem: key => { memory.delete(key); },
    },
  });
  const verifierKey = storageKey+'-code-verifier';
  return {
    auth,
    verifier: () => JSON.parse(memory.get(verifierKey) ?? 'null') as unknown,
    exchange: (code:string, verifier:string) => {
      memory.set(verifierKey,JSON.stringify(verifier));
      return auth.exchangeCodeForSession(code);
    },
    async close(revoke:boolean) {
      try {
        if (revoke && memory.has(storageKey)) await auth.signOut({scope:'local'});
      } finally { memory.clear(); await auth.dispose(); }
    },
  };
}
