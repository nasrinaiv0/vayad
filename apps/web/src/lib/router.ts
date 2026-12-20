import {useSyncExternalStore} from 'react';

export type Tab = 'Home' | 'Invoices' | 'Templates' | 'Automation' | 'Clients';
export const TABS: readonly Tab[] = ['Home', 'Invoices', 'Templates', 'Automation', 'Clients'];

const INVOICE_FILTERS = ['issued', 'outstanding', 'overdue', 'draft', 'ready', 'sent', 'partially_paid', 'paid', 'void'] as const;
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
  | {view: 'help'}
  | {view: 'welcome'}
  | {view: 'premium'};

const SEGMENT = /^[A-Za-z0-9_-]{1,64}$/;

// Local URLs are explicit. Old links into a private workspace still require identity verification.
export const isLocalHash = (hash: string) => hash.startsWith('#local/');

export function parseRoute(hash: string): Route {
  if (isLocalHash(hash)) hash = hash.slice('#local/'.length);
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
    case 'help': return {view: 'help'};
    case 'welcome': return {view: 'welcome'};
    case 'premium': return {view: 'premium'};
    default: return {view: 'home'};
  }
}

export function routeHash(route: Route, local = isLocalHash(window.location.hash)): string {
  const hash = destination(route);
  if (!local || route.view === 'start' || route.view === 'signin') return hash;
  return '#local/' + hash.slice(1);
}

function destination(route: Route): string {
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
    case 'help': return '#help';
    case 'welcome': return '#welcome';
    case 'premium': return '#premium';
  }
}

/** Dock tab owning a route. Settings and Help keep the tab they were opened from. */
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

export function navigate(route: Route, options: {replace?: boolean; retainOrigin?: boolean; local?: boolean} = {}): void {
  const hash = routeHash(route, options.local);
  if (window.location.hash === hash) return;
  if (options.replace) {
    const from = options.retainOrigin ? previousView() : undefined;
    window.history.replaceState(from ? {vayadFrom:from, destination:hash} : null, '', hash);
  } else {
    const fromList = route.view === 'invoice' && parseRoute(window.location.hash).view === 'invoices';
    const secondary = route.view === 'settings' || route.view === 'help' || route.view === 'welcome' || route.view === 'premium';
    // Only record a route kind, never identifiers, query text or invoice contents.
    const source = parseRoute(window.location.hash);
    const state = secondary ? {vayadFrom: source.view, destination: hash} : fromList ? {fromInvoices:true} : null;
    window.history.pushState(state, '', hash);
  }
  window.dispatchEvent(new PopStateEvent('popstate'));
}

/** A direct link has no known in-app predecessor. Never send it to another site. */
export function previousView(): Route['view'] | undefined {
  const state = window.history.state;
  return state?.destination === window.location.hash ? state.vayadFrom : undefined;
}

export function goBack(fallback:Route) {
  if (previousView() && history.length > 1) history.back();
  else navigate(fallback, {replace:true});
}
