/** PKCE returns are parsed without exposing provider-controlled text or retaining credentials in the URL. */
export type SignInFailure = 'expired' | 'denied' | 'provider-unavailable' | 'retry' | 'failed';
export type SignInReturn = 'none' | 'signed-in' | SignInFailure;
export type ParsedSignInReturn = {kind:'none'} | {kind:'code';code:string;path:string} | {kind:SignInFailure;path:string};

const errors = ['error', 'error_code', 'error_description'];
const credentials = ['access_token', 'refresh_token', 'provider_token', 'provider_refresh_token', 'id_token'];
const cleanup = ['code', 'state', ...errors, ...credentials, 'token_type', 'expires_in', 'expires_at'];

export function signInFailure(code: string | null | undefined): SignInFailure {
  switch (code) {
    case 'otp_expired': return 'expired';
    case 'access_denied': return 'denied';
    case 'provider_disabled': case 'oauth_provider_not_supported': case 'invalid_client': return 'provider-unavailable';
    case 'flow_state_not_found': case 'flow_state_expired': case 'bad_code_verifier': return 'retry';
    default: return 'failed';
  }
}

export function parseSignInReturn(href: string): ParsedSignInReturn {
  const url = new URL(href);
  const query = url.searchParams;
  const fragment = new URLSearchParams(url.hash.slice(1));
  const fragmentError = errors.some(key => fragment.has(key));
  const queryError = errors.some(key => query.has(key));
  const unexpectedTokens = credentials.some(key => fragment.has(key) || query.has(key));
  const codes = query.getAll('code');
  if (!codes.length && !fragmentError && !queryError && !unexpectedTokens) return {kind:'none'};
  const failure = unexpectedTokens ? 'retry' : fragmentError || queryError
    ? signInFailure(fragment.get('error_code') ?? query.get('error_code') ?? fragment.get('error') ?? query.get('error'))
    : codes.length !== 1 || !codes[0] ? 'retry' : null;
  for (const key of cleanup) query.delete(key);
  if (failure) {
    url.hash = '#signin';
    return {kind:failure,path:url.pathname + url.search + url.hash};
  }
  const code = codes[0];
  if (!code) { // Defensive guard for strict indexed access and malformed callbacks.
    url.hash = '#signin';
    return {kind:'retry',path:url.pathname + url.search + url.hash};
  }
  return {kind:'code',code,path:url.pathname + url.search + url.hash};
}

export function signInReturnMessage(result: SignInReturn): string {
  switch (result) {
    case 'expired': return 'That sign-in link has expired. Request a new code.';
    case 'denied': return 'Sign-in was denied or cancelled. Try again or use an email code.';
    case 'provider-unavailable': return 'This sign-in provider is unavailable right now. Use an email code or try again later.';
    case 'retry': return 'Your sign-in session could not be restored. Start again in the same browser, or use an email code.';
    case 'failed': return 'Sign-in did not complete. Try again or use an email code.';
    default: return '';
  }
}
