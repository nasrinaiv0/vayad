import {useSyncExternalStore} from 'react';

export type Tab = 'Home' | 'Invoices' | 'Templates' | 'Automation' | 'Clients';
export const TABS: readonly Tab[] = ['Home', 'Invoices', 'Templates', 'Automation', 'Clients'];

export type Route =
  | {view: 'home'}
  | {view: 'start'}
  | {view: 'signin'}
  | {view: 'automation'}
  | {view: 'invoices'}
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

export function parseRoute(hash: string): Route {
  const [head = '', id = ''] = hash.replace(/^#\/?/, '').toLowerCase().split('/');
  const safe = SEGMENT.test(id) ? id : '';
  switch (head) {
    case 'invoices':
      if (safe === 'new') return {view: 'invoice-editor'};
      return safe ? {view: 'invoice', id: safe} : {view: 'invoices'};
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

export function routeHash(route: Route): string {
  switch (route.view) {
    case 'home': return '#home';
    case 'start': return '#start';
    case 'signin': return '#signin';
    case 'automation': return '#automation';
    case 'invoices': return '#invoices';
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

export function navigate(route: Route, options: {replace?: boolean} = {}): void {
  const hash = routeHash(route);
  if (window.location.hash === hash) return;
  if (options.replace) window.history.replaceState(null, '', hash);
  else window.history.pushState(null, '', hash);
  window.dispatchEvent(new PopStateEvent('popstate'));
}
