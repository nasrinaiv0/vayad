import {usePlayCheckout} from '../features/premium/usePlayCheckout';
import {usePremiumDesigns, useSubscription} from '../lib/entitlement';
import {DeviceWorkspace,PlanRequired} from '../features/device/DeviceWorkspace';
import {Activity, lazy, Suspense, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore} from 'react';
import {WifiOff} from 'lucide-react';
import {Icon} from '../components/ui/primitives';
import {EdgeBlur} from '../components/ui/EdgeBlur';
import {useGlassScene} from '../components/ui/glass';
import {firstName} from '../lib/greeting';
import {haptic} from '../lib/motion';
import {useProfile} from '../lib/profile';
import {useToast} from '../components/ui/Toast';
import type {User} from '@supabase/supabase-js';
import {Dialog} from '../components/ui/Dialog';
import {blankDraft, useDraft, type Draft} from '../lib/draft';
import {usePreferences} from '../lib/preferences';
import {backLabel, goBack, pageName, previousView, navigate, parseRoute, routeHash, tabFor, TABS, useHash, type Route, type Tab} from '../lib/router';
import {useWorkspaceData} from '../lib/workspace';
import {Boot, Intro, useIntro} from '../features/intro/Intro';
import {LoadBoundary} from '../components/ui/LoadBoundary';
import {useBarInset} from '../lib/useBarInset';
import {useKeyboardInset} from '../lib/useKeyboardInset';
import {ActionSlotProvider} from '../components/ui/PageBar';
import {useStable} from '../lib/useStable';
import {Composer, type QuickAction} from '../shell/Composer';
import {Dock} from '../shell/Dock';
import {Header, InnerHeader, type Identity} from '../shell/Header';
import {Landing} from '../features/landing/Landing';
import {FilmGate} from '../features/film/FilmGate';
import {resumingAddition} from '../features/account/addAccountReturn';
import {AccountDialog, type WorkspaceChoice} from '../features/account/AccountDialog';
import {dismissSignInNotice, pendingSignInNotice} from '../features/account/signInReturn';
import {fixtureWorkspace} from '../utils/supabase/client';
import {privateStorageConfigured, signInRedirect, type SavedDraft} from '../features/account/privateWorkspace';
import {ChangedElsewhere} from '../features/invoices/ChangedElsewhere';
import {clientFields, startingFields} from '../features/invoices/startingFields';
import {snapshotFields} from '../lib/snapshotFields';
import type {Contact} from '../features/clients/contacts';
import type {InvoicedClient} from '../features/clients/profile/ClientPage';
import type {InvoiceListPosition} from '../features/invoices/InvoiceList';
import {useAiConsent} from '../features/chat/consent';
import {newId, type ChatRequest} from '../features/chat/model';
import type {DraftProposal} from '../features/chat/proposal';
import {RouteSkeleton} from '../components/ui/Skeletons';

import {useNotices} from '../features/notifications/useNotices';
import {loadReadyList} from '../features/send/loadReadyList';
import {sessionRecordPresent} from '../utils/supabase/client';
const loadHome = () => import('../features/home/Home').then(m => ({default: m.Home}));
const Home = lazy(loadHome);
// Somebody who is signed in waits for the check of the account and for the first answers. Home's code arrives meanwhile.
if (sessionRecordPresent() && parseRoute(window.location.hash).view === 'home') loadHome().catch(() => undefined);

// Less-visited, heavier views load on demand to keep the first paint small.
const ClientDetail = lazy(() => import('../features/clients/ClientDetail').then(m => ({default: m.ClientDetail})));
const ClientPage = lazy(() => import('../features/clients/profile/ClientPage').then(m => ({default: m.ClientPage})));
const Clients = lazy(() => import('../features/clients/Clients').then(m => ({default: m.Clients})));
const DeviceInvoices = lazy(() => import('../features/invoices/DeviceInvoices').then(m => ({default: m.DeviceInvoices})));
const InvoiceDetail = lazy(() => import('../features/invoices/InvoiceDetail').then(m => ({default: m.InvoiceDetail})));
const InvoiceEditor = lazy(() => import('../features/invoices/InvoiceEditor').then(m => ({default: m.InvoiceEditor})));
const InvoiceList = lazy(() => import('../features/invoices/InvoiceList').then(m => ({default: m.InvoiceList})));
const ContactDialog = lazy(() => import('../features/clients/ContactDialog').then(m => ({default: m.ContactDialog})));
const NotificationsPage = lazy(() => import('../features/notifications/NotificationsPage').then(m => ({default: m.NotificationsPage})));
const SearchDialog = lazy(() => import('../features/search/SearchDialog').then(m => ({default: m.SearchDialog})));

const ChatSheet = lazy(() => import('../features/chat/ChatSheet').then(m => ({default: m.ChatSheet})));

const Automation = lazy(() => import('../features/automation/Automation').then(m => ({default: m.Automation})));
const Premium = lazy(() => import('../features/premium/Premium').then(m => ({default: m.Premium})));
const Settings = lazy(() => import('../features/settings/Settings').then(m => ({default: m.Settings})));
const Help = lazy(() => import('../features/help/Help').then(m => ({default: m.Help})));
const DeviceSetup = lazy(() => import('../features/onboarding/DeviceSetup').then(m=>({default:m.DeviceSetup})));
const Onboarding = lazy(() => import('../features/onboarding/Onboarding').then(m => ({default: m.Onboarding})));
const DesignGallery = lazy(() => import('../features/templates/DesignGallery').then(m => ({default: m.DesignGallery})));

const TAB_ROUTE: Record<Tab, Route> = {Home: {view: 'home'}, Invoices: {view: 'invoices'}, Templates: {view: 'templates'}, Automation: {view: 'automation'}, Clients: {view: 'clients'}};

/** Pages inside a main page. They keep the bottom bar; Back takes the place of the account and the three tools. */
function innerParent(route: Route): Route | null {
  if (route.view === 'client') return {view: 'clients'};
  if (route.view === 'notifications') return {view: 'home'};
  return route.view === 'invoice' || route.view === 'invoice-editor' ? {view: 'invoices'} : null;
}

function subscribeOnline(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => { window.removeEventListener('online', onChange); window.removeEventListener('offline', onChange); };
}

/** A new key opens a new page. The three policies are tabs of one page, so moving between them keeps it. */
function viewKey(route: Route): string {
  if (route.view !== 'settings') return route.view + ('id' in route ? route.id : '');
  const section = route.section ?? '';
  return 'settings' + (['terms-of-service', 'privacy-policy', 'retention'].includes(section) ? 'policies' : section);
}
function focusContent() {
  requestAnimationFrame(() => {
    const main = document.getElementById('content');
    // An in-page Settings link has already focused its target heading.
    if (document.activeElement?.matches('.settings-block [id^=sec-title-]')) return;
    main?.scrollTo({top: 0});
    main?.focus({preventScroll: true});
    window.scrollTo(0, 0);
  });
}

/** Tells the user when an Apple, Google or email-link sign-in came back without a session. */
function useSignInRedirectNotice() {
  const toast = useToast();
  useEffect(() => {
    void signInRedirect.then(result => {
      const message = pendingSignInNotice(result);
      if (!message) return;
      dismissSignInNotice();
      if (!['#signin', '#start'].includes(location.hash)) toast(message, 'error');
    });
  }, [toast]);
}

/** Accounts already offered onboarding in this page load (sessionStorage may be unavailable). */
const offeredOnboarding = new Set<string>();
/** After a first sign-in with no business profile, open onboarding once per browser session. */
function useFirstRunOnboarding(user: User | null, route: Route, start: () => void) {
  const {state} = useProfile();
  const {draftSender} = useDraft();
  const paid = useSubscription();
  const missing = (paid || !draftSender) && state.status === 'ready' && state.profile === null;
  useEffect(() => {
    if (!user) return;
    if (route.view === 'settings' && route.section === 'delete') {
      // Leaving a privacy task should return to Settings without interrupting with profile setup.
      offeredOnboarding.add(user.id);
      return;
    }
    if (!missing || route.view === 'welcome') return;
    if (offeredOnboarding.has(user.id)) return;
    offeredOnboarding.add(user.id);
    const key = 'vayad.onboarding.offered.' + user.id;
    try {
      if (sessionStorage.getItem(key)) return;
      sessionStorage.setItem(key, '1');
    } catch { /* storage unavailable: offer anyway */ }
    start();
  }, [user, missing, route, start]);
}

export function App({user, identityResolved, demoActive, demoAvailable, draftOwner, onSwitch}: {
  user: User | null; identityResolved: boolean; demoActive: boolean; demoAvailable: boolean; draftOwner: string; onSwitch: (choice: WorkspaceChoice) => void;
}) {
  const hash = useHash();
  const {state, capabilities} = useWorkspaceData();
  const paid = useSubscription();
  // The public page is for signed-out visitors only, so wait for the stored session before choosing it.
  const route: Route = !hash && identityResolved && !user && state.status === 'empty' ? {view: 'start'} : parseRoute(hash);
  const publicPage = route.view === 'start' || route.view === 'signin';
  // Only retain list context for a trip to an invoice. Never put searches in browser storage.
  const [recurringSourceId, setRecurringSourceId] = useState<string>();
  useEffect(() => {
    if (route.view !== 'settings' || route.section !== 'recurring') setRecurringSourceId(undefined);
  }, [hash]);
  const [listVisit, setListVisit] = useState(0);
  const invoiceList = useRef<InvoiceListPosition | null>(null);
  useEffect(() => {
    if (!['invoice', 'invoices', 'invoice-editor'].includes(route.view)) invoiceList.current = null;
  }, [route.view]);
  const lastTab = useRef<Tab>('Home');
  // Callback refs: the bars mount after the startup screen, so measuring must follow the elements themselves.
  useGlassScene();
  const [bottomBar, setBottomBar] = useState<HTMLDivElement | null>(null);
  const [topBar, setTopBar] = useState<HTMLElement | null>(null);
  const [offlineBar, setOfflineBar] = useState<HTMLDivElement | null>(null);
  const [actionSlot, setActionSlot] = useState<HTMLDivElement | null>(null);
  useBarInset('--bottom-h', [bottomBar]);
  useBarInset('--top-h', [topBar, offlineBar]);
  const tab = tabFor(route, lastTab.current);
  lastTab.current = tab;

  const data = demoActive && state.status === 'ready' ? state.data : null;

  const {draft, dirty, replace, remember, reset, draftSender, draftLogo, invoiceTitle} = useDraft();
  const {state: profileState} = useProfile();
  const premium = usePremiumDesigns();
  const checkout = usePlayCheckout(demoActive ? null : user?.id ?? null);
  const toast = useToast();
  const [prefs] = usePreferences();
  const [allowHelp, setAllowHelp] = useAiConsent(user?.id ?? null);
  const helpAvailable = paid && !!user && !demoActive && capabilities?.ai_assistant === true;
  const [searchOpen, setSearchOpen] = useState(false);
  const notices = useNotices({device: draftOwner, sample: data, followUps: capabilities?.follow_ups_configured === true,
    owner: paid && user && !demoActive && capabilities?.complete_drafts_configured === true ? user.id : null});
  /** Setup opened by itself for a new account, so someone who skipped the public page still gets the introduction. */
  const [newcomer, setNewcomer] = useState(false);
  const [account, setAccount] = useState<'closed' | 'switch' | 'signin'>(()=>resumingAddition() ? 'signin' : 'closed');
  /** The id of a client being added from the plus menu. It is chosen here, so their page can open once saved. */
  const [newClient, setNewClient] = useState<string | null>(null);
  const [chatOpen, setChatOpen] = useState(false);
  /** Kept after the sheet closes: once used, the sheet stays mounted so its answers can finish. */
  const [chatRequest, setChatRequest] = useState<ChatRequest | null>(null);
  const [pending, setPending] = useState<Draft | 'blank' | null>(null);
  useKeyboardInset();
  const starting = !hash && !user && (state.status === 'loading' || !identityResolved);
  // Someone who arrives on the public page has already seen Vayad: no intro when they enter the app.
  const {playing, done} = useIntro(!publicPage && !starting, publicPage);
  // Home's code arrives while the opening animation plays, so Home is there the moment it ends.
  const homeNext = playing && paid && route.view === 'home';
  useEffect(() => { if (homeNext) loadHome().catch(() => undefined); }, [homeNext]);
  const sendNext = route.view === 'home' && !!notices.ready?.messages.length;
  useEffect(() => { if (sendNext) loadReadyList().catch(() => undefined); }, [sendNext]);

  // Move focus to the new view only when the route actually changes (not on mount or StrictMode re-runs).
  const pageHash = hash.split('?')[0];
  const lastHash = useRef(pageHash);
  useEffect(() => {
    if (lastHash.current === pageHash) return;
    lastHash.current = pageHash;
    focusContent();
  }, [pageHash]);

  // Only a new page changes it, so the file name that printing puts here for a moment stays. A settings page adds its
  // own name right after this.
  const name = pageName(route);
  useLayoutEffect(() => { document.title = name; }, [name]);

  // Direction of travel along the dock, recorded at navigation time (Back/Forward simply crossfade).
  const travel = useRef<{hash: string; dir: number}>({hash: '', dir: 0});
  // Where onboarding returns to when it is finished, skipped or closed.
  const beforeWelcome = useRef<Route>({view: 'home'});
  const beforePremium = useRef<Route>({view: 'home'});
  const open = (next: Route) => {
    // A global destination starts a new list. In-list chips use replace, and Back restores the prior visit.
    if (next.view === 'invoices') {
      invoiceList.current = null;
      setListVisit(n => n + 1);
      if (route.view === 'invoices') focusContent();
    }
    if (next.view === 'welcome' && route.view !== 'welcome') beforeWelcome.current = route;
    if (next.view === 'premium' && route.view !== 'premium') beforePremium.current = route;
    travel.current = {hash: routeHash(next), dir: Math.sign(TABS.indexOf(tabFor(next, tab)) - TABS.indexOf(tab))};
    navigate(next);
  };
  const direction = travel.current.hash === hash ? travel.current.dir : 0;
  const online = useSyncExternalStore(subscribeOnline, () => navigator.onLine, () => true);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!publicPage && !playing && !starting && !document.querySelector('dialog[open]') && (event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [publicPage, playing, starting]);
  const sellerName = data?.workspace_name ?? draftSender;
  const clientNames = data?.clients.map(c => c.name) ?? [];

  function switchWorkspace(next: WorkspaceChoice) {
    if (user && dirty && (next === 'demo') !== demoActive && !remember(draft)) {
      toast('Your invoice couldn’t be saved on this device, so nothing was switched.', 'error');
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
  function invoiceClient(client: InvoicedClient, start: Partial<Draft> = {}) {
    const base = {...blankDraft(start.currency ?? prefs.homeCurrency, prefs.paymentTermsDays), ...start, clientName: client.name};
    const own = !demoActive && profileState.status === 'ready' && (client.email || client.design);
    if (!own) { startDraft(base); return; }
    const profile = paid ? profileState.profile : null;
    const fields = startingFields({profile, sellerName, premium, title: invoiceTitle, logo: paid ? profile?.logo || draftLogo || null : null});
    startDraft({...base, snapshot: snapshotFields(clientFields(fields, client))});
  }
  function fromProposal(p: DraftProposal, currency: string, client: Contact | null) {
    invoiceClient({name: client?.name ?? p.client, email: client?.email ?? ''}, {currency, ...(p.termsDays === undefined ? {} : {termsDays: p.termsDays}),
      ...(client && premium && user && !demoActive ? {designOf: client.id} : {}),
      lines: [{id: 0, description: p.description, quantity: p.quantity, unit: p.unit, unit_price: p.unitPrice, discount_percent: '0', tax_percent: '0'}]});
  }
  function fromOlder(record: SavedDraft) {
    const base = blankDraft(record.currency, prefs.paymentTermsDays);
    startDraft({...base, legacy: true, lines: record.items.map((item, id) => ({id, description: '', quantity: item.quantity, unit: '', unit_price: item.unit_price, discount_percent: '0', tax_percent: '0'}))});
  }

  const profileName = typeof user?.user_metadata.display_name === 'string' ? user.user_metadata.display_name.trim() : '';
  const identity: Identity = demoActive
    ? {title: data?.workspace_name ?? 'Horizon', name: data?.workspace_name ?? 'Horizon', subtitle: 'Business workspace', brand: false, synced: false}
    : user ? {title: profileName || user.email || 'Personal', name: firstName(profileName, user.user_metadata.full_name, user.user_metadata.name), subtitle: paid ? 'Personal workspace' : 'Free · This device', brand: false, synced: paid}
    : {title: 'Vayad', name: '', subtitle: privateStorageConfigured ? 'Sign in to sync' : 'On this device', brand: true, synced: false};

  const canDesign = capabilities?.ai_designs_configured === true;
  function openChat(request: ChatRequest) {
    setChatRequest(request);
    setChatOpen(true);
  }
  const designInChat = () => openChat({id: newId(), kind: 'design'});

  function quick(action: QuickAction) {
    if (action === 'invoice') startDraft('blank');
    else if (action === 'templates') open({view: 'templates'});
    else if (action === 'design') designInChat();
    else if (demoActive) open({view: 'clients'});
    else if (user) setNewClient(crypto.randomUUID());
    else setAccount('signin');
  }

  // The bars keep the same handlers, so typing in the editor never draws them again.
  const showAccount = useStable(() => setAccount('switch'));
  const showSearch = useStable(() => setSearchOpen(true));
  const showNotices = useStable(() => open({view: 'notifications'}));
  const showSettings = useStable(() => open({view: 'settings', section: null}));
  const leavePage = useStable(() => goBack(innerParent(route) ?? {view: 'home'}));
  const ask = useStable((text: string) => openChat({id: newId(), kind: 'message', text}));
  const startSomething = useStable(quick);
  const selectTab = useStable((next: Tab) => { haptic(); open(TAB_ROUTE[next]); });

  // Settings and onboarding are full-screen pages (owner direction): no app header, composer or
  // dock; their own pinned title row carries the way back.
  useFirstRunOnboarding(user, route, () => { setNewcomer(true); open({view: 'welcome'}); });
  useSignInRedirectNotice();
  if (starting) return <Boot/>;
  if (playing) return <Intro onDone={done}/>;
  const fullScreen = publicPage || route.view === 'help' || route.view === 'settings' || route.view === 'welcome' || route.view === 'premium';

  const parent = innerParent(route);

  /** Takes the place of the setup, so Back returns to the page the setup was opened from. */
  const startInvoicing = () => navigate({view: 'invoice-editor'}, {replace: true, retainOrigin: true});
  const locked = (title:string) => <PlanRequired level={1} title={title} onCompare={()=>open({view:'premium'})}/>;
  let view;
  switch (route.view) {
    case 'start': case 'signin':
      view = <Landing signIn={route.view === 'signin'}/>;
      break;
    case 'automation': if(!paid) view=locked('Automation'); break; // Retained below during a trip to history or recurring drafts.
    case 'home': view = !paid ? <DeviceWorkspace owner={user?.id ?? null} onNew={()=>startDraft('blank')} onOpen={open}/> : <Home user={demoActive ? null : user} notices={notices} demoActive={demoActive} onSignIn={() => setAccount('signin')} onNewInvoice={() => startDraft('blank')}
      onOpen={open} onOpenSaved={startDraft} onNotices={showNotices}/>; break;
    case 'invoices': view = !paid ? <DeviceInvoices onNew={() => startDraft('blank')} onOpen={open}/> : <InvoiceList key={listVisit} filter={route.filter} position={invoiceList} demoActive={demoActive} user={demoActive ? null : user} onNewInvoice={() => startDraft('blank')} onOpen={open} onOpenSaved={startDraft} onOpenOlder={fromOlder} onChanged={notices.reload}/>; break;
    case 'invoice-editor': view = <InvoiceEditor user={demoActive ? null : user} clientNames={clientNames} sellerName={sellerName} personalBranding={paid && !demoActive}
      onRecurring={id => { setRecurringSourceId(id); open({view:'settings', section:'recurring'}); }}/>; break;
    case 'invoice': view = !paid ? locked('Invoice archive') : <InvoiceDetail demoActive={demoActive} id={route.id} onOpen={open}/>; break;
    // Owner direction (14 December): the 30-template catalog is retired from the app. Templates shows the
    // free standard invoice and every premium design; only a plan that includes them can apply one.
    case 'templates': view = <DesignGallery onSetup={() => open({view: 'welcome'})} onNewInvoice={() => startDraft('blank')}
      onUnlock={() => open({view: 'premium'})} onDesign={canDesign ? designInChat : null}/>; break;
    case 'clients': view = <Clients onInvoiceClient={name => invoiceClient({name})} demoActive={demoActive} user={user} onSignIn={() => setAccount('signin')} onOpen={open}/>; break;
    case 'client': view = demoActive ? <ClientDetail demoActive onInvoiceClient={name => invoiceClient({name})} id={route.id} onOpen={open}/>
      : user && privateStorageConfigured ? <ClientPage key={user.id + route.id} owner={user.id} id={route.id} onInvoiceClient={invoiceClient} onOpen={open}/>
      : <Clients onInvoiceClient={name => invoiceClient({name})} demoActive={false} user={user} onSignIn={() => setAccount('signin')} onOpen={open}/>; break;
    case 'settings': view = <Settings recurringSourceId={recurringSourceId} allowHelp={allowHelp && helpAvailable} setAllowHelp={setAllowHelp} section={route.section} user={user} demoActive={demoActive} draftOwner={draftOwner} onOpen={open}
      exitTo={TAB_ROUTE[tab]} onSignIn={() => setAccount('signin')}/>; break;
    case 'notifications': view = <NotificationsPage key={draftOwner} notices={notices} paid={paid} onOpen={open}/>; break;
    case 'help': view = <Help onOpen={open}/>; break;
    case 'welcome': view = <FilmGate active={newcomer}>{!paid ? <DeviceSetup onClose={()=>goBack(beforeWelcome.current)}
      onStart={startInvoicing}/> : <Onboarding user={user} onDone={() => goBack(beforeWelcome.current)} onStart={startInvoicing}/>}</FilmGate>; break;
    case 'premium': view = <Premium checkout={checkout} onClose={() => goBack(beforePremium.current)} onOpen={open}/>; break;
  }

  return <>
    <a className="skip" href="#content" onClick={event => { event.preventDefault(); focusContent(); }}>Skip to content</a>
    {!fullScreen && (parent
      ? <InnerHeader label={backLabel(parent)} onBack={leavePage} slot={setActionSlot} measure={setTopBar}/>
      : <Header {...identity} news={notices.news} today={notices.today} opens={fixtureWorkspace ? 'Switch account' : 'Your account'} measure={setTopBar} onAccount={showAccount} onSearch={showSearch} onNotifications={showNotices} onSettings={showSettings}/>)}
    {!online && <div className="offline" role="status" ref={setOfflineBar}><Icon as={WifiOff} size={16}/>You’re offline. Your invoice stays on this device.</div>}
    <main id="content" tabIndex={-1} className={'content' + (fullScreen ? ' full-screen' : '')} data-direction={direction > 0 ? 'forward' : direction < 0 ? 'back' : 'none'}>
      {paid && (route.view === 'automation' || (route.view === 'settings' && previousView() === 'automation')) &&
        <Activity mode={route.view === 'automation' ? 'visible' : 'hidden'}>
          <div className="view"><LoadBoundary area="automation" kind="view"><Suspense fallback={<RouteSkeleton/>}>
            <Automation owner={demoActive ? null : user?.id ?? null} onOpen={open} onOpenInvoice={startDraft}/>
          </Suspense></LoadBoundary></div>
        </Activity>}
      {(route.view !== 'automation' || !paid) && <div className="view" key={viewKey(route)}><LoadBoundary area={route.view} kind="view"><Suspense fallback={<RouteSkeleton/>}><ActionSlotProvider value={actionSlot}>{view}</ActionSlotProvider></Suspense></LoadBoundary></div>}
    </main>
    {/* Kept mounted while hidden so text typed in the composer survives a visit to Settings. */}
    <div className="bottom" ref={setBottomBar} hidden={fullScreen} inert={fullScreen}>
      <EdgeBlur/>
      {paid && <Composer demoActive={demoActive} canDesign={canDesign} onSubmit={ask} onQuick={startSomething}/>}
      <Dock active={tab} onSelect={selectTab}/>
    </div>

    <LoadBoundary area="dialog" kind="dialog" onClose={() => { setSearchOpen(false); setAccount('closed'); setNewClient(null); setChatOpen(false); }}>
    <Suspense fallback={<div role="status" className="dialog-wait">Opening…</div>}>
    {searchOpen && <SearchDialog owner={user && !demoActive ? user.id : null} savedDrafts={capabilities?.complete_drafts_configured === true} dirty={dirty}
      onNewInvoice={() => startDraft('blank')} onClose={() => setSearchOpen(false)} data={data} onOpen={open} onOpenDraft={startDraft}/>}
    {newClient && user && <ContactDialog owner={user.id} paid={paid} contact={{id: newClient, name: '', email: ''}} onClose={() => setNewClient(null)}
      onSaved={() => { setNewClient(null); open({view: 'client', id: newClient}); }}/>}
    {account !== 'closed' && <AccountDialog onOpen={open} key={account === 'signin' ? 'signin' : 'switch'} open startWithSignIn={account === 'signin'} onClose={() => setAccount('closed')}
      user={user} demoAvailable={demoAvailable} active={demoActive ? 'demo' : 'personal'} onSwitch={switchWorkspace}/>}
    {chatRequest && (paid || canDesign) && <ChatSheet key={draftOwner} owner={draftOwner} open={chatOpen} request={chatRequest} onClose={() => setChatOpen(false)}
      currency={prefs.homeCurrency} knownClients={clientNames} canDesign={canDesign} backgrounds={capabilities?.ai_backgrounds_configured === true}
      liveOwner={helpAvailable ? user.id : null} allowHelp={allowHelp && helpAvailable} setAllowHelp={setAllowHelp} onInvoice={() => startDraft('blank')}
      actions={{onDraft: fromProposal, onSetup: () => open({view: 'welcome'}), onUnlock: () => open({view: 'premium'}),
        onNavigate: target => open(target === 'automation' ? {view: 'automation'} : TAB_ROUTE[target === 'invoices' ? 'Invoices' : target === 'clients' ? 'Clients' : 'Templates'])}}/>}
    </Suspense>
    </LoadBoundary>
    <ChangedElsewhere/>
    <Dialog open={pending !== null} onClose={() => setPending(null)} title={pending !== null && pending !== 'blank' && (pending.cloud || pending.legacy) ? 'Open another invoice?' : 'Start a new invoice?'} size="sm"
      description={paid ? 'This replaces the invoice you have open. Save it first to keep your changes.' : 'This replaces the invoice you have open. Download its PDF first to keep a copy.'}>
      <div className="button-row stretch">
        <button type="button" className="button secondary" data-autofocus onClick={() => setPending(null)}>Keep editing</button>
        <button type="button" className="button primary" onClick={() => pending && applyDraft(pending)}>{pending !== null && pending !== 'blank' && (pending.cloud || pending.legacy) ? 'Open invoice' : 'Start new invoice'}</button>
      </div>
    </Dialog>
  </>;
}
