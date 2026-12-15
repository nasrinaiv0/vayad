import {requiresSubscription,useSubscription} from '../../lib/entitlement';
import {PlanRequired} from '../device/DeviceWorkspace';
import {deviceSlot} from '../account/deviceAccounts';
import {signOut} from '../account/privateWorkspace';
import {WeatherSetting} from '../weather/Weather';
import {goBack, previousView} from '../../lib/router';
import {lazy, Suspense, useEffect, useRef, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft} from 'lucide-react';
import {Dialog} from '../../components/ui/Dialog';
import {Badge, Icon, SearchField, Segmented, Toggle} from '../../components/ui/primitives';
import {ApiError, getJson, isArrayOf, isObject} from '../../lib/api';
import {deviceKeysFor, parseDraft, useDraft, type Draft} from '../../lib/draft';
import {useProfile} from '../../lib/profile';
import {prepareDraftLogo, useDraftLogoUrl} from '../../lib/draftLogo';
import {resetPreferences, usePreferences, type Corners, type DisplayFont, type InvoiceRange, type Preferences, type TextSize, type Theme} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {formatInstant, activityText} from '../../lib/format';
import {assertPersonalSession, collectPersonalRecords} from '../../lib/personalRecords';
import {isCapabilities, useWorkspaceData} from '../../lib/workspace';
import type {components} from '../../schema';
import {fixtureWorkspace,workspace} from '../../utils/supabase/client';
import './settings.css';
import {BusinessProfiles} from './BusinessProfiles';
import {AccountSessions} from './AccountSessions';
import {AccountMfa} from './AccountMfa';
import {PrivacyRequests} from './PrivacyRequests';
import {MarketPreferences} from './MarketPreferences';
import {Markets, Policy} from './Policies';
import {RecurringDraftHistory, RecurringDrafts} from './RecurringDrafts';
import {PANEL_PARENT, PANEL_TITLE, SETTINGS, isPanel, type PanelId, type SettingRow} from './settingsCatalog';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {FilePicker} from '../../components/ui/FilePicker';
import {PanelSkeleton} from '../../components/ui/Skeletons';

const MailProviderList = lazy(() => import('../mail/MailProviderList').then(m => ({default: m.MailProviderList})));
const MailProviderPage = lazy(() => import('../mail/MailProviderPage').then(m => ({default: m.MailProviderPage})));
const AutomationStudio = lazy(() => import('../automation/AutomationStudio').then(m => ({default:m.AutomationStudio})));

const SETTING_ROWS = SETTINGS.flatMap(group => group.rows);
const groupId = (title: string) => 'settings-' + title.toLowerCase().replace(/[^a-z]+/g, '-');

type HelpPreferences = {allowHelp:boolean;setAllowHelp:(state:boolean)=>void};

export function Settings({allowHelp, setAllowHelp, section, user, demoActive, draftOwner, recurringSourceId, onOpen, onExit, onSignIn}: HelpPreferences & {
  section: string | null; user: User | null; demoActive: boolean; draftOwner: string;
  recurringSourceId?: string | undefined;
  onOpen: (route: Route) => void; onExit: () => void; onSignIn: () => void;
}) {
  const [query, setQuery] = useState('');
  const paid = useSubscription();
  const panel = isPanel(section) ? section : null;
  const unavailable = SETTING_ROWS.find(row => row.id === section && row.kind.type === 'soon');
  const parent = panel ? PANEL_PARENT[panel] : undefined;
  const source = previousView();
  const backLabel = source && source !== 'settings' ? 'Back to ' + source.replace('-', ' ')
    : parent ? 'Back to ' + PANEL_TITLE[parent] : 'Back to settings';
  if (panel || unavailable) {
    return <section className={'settings' + (panel === 'automation' ? ' settings-wide' : '')} aria-labelledby="panel-title">
      <div className="back-header">
        <BackButton label={backLabel} onClick={() => goBack({view: 'settings', section: parent ?? null})}/>
        {/* Provider pages carry their name in a hero card, like the app's other detail pages. */}
        <h1 id="panel-title" className={parent ? 'visually-hidden' : undefined}>{panel ? PANEL_TITLE[panel] : unavailable?.label}</h1>
      </div>
      <div className="settings-scroll" tabIndex={0}>
        <div className="panel-body">{!paid && requiresSubscription(panel)
          ? <PlanRequired title={panel ? PANEL_TITLE[panel] : 'Premium'} onCompare={()=>onOpen({view:'premium'})}/>
          : panel ? <Panel allowHelp={allowHelp} setAllowHelp={setAllowHelp} id={panel} user={user} demoActive={demoActive} draftOwner={draftOwner} recurringSourceId={recurringSourceId} onOpen={onOpen} onSignIn={onSignIn}/>
          : unavailable?.kind.type === 'soon' && <div className="card panel-card"><div><Badge>Unavailable</Badge></div><p>{unavailable.kind.note}</p></div>}</div>
      </div>
    </section>;
  }
  const term = query.trim().toLocaleLowerCase();
  const sections = SETTINGS.map(s => ({...s, rows: s.rows.filter(r=>paid || !requiresSubscription(r.id)).filter(r => !term || (s.title + ' ' + r.label + ' ' + (r.keywords ?? '')).toLocaleLowerCase().includes(term))}))
    .filter(s => s.rows.length);
  return <section className="settings settings-index" aria-labelledby="settings-title">
    <div className="back-header"><BackButton label="Close settings" onClick={onExit}/><h1 id="settings-title">Settings</h1></div>
    <div className="settings-scroll" tabIndex={0}>
      <div className="settings-header">
        <SearchField label="Search settings" value={query} onChange={setQuery} placeholder="Search settings"/>
      </div>
      {!term && <nav className="settings-jump" aria-label="Jump to category">
        {([['Appearance','Display'], ['Security & Privacy','Privacy'], ['Automation & AI','Rules'], ['Legal','Legal']] as const).filter(([title])=>sections.some(section=>section.title===title)).map(([title,label]) =>
          <button type="button" key={title} onClick={() => {
            const target = document.getElementById(groupId(title));
            target?.focus({preventScroll:true});
            target?.scrollIntoView({block:'start'});
          }}>{label}</button>)}
      </nav>}
      {sections.length === 0 && <p className="muted-note" role="status">No settings match “{query}”.</p>}
      <div className="settings-columns">
        {sections.map(s => <section key={s.title} className="settings-group" aria-labelledby={groupId(s.title)}>
          <h2 tabIndex={-1} id={groupId(s.title)}>{s.title}</h2>
          <ul className="card grouped">{s.rows.map(row => <SettingItem key={row.id} row={row} onOpen={onOpen}/>)}</ul>
        </section>)}
      </div>
    </div>
  </section>;
}

function BackButton({label, onClick}: {label: string; onClick: () => void}) {
  return <button type="button" className="icon-button settings-back" aria-label={label} onClick={onClick}><Icon as={ChevronLeft} size={23}/></button>;
}

function SettingItem({row, onOpen}: {row: SettingRow; onOpen: (route: Route) => void}) {
  const [prefs, setPref] = usePreferences();
  const kind = row.kind;
  const note = kind.type === 'locked' || kind.type === 'soon' ? kind.note : kind.type === 'toggle' ? kind.description : undefined;
  const content = <><span className="grouped-icon"><Icon as={row.icon} size={19}/></span>
    <span className="grouped-label">{row.label}{note && <small aria-hidden="true">{note}</small>}</span></>;
  if (kind.type === 'toggle') {
    return <li className="grouped-row">{content}<Toggle label={row.label} {...(kind.description ? {description: kind.description} : {})}
      checked={prefs[kind.pref]} onChange={v => setPref(kind.pref, v)}/></li>;
  }
  if (kind.type === 'locked') {
    return <li className="grouped-row">{content}
      <Toggle label={row.label} description={kind.note} checked={false} disabled onChange={() => undefined}/></li>;
  }
  const go = () => row.id === 'automation' ? onOpen({view:'automation'}) : kind.type === 'link' ? onOpen({view: kind.to})
    : onOpen({view: 'settings', section: kind.type === 'panel' ? kind.panel : row.id});
  return <li className="grouped-row-wrap"><button type="button" className={'grouped-row' + (row.danger ? ' danger' : '')} onClick={go}>{content}</button></li>;
}

function Panel({allowHelp, setAllowHelp, id, user, demoActive, draftOwner, recurringSourceId, onOpen, onSignIn}: HelpPreferences & {
  id: PanelId; user: User | null; demoActive: boolean; draftOwner: string; onOpen: (route: Route) => void; onSignIn: () => void;
  recurringSourceId?: string | undefined;
}) {
  const [prefs, setPref] = usePreferences();
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  switch (id) {
    case 'theme': return <><Choice<Theme> label="Theme" value={prefs.theme} onChange={v => setPref('theme', v)} options={[{value: 'system', label: 'System'}, {value: 'light', label: 'Light'}, {value: 'dark', label: 'Dark'}]}
      note="System follows your device setting."/><WeatherSetting/></>;
    case 'text': return <><Choice<TextSize> label="Text size" value={prefs.textSize} onChange={v => setPref('textSize', v)} options={[{value: 'default', label: 'Default'}, {value: 'large', label: 'Large'}, {value: 'larger', label: 'Larger'}]}
      note="Scales the app text. Browser zoom also works."/>
      <Choice<DisplayFont> label="Typeface" value={prefs.font} onChange={v => setPref('font', v)} options={[{value: 'nunito', label: 'Nunito'}, {value: 'system', label: 'System'}]}
        note="Changes the app typeface on this browser."/></>;
    case 'corners': return <Choice<Corners> label="Corner style" value={prefs.corners} onChange={v => setPref('corners', v)} options={[{value: 'default', label: 'Default'}, {value: 'squircle', label: 'Squircle'}]}
      note={typeof CSS !== 'undefined' && CSS.supports('corner-shape', 'squircle') ? 'Squircle uses smooth, continuous corners like iOS app icons.' : 'Squircle isn\'t supported by this browser yet, so default corners are shown.'}/>;
    case 'glass': return <div className="card panel-card"><ul className="toggle-list"><li><span>Translucent dock and composer</span><Toggle label="Liquid Glass" checked={prefs.glass} onChange={v => setPref('glass', v)}/></li></ul>
      <div className="range-field">
        <span className="range-head"><label htmlFor="glass-refraction">Refraction</label><output htmlFor="glass-refraction" aria-hidden="true">{prefs.refraction}%</output></span>
        <input id="glass-refraction" type="range" min={0} max={100} step={5} value={prefs.refraction} disabled={!prefs.glass}
          aria-valuetext={`${prefs.refraction}%`} aria-describedby="glass-refraction-hint"
          onChange={e => setPref('refraction', Number(e.target.value))}/>
        <span className="field-hint" id="glass-refraction-hint">How strongly the glass bends what passes beneath its edges. 100% is the full lens.</span>
      </div>
      <p className="fine-print">Automatically turned off when your device asks to reduce transparency. Refraction needs a Chromium-based browser; others show a soft frost.</p></div>;
    case 'motion': return <div className="card panel-card"><ul className="toggle-list">
      <li><span>Reduce motion</span><Toggle label="Reduce motion" checked={prefs.reduceMotion} onChange={v=>setPref('reduceMotion',v)}/></li>
      <li><span>Startup animation</span><Toggle label="Startup animation" disabled={prefs.reduceMotion} checked={prefs.intro && !prefs.reduceMotion} onChange={v => setPref('intro', v)}/></li>
      <li><span>Sound effects</span><Toggle label="Sound effects" checked={prefs.sounds} onChange={v => setPref('sounds', v)}/></li></ul>
      <p className="fine-print">Reduce motion skips the opening animation and transitions. Vayad also respects your device settings. Sounds play only after you interact.</p></div>;
    case 'currency': return <MarketPreferences field="homeCurrency"/>;
    case 'terms': return <Choice<string> label="Default payment terms" value={String(prefs.paymentTermsDays)} onChange={v => setPref('paymentTermsDays', parseTerms(v))}
      options={[{value: '7', label: '7 days'}, {value: '14', label: '14 days'}, {value: '30', label: '30 days'}, {value: '60', label: '60 days'}]} note="Applied to new drafts."/>;
    case 'automation': return <><button type="button" className="button secondary" onClick={() => onOpen({view:'automation'})}>Open Automation</button><AutomationStudio/></>;
    case 'automation-history': return demoActive ? <DemoAutomationHistory/> : <RecurringDraftHistory key={user?.id} user={user} onSignIn={onSignIn}/>;
    case 'connected': return <Connected user={demoActive ? null : user} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'email-gmail': case 'email-outlook': return <EmailProvider provider={id === 'email-gmail' ? 'gmail' : 'outlook'}
      user={demoActive ? null : user} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'methods': return <Connected paymentsOnly user={null} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'status': return <ServiceStatus/>;
    case 'report': return <Report/>;
    case 'clear': return <ClearData onClear={()=>setAllowHelp(false)}/>;
    case 'storage': return <Storage owner={draftOwner}/>;
    case 'licenses': return <Licenses/>;
    case 'profile': return <Profile user={user} onSignIn={onSignIn}/>;
    case 'business': return <BusinessProfiles userId={user?.id ?? null} onSignIn={onSignIn}/>;
    case 'plan': return <><Info rows={fixtureWorkspace ? [['Workspace mode', 'Draft workspace'], ['Saved drafts', user ? 'Available in Invoices' : 'Sign-in required'], ['Billing', 'No paid plan is offered in this build']] :
      [['Current plan',paid?'Premium':'Free'],['Accounts on this device',paid?'Up to 3':'1'],['Invoices',paid?'Download and share':'Download only'],['Storage',paid?'Device and cloud':'Device only']]}/>
      <div className="card panel-card"><h2>Vayad Premium</h2><p>Preview invoice designs and explore the planned features. No purchase is available.</p>
        <div className="button-row"><button type="button" className="button primary" onClick={() => onOpen({view: 'premium'})}>See Vayad Premium</button></div></div></>;
    case 'numbering': return <Info rows={[['Format', 'INV-0001, assigned in order'], ['When', 'At issuance, atomically on the server'], ['Status', 'Issuance is not enabled yet']]} note="Numbers are never reused or edited after issuance; corrections use credit notes."/>;
    case 'tax': return <Info rows={[['Discounts', 'Fixed amount or percentage per line'], ['Tax', 'Inclusive or exclusive per line'], ['Rounding', 'Half-up at each line, per currency']]} note="Philippine VAT and BIR requirements need qualified review before issuing real invoices."/>;
    case 'sync': return <Info rows={[
      ['Clients', user ? 'Saved to your private workspace' : 'Sign in to sync client records'],
      ['Drafts', !user ? 'Sign in to save private drafts' : capabilities?.complete_drafts_configured === true
        ? 'Use Save private draft to make a complete revision available from other devices'
        : 'Cloud copies currently keep currency, quantities and prices'],
      ['On this device', 'Your open draft, including unsaved edits'],
    ]}/>;
    case 'export': return <>{paid && <DraftBackup onOpen={onOpen}/>}<DeviceExport owner={draftOwner}/>
      {paid && <PersonalExport key={user?.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}</>;
    case 'backup': return <DraftBackup onOpen={onOpen}/>;
    case 'range': return <Choice<InvoiceRange> label="Invoice date range" value={prefs.invoiceRange} onChange={v => setPref('invoiceRange', v)}
      options={[{value: 'all', label: 'All time'}, {value: '30', label: 'Last 30 days'}, {value: '90', label: 'Last 90 days'}]} note="Applied when you open Invoices."/>;
    case 'offline': return !paid ? <Info rows={[["On this device","Open draft and contacts"],["Needs a connection","Sign-in, totals and PDF preparation"]]}/> : <Info rows={[["On this device", "Your open draft and preferences"], ["Needs a connection", "Totals, saved drafts, clients and templates"]]}/>;
    case 'privacy': return !paid ? <><Info rows={[['Storage','Drafts and contacts are cleared when you log out.'],['Local weather','Optional until reload or logout.']]} />
      <PrivacyRequests user={user} onSignIn={onSignIn}/>
      {capabilities?.draft_privacy_configured && <PersonalExport key={user?.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}</> : <><Info rows={[["Cloud records", "Restricted to your authorized workspace"], ["Drafts on this device", "Stored in this browser for your current account"], ["AI data sharing", allowHelp?"Preset help questions only":"Off"]]}/>
      <PrivacyRequests user={user} onSignIn={onSignIn}/></>;
    case 'ai': return <section className="card panel-card">
      <h2>Aries help</h2>
      <p>Draft requests stay out of the AI model. Vayad calculates totals on the server.</p>
      <ul className="toggle-list"><li><span>Allow generic AI help</span><Toggle label="Allow generic AI help" checked={allowHelp}
        disabled={!user || demoActive || capabilities?.ai_assistant !== true} onChange={setAllowHelp}/></li></ul>
      <p>With permission, Aries can send three preset questions about drafts, template previews and printing to OpenRouter through its configured zero-retention route. Free-form text, client details and invoice amounts are excluded.</p>
      <p className="fine-print">{!user || demoActive ? 'Sign in to a personal workspace to check availability.' :
        capabilities?.ai_assistant !== true ? 'AI help is unavailable. Built-in help still works.' : 'This choice resets when you reload or switch accounts.'}</p>
    </section>;
    case 'region': return <><MarketPreferences field="country"/><Markets/></>;
    case 'language': return <MarketPreferences field="language"/>;
    case 'layout': return <div className="card panel-card"><p>Your five tabs stay within reach as the layout adapts to your screen.</p>
      <div className="button-row"><button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'text'})}>Text size & font</button>
        <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'corners'})}>Corner style</button></div></div>;
    case 'branding': return <DraftBranding/>;
    case 'sessions': return <AccountSessions user={user} onSignIn={onSignIn}/>;
    case 'mfa': return <AccountMfa user={user} onSignIn={onSignIn}/>;
    case 'delete': return <PrivacyRequests user={user} onSignIn={onSignIn} deletionOnly/>;
    case 'terms-of-service': case 'privacy-policy': case 'retention': return <Policy id={id}/>;
    case 'contact': return <ContactSupport onOpen={onOpen}/>;
    case 'template': return <div className="card panel-card"><p>Choose a layout and preview email timing.</p>
      <div><button type="button" className="button secondary" onClick={() => onOpen({view: 'templates'})}>Browse templates</button></div></div>;
    case 'recurring':
      if (user && (demoActive || draftOwner !== user.id)) {
        return <p className="card panel-card">Switch to your personal workspace to manage recurring drafts.</p>;
      }
      return <RecurringDrafts key={`${user?.id}:${recurringSourceId ?? ''}`} user={user} recurringSourceId={recurringSourceId} onSignIn={onSignIn}/>;
  }
}

function parseTerms(value: string): Preferences['paymentTermsDays'] {
  return value === '7' ? 7 : value === '14' ? 14 : value === '60' ? 60 : 30;
}

/** A labelled single choice: visible title, the options, then what the choice affects. */
function Choice<T extends string>({label, value, onChange, options, note}: {label: string; value: T; onChange: (v: T) => void; options: ReadonlyArray<{value: T; label: string}>; note: string}) {
  const id = 'choice-' + label.toLowerCase().replace(/[^a-z]+/g, '-');
  return <section className="card panel-card choice-card" aria-labelledby={id}><h2 className="choice-title" id={id}>{label}</h2>
    <Segmented label={label} value={value} onChange={onChange} options={options}/><p className="fine-print">{note}</p></section>;
}

function Info({rows, note}: {rows: ReadonlyArray<readonly [string, string]>; note?: string}) {
  return <div className="card panel-card"><dl className="facts">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>{note && <p className="fine-print">{note}</p>}</div>;
}

type SettingsStatus = components['schemas']['SettingsStatus'];
type Provider = SettingsStatus['providers'][number];
const PROVIDERS: Record<Provider['id'], string> = {
  gmail: 'Gmail', outlook: 'Microsoft Outlook', paymongo: 'PayMongo', maya: 'Maya Checkout',
};

function isProvider(value: unknown): value is Provider {
  return isObject(value) && typeof value.id === 'string' && Object.hasOwn(PROVIDERS, value.id) &&
    (value.kind === 'email' || value.kind === 'payment') && typeof value.connection_available === 'boolean' &&
    (value.kind === 'email' || value.connection_available === false);
}

function isSettingsStatus(value: unknown): value is SettingsStatus {
  return isObject(value) && isCapabilities(value.capabilities) && value.automation_mode === 'preview-only' &&
    isArrayOf(value.providers, isProvider);
}

function useSettingsStatus() {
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

function Connected({paymentsOnly = false, user, onSignIn, onOpen}: {paymentsOnly?: boolean; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  if (!state.data) return <PanelSkeleton label="Checking provider availability"/>;
  const providers = state.data.providers;
  const available = {gmail: false, outlook: false};
  for (const p of providers) if (p.id === 'gmail' || p.id === 'outlook') available[p.id] = p.connection_available;
  return <div className="panel-stack">
    {!paymentsOnly && <section className="settings-group" aria-labelledby="connected-email">
      <h2 id="connected-email">Email</h2>
      <Suspense fallback={<PanelSkeleton label="Loading email accounts" rows={2}/>}>
        <MailProviderList owner={user?.id ?? null} available={available} onOpen={onOpen}/></Suspense>
    </section>}
    <section className="settings-group" aria-labelledby="connected-payments">
      <h2 id="connected-payments">Payments</h2>
      <ul className="card grouped">{providers.filter(provider => provider.kind === 'payment').map(provider => <li key={provider.id} className="grouped-row">
        <span className="grouped-label"><strong>{PROVIDERS[provider.id]}</strong><small>Payments</small></span>
        <Badge>Pending</Badge>
      </li>)}</ul>
      <p className="fine-print">Payment connections require provider setup and approval.</p>
    </section>
  </div>;
}

function EmailProvider({provider, user, onSignIn, onOpen}: {provider: 'gmail' | 'outlook'; user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  if (!state.data) return <PanelSkeleton label={'Loading ' + (provider === 'gmail' ? 'Gmail' : 'Outlook')}/>;
  const available = state.data.providers.some(p => p.id === provider && p.connection_available);
  return <Suspense fallback={<PanelSkeleton label="Loading email accounts"/>}>
    <MailProviderPage provider={provider} owner={user?.id ?? null} available={available} onSignIn={onSignIn} onOpen={onOpen}/></Suspense>;
}

function DemoAutomationHistory() {
  const {state} = useWorkspaceData();
  if (state.status !== 'ready') return <p className="muted-note">No automation activity in this workspace.</p>;
  const items = state.data.clients.flatMap(c => c.activity.filter(a => a.kind.startsWith('automation') || a.kind.startsWith('email')).map(a => ({...a, client: c.name})))
    .sort((a, b) => b.at.localeCompare(a.at)).slice(0, 30);
  return <div className="card panel-card"><p className="fine-print">Fictional sample data from the demo engine.</p>
    <ol className="timeline">{items.map((a, i) => <li key={i}><span className="timeline-dot" aria-hidden="true"/><span className="timeline-body"><strong>{activityText(a.summary)}</strong>
      <small>{a.client}{a.invoice_number ? ' · ' + a.invoice_number : ''} · {formatInstant(a.at, state.data.timezone)}</small></span></li>)}</ol></div>;
}

function ServiceStatus() {
  const {state, retry} = useSettingsStatus();
  if (state.failed) return <StatusUnavailable retry={retry}/>;
  if (!state.data) return <PanelSkeleton label="Checking service status" rows={3}/>;
  const {capabilities, automation_mode: automation} = state.data;
  return <div className="panel-stack"><Info rows={[
    ['Vayad service', capabilities.mode === 'draft-only' ? 'Operational · draft-only' : 'Operational'],
    ['Invoice issuance', capabilities.issuance ? 'Enabled' : 'Off'],
    ['Email sending', capabilities.email_live ? 'Enabled' : 'Off'],
    ['Payments', capabilities.payments_live ? 'Enabled' : 'Off'],
    ['Automation', automation === 'preview-only' ? 'Preview and dry run' : automation],
  ]}/><button type="button" className="button secondary" onClick={retry}>Check again</button></div>;
}

function StatusUnavailable({retry}: {retry: () => void}) {
  return <div className="card panel-card"><p role="alert">Vayad could not verify service availability.</p>
    <div><button type="button" className="button secondary" onClick={retry}>Try again</button></div></div>;
}

function ContactSupport({onOpen}: {onOpen: (route: Route) => void}) {
  const address: unknown = import.meta.env.VITE_VAYAD_SUPPORT_EMAIL;
  const configured = typeof address === 'string' && /^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,63}$/.test(address);
  return <div className="card panel-card"><p>{configured ? 'Open your email app to contact support.' : 'A direct support address is unavailable in this build.'}</p>
    <div className="button-row">{configured && <a className="button secondary" href={'mailto:' + address}>Email support</a>}
      <button type="button" className="button secondary" onClick={() => onOpen({view: 'help'})}>Open Help Center</button>
      <button type="button" className="button secondary" onClick={() => onOpen({view: 'settings', section: 'report'})}>Copy diagnostics</button></div></div>;
}

function DraftBranding() {
  const {draftSender, saveDraftSender, draftLogo, saveDraftLogo} = useDraft();
  const [value, setValue] = useState(draftSender);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [logoMessage, setLogoMessage] = useState('');
  const logo = useDraftLogoUrl(draftLogo);
  const upload = useRef<AbortController | null>(null);
  useEffect(() => () => upload.current?.abort(), []);

  async function replaceLogo(file: File): Promise<boolean> {
    upload.current?.abort();
    const controller = new AbortController();
    upload.current = controller;
    setBusy(true);
    setLogoMessage('');
    try {
      const image = await prepareDraftLogo(file);
      if (controller.signal.aborted) return false;
      const saved = saveDraftLogo(image);
      setLogoMessage(saved ? 'Draft logo saved.' : 'This browser could not save the logo.');
      return saved;
    } catch {
      if (!controller.signal.aborted) setLogoMessage('Choose a valid PNG up to 2 MB and 2048 × 2048 pixels.');
      return false;
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <>
    <form className="card panel-card" onSubmit={event => {
      event.preventDefault();
      setMessage(saveDraftSender(value) ? 'Draft sender name saved.' : 'This browser could not save the sender name.');
    }}>
      <label className="field"><span className="field-label">Draft sender name</span>
        <input value={value} maxLength={80} onChange={event => setValue(event.target.value)} placeholder="Your business"/></label>
      <p className="fine-print">Leave the name blank to use “Your business”.</p>
      <div><button type="submit" className="button primary">Save sender name</button></div>
      <p className="field-hint" role="status">{message}</p>
    </form>
    <section className="card panel-card" aria-labelledby="draft-logo-title">
      <h2 id="draft-logo-title">Draft logo</h2>
      <p>Show a logo on personal draft estimates. It stays in this browser for your current account.</p>
      {logo && <img className="draft-brand-logo" src={logo} alt="Draft logo preview"/>}
      <FilePicker label="Choose a PNG logo" accept="image/png" disabled={busy} hint="PNG up to 2 MB and 2048 × 2048 px" onFile={replaceLogo}/>
      {draftLogo && <div><button type="button" className="button secondary" disabled={busy} onClick={() => {
        setLogoMessage(saveDraftLogo('') ? 'Draft logo removed.' : 'This browser could not remove the logo.');
      }}>Remove logo</button></div>}
      <p className="field-hint" role="status">{logoMessage}</p>
    </section>
  </>;
}

function Profile({user, onSignIn}: {user: User | null; onSignIn: () => void}) {
  const [removing,setRemoving] = useState(false);
  const initialName = typeof user?.user_metadata.display_name === 'string' ? user.user_metadata.display_name : '';
  const [name, setName] = useState(initialName);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  if (!user) return <SignInPrompt title="Sign in to edit your profile" onSignIn={onSignIn} available={workspace !== null}>
    Your name appears on your workspace and syncs across your devices.</SignInPrompt>;
  async function save() {
    if (!workspace || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const {error} = await workspace.auth.updateUser({data: {display_name: name.trim()}});
      setMessage(error ? 'Could not save your profile.' : 'Profile saved.');
    } catch {
      setMessage('Could not save your profile. Check your connection.');
    } finally {
      setBusy(false);
    }
  }
  return <form className="card panel-card" onSubmit={event => { event.preventDefault(); void save(); }}>
    <label className="field"><span className="field-label">Display name</span><input value={name} maxLength={80} onChange={event => setName(event.target.value)}/></label>
    <dl className="facts"><div><dt>Email</dt><dd>{user.email ?? 'Unavailable'}</dd></div></dl>
    <div><button type="submit" className="button primary" disabled={busy || name.trim() === initialName}>{busy ? 'Saving…' : 'Save profile'}</button></div>
    <p className="field-hint" role="status">{message}</p>
    {!fixtureWorkspace && <button type="button" className="button danger" onClick={()=>setRemoving(true)}>Remove from this device</button>}
    {removing && <Dialog open title="Remove this account from the device?" busy={busy} onClose={()=>setRemoving(false)} size="sm">
      <p>This signs you out and frees one account slot. Local drafts and contacts will be removed. Your account still exists.</p>
      <button type="button" className="button danger" disabled={busy} onClick={async ()=>{
        setBusy(true);
        try { await deviceSlot(user.id,false,true); await signOut(); }
        catch {setMessage('Could not remove this account. Try again.');}
        finally {setBusy(false); setRemoving(false);}
      }}>Remove and log out</button>
    </Dialog>}
  </form>;
}

function Report() {
  const [message, setMessage] = useState('');
  const diagnostics = ['Vayad web · draft-only', 'Viewport: ' + window.innerWidth + '×' + window.innerHeight, 'Theme: ' + (document.documentElement.dataset.theme ?? 'system'),
    'Reduced motion: ' + matchMedia('(prefers-reduced-motion: reduce)').matches, 'Online: ' + navigator.onLine, 'Route: ' + window.location.hash.replace(/\/[A-Za-z0-9_-]+$/, '/…')].join('\n');
  return <div className="card panel-card">
    <p>Copy these anonymous diagnostics into your report. They contain no names, emails or amounts.</p>
    <label className="field"><span className="field-label">Diagnostics</span><textarea readOnly rows={6} value={diagnostics}/></label>
    <button type="button" className="button secondary" onClick={() => void navigator.clipboard.writeText(diagnostics).then(() => setMessage('Copied.'), () => setMessage('Select the text and copy it.'))}>Copy diagnostics</button>
    <p role="status" className="field-hint">{message}</p>
  </div>;
}

function Storage({owner}: {owner: string}) {
  const keys = deviceKeysFor(owner);
  const bytes = keys.reduce((n, k) => n + (localStorage.getItem(k)?.length ?? 0) * 2, 0);
  return <Info rows={[['Items stored', String(keys.length)], ['Approximate size', bytes < 1024 ? 'Less than 1 KB' : Math.round(bytes / 1024).toLocaleString() + ' KB'], ['Contents', 'Preferences, your unsaved invoice draft and your business details']]} note="The draft can include a client name, notes and line items; business details can include contact and payment details. Both are kept for your account only and removed when you sign out."/>;
}

function ClearData({onClear}:{onClear:()=>void}) {
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState('');
  const {clearDeviceDraft} = useDraft();
  const {forgetOnDevice} = useProfile();
  return <div className="card panel-card">
    <p>Erases the draft and business details stored for your current account and resets this browser’s preferences. Saved workspace records are kept.</p>
    <button type="button" className="button danger" onClick={() => setConfirm(true)}>Clear data on this device</button>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={confirm} onClose={() => setConfirm(false)} title="Clear local data?" size="sm" description="This can't be undone.">
      <div className="button-row stretch">
        <button type="button" className="button secondary" onClick={() => setConfirm(false)}>Cancel</button>
        <button type="button" className="button danger" onClick={() => {
          onClear();
          const cleared = clearDeviceDraft(resetPreferences());
          forgetOnDevice();
          setMessage(cleared ? 'Device draft cleared and preferences reset.' : 'This browser did not allow Vayad to clear the saved draft.');
          setConfirm(false);
        }}>Clear</button>
      </div>
    </Dialog>
  </div>;
}

function DraftBackup({onOpen}: {onOpen: (route: Route) => void}) {
  const {draft, replace} = useDraft();
  const [pending, setPending] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  function download() {
    const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = draft;
    downloadJson('vayad-draft-backup.json', {format: 'vayad-draft', version: 1, draft: portable});
  }
  async function load(file: File): Promise<boolean> {
    try {
      if (file.size > 512 * 1024) throw new Error();
      const backup: unknown = JSON.parse(await file.text());
      const restored = isObject(backup) && backup.format === 'vayad-draft' && backup.version === 1 ? parseDraft(backup.draft) : null;
      if (!restored) throw new Error();
      setMessage('');
      const {cloud: _cloud, draftOrigin: _draftOrigin, pendingSave: _pendingSave, ...portable} = restored;
      setPending(portable);
      return true;
    } catch {
      setMessage('Choose a valid Vayad draft backup under 512 KB.');
      return false;
    }
  }
  return <section className="card panel-card" aria-labelledby="draft-backup-title">
    <h2 id="draft-backup-title">Draft backup</h2>
    <p>Download the draft you’re editing as a file, or restore one from a Vayad backup. Backups can contain client details and amounts.</p>
    <div className="button-row"><button type="button" className="button secondary" onClick={download}>Download draft backup</button></div>
    <FilePicker label="Choose a backup to restore" accept="application/json,.json" hint="A Vayad .json backup under 512 KB" onFile={load}/>
    <p role="status" className="field-hint">{message}</p>
    <Dialog open={pending !== null} onClose={() => setPending(null)} title="Restore this draft?" size="sm" description="Restoring will replace the draft currently open on this device.">
      <div className="button-row stretch"><button type="button" className="button secondary" onClick={() => setPending(null)}>Cancel</button>
        <button type="button" className="button primary" onClick={() => {
          if (!pending) return;
          replace(pending);
          setPending(null);
          onOpen({view: 'invoice-editor'});
        }}>Restore draft</button></div>
    </Dialog>
  </section>;
}

function downloadJson(filename: string, value: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value, null, 2)], {type: 'application/json'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DeviceExport({owner}: {owner: string}) {
  const [error, setError] = useState(false);
  return <section className="card panel-card" aria-labelledby="device-export-title"><h2 id="device-export-title">This device</h2>
    <p>Export this browser’s stored preferences and your current account’s saved device draft.</p>
    <div><button type="button" className="button secondary" onClick={() => {
      try {
        const data = Object.fromEntries(deviceKeysFor(owner).map(key => [key, localStorage.getItem(key)]));
        downloadJson('vayad-device-export.json', {exported_at: new Date().toISOString(), data});
        setError(false);
      } catch {
        setError(true);
      }
    }}>Export device data</button></div>
    {error && <p role="alert">Device data could not be read.</p>}</section>;
}

function PersonalExport({user, onSignIn, onOpen}: {user: User | null; onSignIn: () => void; onOpen: (route: Route) => void}) {
  const {capabilities} = useWorkspaceData();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  async function download() {
    if (!workspace || !user || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setMessage('');
    try {
      await assertPersonalSession(user.id, controller.signal);
      const {data, error} = await workspace.rpc('export_personal_records').abortSignal(controller.signal);
      await assertPersonalSession(user.id, controller.signal);
      if (error?.code === '54000') {
        if (capabilities?.draft_privacy_configured === true) {
          const records = await collectPersonalRecords(user.id, controller.signal);
          controller.signal.throwIfAborted();
          downloadJson('vayad-personal-records.json', records);
          setMessage('Download started.');
        } else {
          setMessage('Your records exceed the direct download limit. Use the privacy request form to ask for an export.');
        }
      } else if (error || !isObject(data) || data.version !== 1 || typeof data.exported_at !== 'string' ||
          !Array.isArray(data.drafts) || !Array.isArray(data.clients) || !Array.isArray(data.recurring_drafts) ||
          !Array.isArray(data.recurring_runs) || !Array.isArray(data.privacy_requests) ||
          (data.business_profile != null && !isObject(data.business_profile))) {
        setMessage('Could not download your personal records. Try again.');
      } else {
        downloadJson('vayad-personal-records.json', {
          version: data.version, exported_at: data.exported_at, drafts: data.drafts, clients: data.clients,
          recurring_drafts: data.recurring_drafts, recurring_runs: data.recurring_runs, privacy_requests: data.privacy_requests,
          ...(Object.hasOwn(data, 'business_profile') ? {business_profile: data.business_profile} : {}),
        });
        setMessage('Download started.');
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage(error instanceof ApiError && (error.status === 401 || error.status === 403)
        ? 'Your session changed. Sign in again to download your records.'
        : 'Download incomplete. No partial file was saved. Try again or request a copy using the privacy form.');
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <section className="card panel-card" aria-labelledby="personal-export-title">
    <h2 id="personal-export-title">Personal records</h2>
    <p>Download your saved personal drafts, client contacts, business profile, draft schedules and history, and privacy requests. Your file may contain private client information.</p>
    <div className="button-row">{user ? <button type="button" className="button secondary" disabled={!workspace || busy} onClick={() => void download()}>
      {busy ? 'Preparing download…' : 'Download personal records'}</button> : workspace &&
      <button type="button" className="button secondary" onClick={onSignIn}>Sign in to download</button>}
      {busy && <button type="button" className="button secondary" onClick={() => {
        pending.current?.abort(); setBusy(false); setMessage('Download cancelled.');
      }}>Cancel download</button>}
      <button type="button" className="button secondary" disabled={busy} onClick={() => onOpen({view: 'settings', section: 'privacy'})}>Request additional data</button></div>
    <p role="status" className="field-hint">{message}</p>
  </section>;
}

function Licenses() {
  const items: ReadonlyArray<[string, string]> = [['React', 'MIT'], ['Supabase JS', 'MIT'], ['Lucide icons', 'ISC'], ['Nunito & Geist Mono', 'SIL Open Font License 1.1'], ['Cinzel & Playfair Display', 'SIL Open Font License 1.1'],
    ['Channel logos (simple-icons, gilbarbara/logos)', 'CC0 1.0; trademarks of their owners'], ['Microsoft Outlook icon', 'Trademark of Microsoft'],
    ['FastAPI', 'MIT'], ['Pydantic', 'MIT'], ['ReportLab', 'BSD'], ['Segno', 'BSD'], ['PyJWT', 'MIT'], ['Vite', 'MIT']];
  return <ul className="card grouped">{items.map(([name, license]) => <li key={name} className="grouped-row"><span className="grouped-label">{name}</span><span className="grouped-note">{license}</span></li>)}</ul>;
}
