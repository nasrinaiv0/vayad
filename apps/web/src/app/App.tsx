import {lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {WifiOff} from 'lucide-react';
import {Icon} from '../components/ui/primitives';
import {haptic} from '../lib/motion';
import {useProfile} from '../lib/profile';
import {useToast} from '../components/ui/Toast';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../components/ui/Dialog';
import {blankDraft, useDraft, type Draft} from '../lib/draft';
import {usePreferences} from '../lib/preferences';
import {navigate, parseRoute, routeHash, tabFor, TABS, useHash, type Route, type Tab} from '../lib/router';
import {useWorkspaceData} from '../lib/workspace';
import {Intro, suppressIntro} from '../features/intro/Intro';
import {LoadBoundary} from '../components/ui/LoadBoundary';
import {useKeyboardInset} from '../lib/useKeyboardInset';
import {Composer, Dock, Header, type Identity, type QuickAction} from '../shell/Shell';
import type {WorkspaceChoice} from '../features/account/AccountDialog';
import {privateStorageConfigured, signInRedirect, type SavedDraft} from '../features/account/privateWorkspace';
import type {DraftProposal} from '../features/assistant/proposal';
import {RouteSkeleton} from '../components/ui/Skeletons';

const Home = lazy(() => import('../features/home/Home').then(m => ({default:m.Home})));

// Less-visited, heavier views load on demand to keep the first paint small.
const ClientDetail = lazy(() => import('../features/clients/ClientDetail').then(m => ({default: m.ClientDetail})));
const Clients = lazy(() => import('../features/clients/Clients').then(m => ({default: m.Clients})));
const InvoiceDetail = lazy(() => import('../features/invoices/InvoiceDetail').then(m => ({default: m.InvoiceDetail})));
const InvoiceEditor = lazy(() => import('../features/invoices/InvoiceEditor').then(m => ({default: m.InvoiceEditor})));
const InvoiceList = lazy(() => import('../features/invoices/InvoiceList').then(m => ({default: m.InvoiceList})));
const SearchDialog = lazy(() => import('../features/search/SearchDialog').then(m => ({default: m.SearchDialog})));
const AccountDialog = lazy(() => import('../features/account/AccountDialog').then(m => ({default: m.AccountDialog})));
const AssistantDialog = lazy(() => import('../features/assistant/AssistantDialog').then(m => ({default: m.AssistantDialog})));
const Landing = lazy(() => import('../features/landing/Landing').then(m => ({default: m.Landing})));
const Automation = lazy(() => import('../features/automation/Automation').then(m => ({default: m.Automation})));
const Premium = lazy(() => import('../features/premium/Premium').then(m => ({default: m.Premium})));
const Settings = lazy(() => import('../features/settings/Settings').then(m => ({default: m.Settings})));
const Help = lazy(() => import('../features/help/Help').then(m => ({default: m.Help})));
const Onboarding = lazy(() => import('../features/onboarding/Onboarding').then(m => ({default: m.Onboarding})));
const TemplateLibrary = lazy(() => import('../TemplateLibrary').then(m => ({default: m.TemplateLibrary})));

const TAB_ROUTE: Record<Tab, Route> = {Home: {view: 'home'}, Invoices: {view: 'invoices'}, Templates: {view: 'templates'}, Automation: {view: 'automation'}, Clients: {view: 'clients'}};

function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => { window.removeEventListener('online', onChange); window.removeEventListener('offline', onChange); };
}

function focusContent() {
  requestAnimationFrame(() => {
    const main = document.getElementById('content');
    main?.scrollTo({top: 0});
    main?.focus({preventScroll: true});
    window.scrollTo(0, 0);
  });
}

let redirectReported = false;
/** Tells the user when an Apple, Google or email-link sign-in came back without a session. */
function useSignInRedirectNotice() {
  const toast = useToast();
  useEffect(() => {
    void signInRedirect.then(result => {
      if ((result !== 'failed' && result !== 'expired') || redirectReported) return;
      redirectReported = true;
      toast(result === 'expired' ? 'That sign-in link has expired. Request a new code.' : 'Sign-in did not complete. Please try again.', 'error');
    });
  }, [toast]);
}

/** Accounts already offered onboarding in this page load (sessionStorage may be unavailable). */
const offeredOnboarding = new Set<string>();
/** After a first sign-in with no business profile, open onboarding once per browser session. */
function useFirstRunOnboarding(user: User | null, onWelcome: boolean, start: () => void) {
  const {state} = useProfile();
  const missing = state.status === 'ready' && state.profile === null;
  useEffect(() => {
    if (!user || !missing || onWelcome) return;
    if (offeredOnboarding.has(user.id)) return;
    offeredOnboarding.add(user.id);
    const key = 'vayad.onboarding.offered.' + user.id;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch { /* storage unavailable: offer anyway */ }
    start();
  }, [user, missing, onWelcome, start]);
}

export function App({user, identityResolved, demoActive, demoAvailable, draftOwner, onSwitch}: {
  user: User | null; identityResolved: boolean; demoActive: boolean; demoAvailable: boolean; draftOwner: string; onSwitch: (choice: WorkspaceChoice) => void;
}) {
  const hash = useHash();
  const {state, capabilities} = useWorkspaceData();
  // The public page is for signed-out visitors only, so wait for the stored session before choosing it.
  const route: Route = !hash && identityResolved && !user && state.status === 'empty' ? {view: 'start'} : parseRoute(hash);
  const publicPage = route.view === 'start' || route.view === 'signin';
  useLayoutEffect(() => { if (publicPage) suppressIntro(); }, [publicPage]);
  useLayoutEffect(() => {
    if (user && route.view === 'signin') navigate({view:'home'}, {replace:true});
  }, [user, route.view]);
  const lastTab = useRef<Tab>('Home');
  const tab = tabFor(route, lastTab.current);
  lastTab.current = tab;

  const data = demoActive && state.status === 'ready' ? state.data : null;

  const {draft, dirty, replace, remember, reset, draftSender} = useDraft();
  const toast = useToast();
  const [prefs] = usePreferences();
  // Consent ends when the account, workspace or page session changes.
  const [allowHelp,setAllowHelp] = useState(false);
  const helpAvailable = !!user && !demoActive && capabilities?.ai_assistant === true;
  const [searchOpen, setSearchOpen] = useState(false);
  const [account, setAccount] = useState<'closed' | 'switch' | 'signin'>('closed');
  const [prompt, setPrompt] = useState<string | null>(null);
  const [pending, setPending] = useState<Draft | 'blank' | null>(null);
  const content = useRef<HTMLElement>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useKeyboardInset();
  useLayoutEffect(() => {
    const main = content.current;
    const controls = bottom.current;
    if (!main || !controls) return;
    const measure = () => main.style.setProperty('--bottom-clearance', `${controls.offsetHeight}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(controls);
    return () => observer.disconnect();
  }, []);

  // Move focus to the new view only when the route actually changes (not on mount or StrictMode re-runs).
  const lastHash = useRef(hash);
  useEffect(() => {
    if (lastHash.current === hash) return;
    lastHash.current = hash;
    focusContent();
  }, [hash]);

  // Direction of travel along the dock, recorded at navigation time (Back/Forward simply crossfade).
  const travel = useRef<{hash: string; dir: number}>({hash: '', dir: 0});
  // Where onboarding returns to when it is finished, skipped or closed.
  const beforeWelcome = useRef<Route>({view: 'home'});
  const beforePremium = useRef<Route>({view: 'home'});
  const open = (next: Route) => {
    if (next.view === 'welcome' && route.view !== 'welcome') beforeWelcome.current = route;
    if (next.view === 'premium' && route.view !== 'premium') beforePremium.current = route;
    travel.current = {hash: routeHash(next), dir: Math.sign(TABS.indexOf(tabFor(next, tab)) - TABS.indexOf(tab))};
    navigate(next);
  };
  const direction = travel.current.hash === hash ? travel.current.dir : 0;
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!publicPage && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [publicPage]);
  const sellerName = data?.workspace_name ?? (draftSender || 'Your business');
  const clientNames = data?.clients.map(c => c.name) ?? [];

  function switchWorkspace(next: WorkspaceChoice) {
    if (user && dirty && (next === 'demo') !== demoActive && !remember(draft)) {
      toast('Could not save your draft on this device. Your workspace is still open.', 'error');
      return;
    }
    onSwitch(next);
  }

  function startDraft(next: Draft | 'blank') {
    if (dirty) { setPending(next); return; }
    applyDraft(next);
  }
  function applyDraft(next: Draft | 'blank') {
    if (next === 'blank') reset(); else replace(next);
    setPending(null);
    open({view: 'invoice-editor'});
  }
  function fromProposal(p: DraftProposal) {
    setPrompt(null);
    const base = blankDraft(prefs.homeCurrency, prefs.paymentTermsDays);
    startDraft({...base, clientName: p.client, lines: [{id: 0, description: p.description, quantity: p.quantity, unit: p.unit, unit_price: p.unitPrice, discount_percent: '0', tax_percent: '0'}]});
  }
  function fromSaved(saved: SavedDraft, complete: Draft | null) {
    if (complete) { startDraft(complete); return; }
    const base = blankDraft(saved.currency, prefs.paymentTermsDays);
    startDraft({...base, legacy: true, lines: saved.items.map((item, id) => ({id, description: '', quantity: item.quantity, unit: '', unit_price: item.unit_price, discount_percent: '0', tax_percent: '0'}))});
  }

  const profileName = typeof user?.user_metadata.display_name === 'string' ? user.user_metadata.display_name.trim() : '';
  const identity: Identity = demoActive
    ? {title: data?.workspace_name ?? 'Horizon', subtitle: 'Business workspace', brand: false, synced: false}
    : user ? {title: profileName || user.email || 'Personal', subtitle: 'Personal workspace', brand: false, synced: true}
    : {title: 'Vayad', subtitle: privateStorageConfigured ? 'Sign in to sync' : 'Draft workspace', brand: true, synced: false};
  const workspaceLabel = demoActive ? 'Business workspace' : user ? 'Personal workspace' : 'Guest workspace';

  function quick(action: QuickAction) {
    if (action === 'invoice') startDraft('blank');
    else if (action === 'templates') open({view: 'templates'});
    else if (user) open({view: 'clients'});
    else setAccount('signin');
  }

  // Settings and onboarding are full-screen pages (owner direction): no app header, composer or
  // dock; their own pinned title row carries the way back.
  useFirstRunOnboarding(user, route.view === 'welcome', () => open({view: 'welcome'}));
  useSignInRedirectNotice();
  const starting = !hash && !user && (state.status === 'loading' || !identityResolved);
  const fullScreen = starting || publicPage || route.view === 'settings' || route.view === 'welcome' || route.view === 'premium';

  let view;
  if (starting) view = <div className="boot" role="status"><img src="/branding/original/stores/google-play-512.png" width="64" height="64" alt=""/>Opening Vayad</div>;
  else switch (route.view) {
    case 'start': case 'signin':
      view = <Landing signIn={route.view === 'signin'} signedIn={!!user} onNewInvoice={() => startDraft('blank')}/>;
      break;
    case 'automation': view = <Automation owner={demoActive ? null : user?.id ?? null} onOpen={open}/>; break;
    case 'home': view = <Home demoActive={demoActive} workspaceLabel={workspaceLabel} onSwitchWorkspace={() => setAccount('switch')} onNewInvoice={() => startDraft('blank')} onOpen={open} onAsk={() => document.getElementById('composer-input')?.focus()}/>; break;
    case 'invoices': view = <InvoiceList demoActive={demoActive} user={demoActive ? null : user} onNewInvoice={() => startDraft('blank')} onOpen={open} onOpenSaved={fromSaved}/>; break;
    case 'invoice-editor': view = <InvoiceEditor user={demoActive ? null : user} clientNames={clientNames} sellerName={sellerName} personalBranding={!demoActive}/>; break;
    case 'invoice': view = <InvoiceDetail id={route.id} onOpen={open}/>; break;
    case 'templates': view = <TemplateLibrary/>; break;
    case 'clients': view = <Clients demoActive={demoActive} user={user} onSignIn={() => setAccount('signin')} onOpen={open}/>; break;
    case 'client': view = <ClientDetail id={route.id} onOpen={open}/>; break;
    case 'settings': view = <Settings allowHelp={allowHelp && helpAvailable} setAllowHelp={setAllowHelp} section={route.section} user={user} demoActive={demoActive} draftOwner={draftOwner} onOpen={open}
      onExit={() => open(TAB_ROUTE[tab])} onSignIn={() => setAccount('signin')}/>; break;
    case 'help': view = <Help onOpen={open}/>; break;
    case 'welcome': view = <Onboarding user={user} onDone={() => open(beforeWelcome.current)}/>; break;
    case 'premium': view = <Premium onClose={() => open(beforePremium.current)} onOpen={open}/>; break;
  }

  return <>
    {!publicPage && !starting && (hash || state.status !== 'loading') && <Intro/>}
    <a className="skip" href="#content" onClick={event => { event.preventDefault(); focusContent(); }}>Skip to content</a>
    {!fullScreen && <Header identity={identity} onAccount={() => setAccount('switch')} onSearch={() => setSearchOpen(true)} onSettings={() => open({view: 'settings', section: null})}/>}
    {state.status === 'loading' && <div className="progress" aria-hidden="true"/>}
    {!online && <div className="offline" role="status"><Icon as={WifiOff} size={16}/>You're offline. Drafts stay on this device.</div>}
    <main ref={content} id="content" tabIndex={-1} className={'content' + (fullScreen ? ' full-screen' : '')} data-direction={direction > 0 ? 'forward' : direction < 0 ? 'back' : 'none'}>
      <div className="view" key={route.view + ('id' in route ? route.id : '') + (route.view === 'settings' ? route.section ?? '' : '')}><LoadBoundary area={route.view} kind="view"><Suspense fallback={<RouteSkeleton/>}>{view}</Suspense></LoadBoundary></div>
    </main>
    {/* Kept mounted while hidden so text typed in the composer survives a visit to Settings. */}
    <div ref={bottom} className="bottom" hidden={fullScreen} inert={fullScreen}>
      <Composer onSubmit={setPrompt} onQuick={quick}/>
      <Dock active={tab} onSelect={next => { haptic(); open(TAB_ROUTE[next]); }}/>
    </div>

    <LoadBoundary area="dialog" kind="dialog" onClose={() => { setSearchOpen(false); setAccount('closed'); setPrompt(null); }}>
    <Suspense fallback={<div role="status" className="dialog-wait">Opening…</div>}>
    {searchOpen && <SearchDialog open onClose={() => setSearchOpen(false)} data={data} onOpen={open}/>}
    {account !== 'closed' && <AccountDialog key={account === 'signin' ? 'signin' : 'switch'} open startWithSignIn={account === 'signin'} onClose={() => setAccount('closed')}
      user={user} demoAvailable={demoAvailable} active={demoActive ? 'demo' : 'personal'} onSwitch={switchWorkspace}/>}
    {prompt !== null && <AssistantDialog prompt={prompt} onClose={() => setPrompt(null)} currency={prefs.homeCurrency} knownClients={clientNames} onApprove={fromProposal}
      allowHelp={allowHelp && helpAvailable} setAllowHelp={setAllowHelp} liveOwner={helpAvailable ? user.id : null}
      onNavigate={target => { setPrompt(null); open(target === 'automation' ? {view: 'automation'} : TAB_ROUTE[target === 'invoices' ? 'Invoices' : target === 'clients' ? 'Clients' : 'Templates']); }}/> }
    </Suspense>
    </LoadBoundary>
    <Dialog open={pending !== null} onClose={() => setPending(null)} title={pending !== null && pending !== 'blank' && (pending.cloud || pending.legacy) ? 'Open this saved draft?' : 'Start a new invoice?'} size="sm"
      description="This replaces the current editor contents. Your saved workspace drafts stay available.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus onClick={() => setPending(null)}>Keep current draft</button>
        <button type="button" className="button primary" onClick={() => pending && applyDraft(pending)}>{pending !== null && pending !== 'blank' && (pending.cloud || pending.legacy) ? 'Open saved draft' : 'Start new invoice'}</button>
      </div>
    </Dialog>
  </>;
}
