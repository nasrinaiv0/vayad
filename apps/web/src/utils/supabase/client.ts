import {createClient} from '@supabase/supabase-js';
import {android, androidSessionKey, androidStorage} from '../android';
import {createBrowserClient} from '@supabase/ssr';

const url = import.meta.env.VITE_SUPABASE_URL;
const publishable = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;

// A stalled identity check must end in a recoverable lock screen, never a perpetual boot spinner.
const boundedFetch: typeof fetch = async (input, init) => {
  const source = input instanceof Request ? input.url : String(input);
  if (!source.startsWith(url + '/auth/v1/')) return fetch(input, init);
  const caller = init?.signal ?? (input instanceof Request ? input.signal : undefined);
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

export const workspace = typeof url === 'string' && /^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(url) &&
  typeof publishable === 'string' && publishable.startsWith('sb_publishable_')
  ? android
    ? androidStorage ? createClient(url, publishable, {
      auth:{storage:androidStorage, storageKey:androidSessionKey, persistSession:true, detectSessionInUrl:false, flowType:'pkce'},
      global:{fetch:boundedFetch},
    }) : null
    : createBrowserClient(url, publishable, {
    auth:{detectSessionInUrl:false},
    global:{fetch:boundedFetch},
    cookieOptions:{sameSite:'lax', secure:window.location.protocol === 'https:'},
  }) : null;

// Explicitly isolated Playwright server. Private workspaces always require a verified session.
export const fixtureWorkspace = import.meta.env.DEV && import.meta.env.MODE === 'fixtures' &&
  url === 'https://vayad-fixture.supabase.co';
