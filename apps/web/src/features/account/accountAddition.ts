import type {Factor, Session} from '@supabase/supabase-js';
import {privateJson} from '../../lib/api';
import {assertPersonalSession} from '../../lib/personalRecords';
import {isAccountReport} from '../../lib/workspace';
import {android, isVaultBlocked} from '../../utils/android';
import {temporarySignIn, workspace} from '../../utils/supabase/client';
import {listenForAddition, rememberProvider, takeAddition} from './addAccountReturn';
import {canAddAccount} from './deviceAccounts';
import {accountStatus} from './recovery';
import {cancelProviderAttempt, emailResult, hasSecondFactor, signInWithProvider, signOut, switchPremiumAccount} from './privateWorkspace';
import type {SignInActions} from './SignInForm';

export type AdditionStep =
  | {step:'signin'}
  | {step:'checking'}
  | {step:'mfa'; factors:Factor[]; error?:string}
  | {step:'failed'; message:string}
  | {step:'confirm'; address:string; paid:boolean};

const checkFailure='We couldn’t check the new account. Your current account is still open.';
const providerFailure='Sign-in didn’t finish. Try again or use email.';

/** Only the active, verified workspace can start or confirm an addition. The SDK
 * handling a second identity has no access to the device's saved login. */
export function beginAddition(owner:string, show:(step:AdditionStep)=>void) {
  const candidate=temporarySignIn();
  const controller=new AbortController();
  const {signal}=controller;
  let accepting=false;
  let awaitingProvider=false;
  let approved:Session|null=null;
  let release:(()=>void)|undefined;
  const fail=(message:string)=>{if(!signal.aborted)show({step:'failed',message});};

  // Back closes the UI immediately. The SDK can still write a session after
  // dispose(), so finish any in-flight grant before revoking the isolated login.
  const issuing=new Set<Promise<unknown>>();
  async function issue<T>(request:Promise<T>) {
    issuing.add(request);
    try { return await request; }
    finally { issuing.delete(request); }
  }

  async function check() {
    if (signal.aborted) return;
    show({step:'checking'});
    try {
      const {data:{session}}=await candidate.auth.getSession();
      if(!session) throw new Error();
      const {data:{user},error}=await candidate.auth.getUser(session.access_token);
      if(error || !user || user.id!==session.user.id || user.is_anonymous) throw new Error();
      if(user.id===owner) { fail('You’re already signed in to this account.'); return; }
      const verified=user.factors?.filter(factor=>factor.status==='verified') ?? [];
      if(verified.length && !hasSecondFactor(session)){
        const factors=verified.filter(f=>f.factor_type==='totp');
        if(!factors.length){ fail('This account needs a different authenticator.'); return; }
        if(!signal.aborted)show({step:'mfa',factors});
        return;
      }
      signal.throwIfAborted();
      const status=await accountStatus(session.access_token);
      if(status.status!=='active'){fail('This account is scheduled for deletion. Sign in separately to reactivate it.');return;}
      const plan=await privateJson('/api/v1/capabilities',session.access_token,'GET',isAccountReport,signal);
      const paid=plan.premium_designs===true;
      await assertPersonalSession(owner,signal);
      if(!await canAddAccount(owner,user.id,paid)){
        fail('Premium allows up to three accounts on this device. Log out of one to free a spot.');
        return;
      }
      if(!signal.aborted) {
        approved=session;
        show({step:'confirm',address:user.email || 'Personal account',paid});
      }
    } catch { fail(checkFailure); }
  }

  async function exchange(reply:{code:string; verifier:string}|null) {
    if(signal.aborted || !awaitingProvider) return;
    awaitingProvider=false;
    release?.();
    if (!reply) { fail(providerFailure); return; }
    show({step:'checking'});
    try {
      const {error}=await issue(candidate.exchange(reply.code,reply.verifier));
      if(error)fail(providerFailure); else await check();
    } catch { fail(providerFailure); }
  }

  const actions:SignInActions={
    async provider(provider) {
      if(android) {
        release?.();
        awaitingProvider=true;
        release=listenForAddition(owner,result=>void exchange(result));
        return signInWithProvider(provider);
      }
      const {data,error}=await candidate.auth.signInWithOAuth({provider, options:{
        redirectTo:location.origin+'/',skipBrowserRedirect:true,
        ...(provider==='apple'?{scopes:'name email'}:{queryParams:{prompt:'select_account'}})
      }});
      if(error || !data.url || signal.aborted) return false;
      rememberProvider(candidate.verifier());
      location.assign(data.url);
      return true;
    },
    async send(email) {
      awaitingProvider=false;
      release?.();
      await cancelProviderAttempt();
      signal.throwIfAborted();
      return emailResult((await candidate.auth.signInWithOtp({email,options:{shouldCreateUser:true}})).error);
    },
    async verify(email,token) {
      const {error}=await issue(candidate.auth.verifyOtp({email,token,type:'email'}));
      return error?.status===403 ? {ok:false,reason:'code-wrong'} : emailResult(error);
    },
  };

  // Wait for React's development remount before taking the single-use code.
  queueMicrotask(()=>{
    if(signal.aborted) return;
    const reply=takeAddition();
    if(reply!==undefined){awaitingProvider=true;void exchange(reply);}
  });

  return {
    actions,check,
    async factor(id:string,code:string,factors:Factor[]) {
      show({step:'checking'});
      try {
        const {error}=await issue(candidate.auth.mfa.challengeAndVerify({factorId:id,code}));
        if(error)throw error;
        await check();
      } catch {
        if(!signal.aborted)show({step:'mfa',factors,error:'Check the authenticator code and try again.'});
      }
    },
    async accept(keepSpot:boolean) {
      const session=approved;
      if(!session || !workspace || signal.aborted || accepting) return false;
      accepting=true;
      let transferred=false;
      try {
        if(!session.expires_at || session.expires_at*1000<=Date.now()+5000) return false;
        await assertPersonalSession(owner,signal);
        if(!await (keepSpot?switchPremiumAccount:signOut)(owner)) return false;
        // Signing out unmounts this sheet. Never overwrite a newer login from a different tab.
        const existing=await workspace.auth.getSession();
        if(existing.error || existing.data.session || isVaultBlocked()) return false;
        const {data,error}=await workspace.auth.setSession({access_token:session.access_token,refresh_token:session.refresh_token});
        transferred=!error && data.session?.user.id===session.user.id;
        return transferred;
      } catch { return false; }
      finally {
        accepting=false;
        if(transferred || signal.aborted) void candidate.close(!transferred).catch(()=>undefined);
      }
    },
    close(){
      controller.abort();
      release?.();
      if(awaitingProvider)void cancelProviderAttempt().catch(()=>undefined);
      if(!accepting)void Promise.allSettled(issuing).then(()=>candidate.close(true)).catch(()=>undefined);
    },
  };
}
