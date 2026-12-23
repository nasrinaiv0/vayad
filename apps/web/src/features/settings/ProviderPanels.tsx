import {Suspense, lazy, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {Badge} from '../../components/ui/primitives';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {getJson, hasFields, isArrayOf, isObject} from '../../lib/api';
import type {Route} from '../../lib/router';
import {isCapabilities} from '../../lib/workspace';
import type {components} from '../../schema';
import {Block, Info} from './SettingsParts';

const MailProviderList = lazy(() => import('../mail/MailProviderList').then(m => ({default: m.MailProviderList})));
const MyMailboxes = lazy(() => import('../mailboxes/MyMailboxes').then(m => ({default: m.MyMailboxes})));
const MailProviderPage = lazy(() => import('../mail/MailProviderPage').then(m => ({default: m.MailProviderPage})));

export type SettingsStatus = components['schemas']['SettingsStatus'];
export type Provider = SettingsStatus['providers'][number];
export const PROVIDERS: Record<Provider['id'], string> = {
  gmail: 'Gmail', outlook: 'Microsoft Outlook', paymongo: 'PayMongo', maya: 'Maya Checkout',
};

const isBool = (value: unknown) => typeof value === 'boolean';

export function isProvider(value: unknown): value is Provider {
  return isObject(value) && typeof value.id === 'string' && Object.hasOwn(PROVIDERS, value.id) &&
    (value.id === 'gmail' || value.id === 'outlook'
      ? value.kind === 'email' && typeof value.connection_available === 'boolean'
      : value.kind === 'payment' && value.connection_available === false);
}

export function isSettingsStatus(value: unknown): value is SettingsStatus {
  return isObject(value) && isCapabilities(value.capabilities) && value.automation_mode === 'preview-only' &&
    hasFields(value.ai_setup, {designs: isBool, help: isBool, backgrounds: isBool}) &&
    isArrayOf(value.providers, isProvider) && value.providers.length === Object.keys(PROVIDERS).length &&
    new Set(value.providers.map(provider => provider.id)).size === value.providers.length;
}

export function useSettingsStatus() {
  const [state, setState] = useState<{data?: SettingsStatus; failed?: true}>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setState({});
    getJson('/api/v1/settings/status', isSettingsStatus, controller.signal)
      .then(data => { if (!controller.signal.aborted) setState({data}); })
      .catch(() => { if (!controller.signal.aborted) setState({failed: true}); });
    return () => controller.abort();
  }, [attempt]);
  return {state, retry: () => setAttempt(n => n + 1)};
}

export function Connected({user, onOpen, onSignIn}: {user: User | null; onOpen: (route: Route) => void; onSignIn: () => void}) {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  const providers = state.data?.providers ?? [];
  const available = {gmail: false, outlook: false};
  for (const p of providers) if (p.id === 'gmail' || p.id === 'outlook') available[p.id] = p.connection_available;
  const own = state.data?.capabilities.mailboxes_configured === true;
  // Business workspaces connect their own sender for reminders, separately from a person's mailboxes.
  const business = !own || available.gmail || available.outlook;
  return <div className="panel-stack">
    <section className="settings-group" aria-labelledby="connected-email">
      <h2 id="connected-email">Email</h2>
      {!state.data ? <PanelSkeleton label="Checking provider availability"/> : <Suspense fallback={<PanelSkeleton label="Loading email accounts" rows={2}/>}>
        {own ? <MyMailboxes owner={user?.id ?? null} onSignIn={onSignIn}/> : <MailProviderList owner={user?.id ?? null} available={available} onOpen={onOpen}/>}</Suspense>}
    </section>
    {own && business && <section className="settings-group" aria-labelledby="connected-business">
      <h2 id="connected-business">Business reminders</h2>
      <Suspense fallback={<PanelSkeleton label="Loading business email" rows={2}/>}><MailProviderList owner={user?.id ?? null} available={available} onOpen={onOpen}/></Suspense>
    </section>}
    <Block anchor="methods" title="Payment methods">
      {state.data ? <>
        <ul className="card grouped">{providers.filter(provider => provider.kind === 'payment').map(provider => <li key={provider.id} className="grouped-row">
          <span className="grouped-label">{PROVIDERS[provider.id]}</span>
          <Badge>Unavailable</Badge>
        </li>)}</ul>
        <p className="fine-print">Vayad doesn’t collect payments. Keep card and bank credentials out of invoices.</p>
      </> : <PanelSkeleton label="Checking payment availability" rows={2}/>}
    </Block>
  </div>;
}

export function EmailProvider({provider, user, onSignIn, onOpen}: {provider: 'gmail' | 'outlook'; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  if (!state.data) return <PanelSkeleton label={'Loading ' + (provider === 'gmail' ? 'Gmail' : 'Outlook')}/>;
  const available = state.data.providers.some(p => p.id === provider && p.connection_available);
  return <Suspense fallback={<PanelSkeleton label="Loading email accounts"/>}>
    <MailProviderPage provider={provider} owner={user?.id ?? null} available={available} onSignIn={onSignIn} onOpen={onOpen}/></Suspense>;
}


export function ServiceStatus() {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  if (!state.data) return <PanelSkeleton label="Checking service status" rows={3}/>;
  const {capabilities, automation_mode: automation} = state.data;
  return <div className="panel-stack"><Info rows={[
    ['Vayad service', capabilities.mode === 'draft-only' ? 'Operational · draft-only' : 'Operational'],
    ['Invoice issuance', capabilities.issuance ? 'Enabled' : 'Off'],
    ['Email sending', capabilities.email_live || capabilities.invoice_email_configured || capabilities.mailboxes_configured ? 'Enabled' : 'Off'],
    ['Payments', capabilities.payments_live ? 'Enabled' : 'Off'],
    ['Automation', automation === 'preview-only' ? 'Preview and dry run' : automation],
  ]}/><button type="button" className="button secondary" onClick={retry}>Check again</button></div>;
}

export function StatusUnavailable({retry}: {retry: () => void}) {
  return <div className="card panel-card"><p role="alert">Vayad could not verify service availability.</p>
    <div><button type="button" className="button secondary" onClick={retry}>Try again</button></div></div>;
}
