import {SchedulingReady} from './features/account/recovery';
import {DeviceGate} from './features/account/DeviceGate';
import {useSubscription} from './lib/entitlement';
import {WeatherProvider} from './features/weather/Weather';
import {lazy, Suspense, StrictMode, useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/nunito';
import './styles/currency.css';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/views.css';
import './styles/motion.css';
import './styles/contrast.css';
import {App} from './app/App';
import {ToastProvider} from './components/ui/Toast';
import {android, useVaultBlocked} from './utils/android';
import {offerSharing} from './utils/androidShare';
import {fixtureWorkspace} from './utils/supabase/client';
import {Boot} from './features/intro/Intro';
import {Landing} from './features/landing/Landing';
import {endSignIn, signOut, useWorkspaceIdentity} from './features/account/privateWorkspace';
import {AuthenticatorChallenge} from './features/account/AuthenticatorChallenge';
import {SignInFeedback} from './features/account/SignInCelebration';
import type {WorkspaceChoice} from './features/account/AccountDialog';
import {clearDraft, demoDraftOwner, DraftProvider} from './lib/draft';
import {isLeaving} from './lib/leftRecords';
import {clearProfile, ProfileProvider} from './lib/profile';
import {followBarColour, useBarColour} from './lib/barColour';
import {keepFocus} from './lib/keepFocus';
import {useApplyPreferences} from './lib/preferences';
import {phoneBack} from './lib/phoneBack';
import {isLocalHash, navigate, parseRoute, useHash} from './lib/router';
import {useWorkspaceData, WorkspaceDataProvider} from './lib/workspace';
import {captureMailReturn} from './features/mail/mailReturn';

const PreviousLocalData = lazy(() => import('./features/landing/PreviousLocalData'));
const RemindersPage = lazy(() => import('./features/channels/RemindersPage').then(m => ({default: m.RemindersPage})));
const InvoiceBalance = lazy(() => import('./features/followUps/InvoiceBalance'));
const ChoosePayDate = lazy(() => import('./features/followUps/ChoosePayDate').then(m => ({default: m.ChoosePayDate})));
const RecoveryPage = lazy(() => import('./features/settings/RecoveryPage'));
const DeletionPage = lazy(() => import('./features/settings/PrivacyRequests').then(m => ({default: m.DeletionPage})));

function AccountWorkspace({owner, user, identityResolved}: {owner: string; user: User | null; identityResolved: boolean}) {
  const {state} = useWorkspaceData();
  const paid = useSubscription();
  const demoAvailable = fixtureWorkspace && state.status !== 'empty';
  const [choice, setChoice] = useState<WorkspaceChoice>(user ? 'personal' : 'demo');
  const demoActive = choice === 'demo' && demoAvailable;
  const draftOwner = user && demoActive ? demoDraftOwner(owner) : owner;
  return <ProfileProvider key={paid ? 'paid' : 'free'} owner={owner} user={paid ? user : null} available={paid}>
    <DraftProvider key={draftOwner} owner={draftOwner}>
      <App user={user} identityResolved={identityResolved} demoActive={demoActive} demoAvailable={demoAvailable} draftOwner={draftOwner} onSwitch={setChoice}/>
    </DraftProvider>
  </ProfileProvider>;
}

/** The page in place of the app while the sign-in can't be trusted. The invoice waits behind it. */
function AccessRetry({denied, busy, failed, onLeave}: {denied: boolean; busy: boolean; failed: boolean; onLeave: (leave: () => Promise<boolean>) => void}) {
  return <main className="access-retry">
    <p role="alert">{denied ? 'Your sign-in has to be renewed. Sign in again to go on. What you were working on waits on this device.'
      : 'We couldn’t verify your session. Check your connection.'}</p>
    {denied ? <button type="button" className="button primary" disabled={busy} onClick={() => onLeave(endSignIn)}>Sign in again</button>
      : <button type="button" className="button primary" disabled={busy} onClick={() => location.reload()}>Try again</button>}
    <p>Logging out clears this account’s invoice, contacts, logo and profile on this device. What you saved online stays.</p>
    {failed && <p role="alert">That didn’t work. Check your connection and try again.</p>}
    <button type="button" className="button ghost" disabled={busy} onClick={() => onLeave(signOut)}>Log out</button>
    <nav aria-label="Account help"><a href="/support">Help Center</a><a href="/delete-account">Account deletion</a></nav>
  </main>;
}

/** Remounts all private state when the signed-in account changes, so nothing leaks across accounts. */
function Root() {
  const [signingOut, setSigningOut] = useState(false);
  const [logoutFailed, setLogoutFailed] = useState(false);
  async function leaveSession(leave: () => Promise<boolean>) {
    setSigningOut(true);
    setLogoutFailed(false);
    try { setLogoutFailed(!await leave()); }
    catch { setLogoutFailed(true); }
    finally { setSigningOut(false); }
  }
  useApplyPreferences();
  useBarColour();
  const identity = useWorkspaceIdentity();
  const vaultBlocked = useVaultBlocked();
  const {user, challengeFor, resolved, unavailable} = vaultBlocked
    ? {user:null, challengeFor:null, resolved:true, unavailable:false} : identity;
  const hash = useHash();
  const {rejection, setRejection} = identity;
  useEffect(() => {
    if (rejection && parseRoute(hash).view === 'start') setRejection(0);
  }, [hash, rejection, setRejection]);
  const legacy = isLocalHash(hash);
  // A signed-in visitor following public clearing instructions must not land in a
  // different account's data controls. Only the public clear-data page can remove records from before sign-in.
  const localData = hash === '#local/settings/data';
  const directDeletion = useRef(hash === '#settings/delete');
  useLayoutEffect(() => {
    if (hash !== '#settings/delete') directDeletion.current = false;
  }, [hash]);
  // Resolve the public URL before mounting the private workspace. A late redirect
  // from the sign-in page would otherwise replace the first-run walkthrough.
  const entryPage = legacy || ['start', 'signin'].includes(parseRoute(hash).view);
  useLayoutEffect(() => {
    if (user && resolved && entryPage && !localData) {
      // The public Help Center offers a link that also works before sign-in.
      // Retain the Templates destination without loading a guest draft.
      navigate(hash === '#local/templates' ? {view:'templates'} : {view:'home'}, {replace:true});
    }
  }, [user, resolved, entryPage, localData, hash]);
  const [showWelcome, setShowWelcome] = useState(false);
  useEffect(() => {
    if (resolved && !user && !unavailable) setShowWelcome(true);
  }, [resolved, user, unavailable]);
  const previous = useRef<string | null>(null);
  const account = user?.id ?? challengeFor;
  // Passive effects run after the outgoing editor has flushed its pending writes.
  useEffect(() => {
    if (!resolved || vaultBlocked) return;
    const old = previous.current;
    if (old && old !== account) {
      // A sign-in that ended by itself leaves the records where they are, for the same person.
      if (account || isLeaving()) {
        clearDraft(old);
        clearProfile(old);
      }
      try { for (const key of ['vayad.mail.pending', 'vayad.apple.pending']) sessionStorage.removeItem(key); } catch { /* unavailable */ }
    }
    previous.current = account;
  }, [account, resolved, vaultBlocked]);
  if (unavailable) return <AccessRetry denied={unavailable === 'denied'} busy={signingOut} failed={logoutFailed} onLeave={leave => void leaveSession(leave)}/>;
  if (!resolved && !fixtureWorkspace) return <Boot/>;
  if (challengeFor) return <AuthenticatorChallenge key={challengeFor}/>;
  if (user && identity.suspended) return <Suspense fallback={<Boot/>}>
    <RecoveryPage key={user.id} user={user} status={identity.suspended}/>
  </Suspense>;
  if (user && localData) return <main className="content full-screen">
    <div className="deletion-review panel-stack">
      <h1>Local data is separate</h1>
      <p>Save your invoice and contacts before you log out. Logging out removes this account’s copies on this device.</p>
      <p>After logging out, open the clear local data link on the account deletion page in this browser.</p>
      <button type="button" className="button secondary" onClick={() => navigate({view:'home'}, {replace:true})}>Back to Vayad</button>
    </div>
  </main>;
  if (entryPage && user) return <Boot/>;
  // These public views are outside the account, profile and draft providers.
  // Old editor links pass through the same gate as every other private route.
  if (!user && (legacy || !fixtureWorkspace)) {
    if (localData) return <Suspense fallback={<Boot/>}><PreviousLocalData/></Suspense>;
    const signIn = !!hash && parseRoute(hash).view !== 'start';
    return <main className="content full-screen" key={hash === '#settings/delete' ? 'deletion' : signIn ? 'signin' : 'start'}>
      <div className="view"><Landing key={rejection} signIn={signIn} rejected={!!rejection}/></div>
    </main>;
  }
  // Public account deletion needs the authenticated owner and any MFA challenge, never a
  // subscription, a device slot, onboarding or data from an invoice workspace.
  if (user && !fixtureWorkspace && directDeletion.current && hash === '#settings/delete') {
    return <SchedulingReady.Provider value={identity.ready}><Suspense fallback={<Boot/>}><DeletionPage key={user.id} user={user}/></Suspense></SchedulingReady.Provider>;
  }
  const owner = user?.id ?? 'guest';
  return <SchedulingReady.Provider value={identity.ready}><WorkspaceDataProvider key={owner} owner={user?.id ?? null}>
    <DeviceGate owner={owner} hasCurrentSession={identity.hasCurrentSession}>
      <SignInFeedback active={!!user && showWelcome}>
        <ToastProvider><WeatherProvider>
          <AccountWorkspace key={owner} owner={owner} user={user} identityResolved={resolved}/>
        </WeatherProvider></ToastProvider>
      </SignInFeedback>
    </DeviceGate>
  </WorkspaceDataProvider></SchedulingReady.Provider>;
}

// Remove a provider's one-time code from the address bar before anything renders.
const portal = window.location.pathname === '/pay';
const portalToken = portal && !window.location.search ? /^#([A-Za-z0-9_-]{43})$/.exec(window.location.hash)?.[1] : undefined;
if (portal) window.history.replaceState(null, '', '/pay');
else captureMailReturn();

// A client with a reminder has no account. Their page is outside every gate, and its secret never reaches a route or a log.
const clientPage = /^#(pay-date|reminders)\/([A-Za-z0-9_-]{43})$/;
const [link, page, secret] = clientPage.exec(window.location.hash) ?? [];
window.addEventListener('hashchange', () => { if (portal || link || clientPage.test(window.location.hash)) window.location.reload(); });

window.vayadBack = phoneBack;
if (android) followBarColour();
offerSharing();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(<StrictMode>{portal
  ? <Suspense fallback={null}><InvoiceBalance token={portalToken ?? ''}/></Suspense>
  : secret ? <Suspense fallback={null}>{page === 'reminders' ? <RemindersPage token={secret}/> : <ChoosePayDate token={secret}/>}</Suspense> : <Root/>}</StrictMode>);

// Safari can apply :focus-visible to the first dialog button after a tap.
document.addEventListener('pointerdown', () => document.documentElement.setAttribute('data-pointer', ''), true);
document.addEventListener('keydown', () => document.documentElement.removeAttribute('data-pointer'), true);
keepFocus();
