import {useSyncExternalStore} from 'react';

export type Tab = 'Home' | 'Invoices' | 'Templates' | 'Automation' | 'Clients';
export const TABS: readonly Tab[] = ['Home', 'Invoices', 'Templates', 'Automation', 'Clients'];

/** The last two belong to a person's own invoices. The sample workspace knows the others. */
const INVOICE_FILTERS = ['issued', 'outstanding', 'overdue', 'draft', 'ready', 'sent', 'partially_paid', 'paid', 'void', 'due', 'archived'] as const;
export type InvoiceFilter = typeof INVOICE_FILTERS[number];

export type Route =
  | {view: 'home'}
  | {view: 'start'}
  | {view: 'signin'}
  | {view: 'automation'}
  | {view: 'invoices'; filter?: InvoiceFilter | undefined}
  | {view: 'invoice-editor'}
  | {view: 'invoice'; id: string}
  | {view: 'templates'}
  | {view: 'clients'}
  | {view: 'client'; id: string}
  | {view: 'settings'; section: string | null}
  | {view: 'notifications'}
  | {view: 'help'}
  | {view: 'welcome'; step?: string}
  | {view: 'premium'};

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

// Recognize old bookmarks for the entry gate. Never create new local workspace URLs.
export const isLocalHash = (hash: string) => hash.startsWith('#local/');

export function parseRoute(hash: string): Route {
  if (isLocalHash(hash)) return hash === '#local/templates' ? {view:'templates'} : {view:'signin'};
  const [path = '', query] = hash.replace(/^#\/?/, '').toLowerCase().split('?');
  const [head = '', id = ''] = path.split('/');
  const safe = SEGMENT.test(id) ? id : '';
  switch (head) {
    case 'invoices': {
      if (safe === 'new') return {view: 'invoice-editor'};
      if (safe) return {view: 'invoice', id: safe};
      const status = new URLSearchParams(query).get('status');
      return {view: 'invoices', filter: INVOICE_FILTERS.find(value => value === status)};
    }
    case 'templates': return {view: 'templates'};
    case 'start': return {view: 'start'};
    case 'signin': return {view: 'signin'};
    case 'automation': return {view: 'automation'};
    case 'clients': return safe ? {view: 'client', id: safe} : {view: 'clients'};
    case 'settings': return {view: 'settings', section: safe || null};
    case 'notifications': return {view: 'notifications'};
    case 'help': return {view: 'help'};
    case 'welcome': {
      const step = new URLSearchParams(query).get('step') ?? '';
      return SEGMENT.test(step) ? {view: 'welcome', step} : {view: 'welcome'};
    }
    case 'premium': return {view: 'premium'};
    default: return {view: 'home'};
  }
}

export function routeHash(route: Route): string {
  switch (route.view) {
    case 'home': return '#home';
    case 'start': return '#start';
    case 'signin': return '#signin';
    case 'automation': return '#automation';
    case 'invoices': return route.filter ? '#invoices?status=' + route.filter : '#invoices';
    case 'invoice-editor': return '#invoices/new';
    case 'invoice': return '#invoices/' + route.id;
    case 'templates': return '#templates';
    case 'clients': return '#clients';
    case 'client': return '#clients/' + route.id;
    case 'settings': return route.section ? '#settings/' + route.section : '#settings';
    case 'notifications': return '#notifications';
    case 'help': return '#help';
    case 'welcome': return route.step ? '#welcome?step=' + route.step : '#welcome';
    case 'premium': return '#premium';
  }
}

const PAGE_NAME: Record<Exclude<Route['view'], 'start'>, string> = {
  signin: 'Sign in', home: 'Home', invoices: 'Invoices', 'invoice-editor': 'New invoice', invoice: 'Invoice', templates: 'Templates',
  automation: 'Automation', clients: 'Clients', client: 'Client', notifications: 'Notifications', settings: 'Settings', help: 'Help', welcome: 'Set up', premium: 'Plans',
};
/** The name in the browser's tab and history. It never holds a client's name or an invoice number. */
export const pageName = (route: Route): string => route.view === 'start' ? 'Vayad · Invoicing, minus the fuss' : PAGE_NAME[route.view] + ' · Vayad';

/** Dock tab owning a route. Notifications, Settings and Help keep the tab they were opened from. */
export function tabFor(route: Route, previous: Tab): Tab {
  switch (route.view) {
    case 'home': return 'Home';
    case 'automation': return 'Automation';
    case 'invoices': case 'invoice-editor': case 'invoice': return 'Invoices';
    case 'templates': return 'Templates';
    case 'clients': case 'client': return 'Clients';
    default: return previous;
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener('hashchange', onChange);
  window.addEventListener('popstate', onChange);
  return () => {
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener('popstate', onChange);
  };
}

export function useHash(): string {
  return useSyncExternalStore(subscribe, () => window.location.hash, () => '');
}

export function navigate(route: Route, options: {replace?: boolean; retainOrigin?: boolean} = {}): void {
  const hash = routeHash(route);
  if (window.location.hash === hash) return;
  if (options.replace) {
    const from = options.retainOrigin ? previousView() : undefined;
    window.history.replaceState(from ? {vayadFrom:from, destination:hash} : null, '', hash);
  } else {
    // Only record a route kind, never identifiers, query text or invoice contents.
    const source = parseRoute(window.location.hash);
    const steps = source.view === route.view ? stepsBefore() + 1 : 0;
    window.history.pushState(INNER.has(route.view) ? {vayadFrom: source.view, destination: hash, ...(steps ? {steps} : {})} : null, '', hash);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** Pages inside another page. Each one shows Back and returns to where it was opened from. */
const INNER: ReadonlySet<Route['view']> = new Set(['invoice-editor', 'invoice', 'client', 'notifications', 'settings', 'help', 'welcome', 'premium']);

const VIEW_NAME: Record<Route['view'], string> = {
  home: 'home', start: 'Vayad', signin: 'sign in', automation: 'automation', invoices: 'invoices', 'invoice-editor': 'your invoice', invoice: 'the invoice',
  templates: 'templates', clients: 'clients', client: 'the client', notifications: 'notifications', settings: 'settings', help: 'help', welcome: 'setup', premium: 'premium',
};
/** What Back says to a screen reader: the page it was opened from, or the page it falls back to. */
export function backLabel(fallback: Route): `Back to ${string}` {
  return `Back to ${VIEW_NAME[previousView() ?? fallback.view]}`;
}

/** A direct link has no known in-app predecessor. Never send it to another site. */
export function previousView(): Route['view'] | undefined {
  const state = window.history.state;
  return state?.destination === window.location.hash ? state.vayadFrom : undefined;
}

/** How many steps of the same page lie before this one. */
const stepsBefore = (): number => window.history.state?.destination === window.location.hash ? window.history.state.steps ?? 0 : 0;

/** Leaves a page that was walked through in steps: back to its first step, then on. Back doesn't return to a finished step. */
export function leaveSteps(then: () => void): void {
  const steps = stepsBefore();
  if (!steps) { then(); return; }
  window.addEventListener('popstate', then, {once: true});
  window.history.go(-steps);
}

export function goBack(fallback:Route) {
  if (previousView() && history.length > 1) history.back();
  else navigate(fallback, {replace:true});
}
