import {requiresSubscription,useSubscription} from '../../lib/entitlement';
import {PlanRequired} from '../device/DeviceWorkspace';
import {deviceSlot} from '../account/deviceAccounts';
import {signOut} from '../account/privateWorkspace';
import {goBack, previousView} from '../../lib/router';
import {Dialog} from '../../components/ui/Dialog';
import {lazy, Suspense, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft, Lock, ScanFace, Smartphone, KeyRound, UserX, Sparkles} from 'lucide-react';
import {Badge, Icon, SearchField, Toggle} from '../../components/ui/primitives';
import {usePreferences} from '../../lib/preferences';
import type {Route} from '../../lib/router';
import {formatInstant, activityText} from '../../lib/format';
import {useWorkspaceData} from '../../lib/workspace';
import {fixtureWorkspace, workspace} from '../../utils/supabase/client';
import './settings.css';
import {BusinessProfiles} from './BusinessProfiles';
import {AccountSessions} from './AccountSessions';
import {AccountMfa} from './AccountMfa';
import {PrivacyRequests} from './PrivacyRequests';
import {Policy} from './Policies';
import {RecurringDraftHistory, RecurringDrafts} from './RecurringDrafts';
import {PANEL_ALIAS, PANEL_PARENT, PANEL_TITLE, SETTINGS, isPanel, type PanelId, type SettingRow} from './settingsCatalog';
import {SignInPrompt} from '../../components/ui/SignInPrompt';
import {AppearancePanel} from './AppearancePanel';
import {RegionPanel} from './RegionPanel';
import {NotificationsPanel} from './NotificationsPanel';
import {InvoiceDefaults} from './InvoiceDefaults';
import {Connected, EmailProvider} from './ProviderPanels';
import {DataStorage, PersonalExport} from './DataPanels';
import {HelpAbout} from './SupportPanels';
import {Info, LinkRow} from './SettingsParts';

const AutomationStudio = lazy(() => import('../automation/AutomationStudio').then(m => ({default:m.AutomationStudio})));

const SETTING_ROWS = SETTINGS.flatMap(group => group.rows);
const groupId = (title: string) => 'settings-' + title.toLowerCase().replace(/[^a-z]+/g, '-');

type HelpPreferences = {allowHelp:boolean;setAllowHelp:(state:boolean)=>void};

const localPanels=new Set(['appearance','language-region','invoice-defaults','privacy','data','help-about',
  'terms-of-service','privacy-policy','retention']);

export function Settings({allowHelp, setAllowHelp, section, user, demoActive, draftOwner, recurringSourceId, onOpen, onExit, onSignIn}: HelpPreferences & {
  section: string | null; user: User | null; demoActive: boolean; draftOwner: string;
  recurringSourceId?: string | undefined;
  onOpen: (route: Route) => void; onExit: () => void; onSignIn: () => void;
}) {
  const [query, setQuery] = useState('');
  const paid = useSubscription();
  const {local}=useWorkspaceData();
  const requested = section === 'lock' || section === 'biometric' ? 'privacy' : isPanel(section) ? section : null;
  // Merged pages keep working: the old id opens its parent and scrolls to the matching block.
  const alias = requested ? PANEL_ALIAS[requested] : undefined;
  const target=alias?.panel ?? requested;
  const panel=local && target && !localPanels.has(target) ? null : target;
  const anchor = alias?.anchor;
  useEffect(() => {
    if (!anchor) return;
    const heading = document.getElementById('sec-title-' + anchor);
    heading?.scrollIntoView({block: 'start'});
    heading?.focus({preventScroll: true});
  }, [anchor, panel]);
  const unavailable = local ? undefined : SETTING_ROWS.find(row => row.id === section && row.kind.type === 'soon');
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
        <div className="panel-body">{!paid && (requiresSubscription(requested) || requiresSubscription(panel))
          ? <PlanRequired title={requested ? PANEL_TITLE[requested] : 'Premium'} onCompare={()=>onOpen({view:'premium'})}/>
          : panel ? <Panel allowHelp={allowHelp} setAllowHelp={setAllowHelp} id={panel} user={user} demoActive={demoActive} draftOwner={draftOwner} recurringSourceId={recurringSourceId} onOpen={onOpen} onSignIn={onSignIn}/>
          : unavailable?.kind.type === 'soon' && <div className="card panel-card"><div><Badge>Unavailable</Badge></div><p>{unavailable.kind.note}</p></div>}</div>
      </div>
    </section>;
  }
  const term = query.trim().toLocaleLowerCase();
  const matchingAliases = new Set(Object.entries(PANEL_ALIAS)
    .filter(([key]) => isPanel(key) && (paid || !requiresSubscription(key)) && PANEL_TITLE[key].toLocaleLowerCase().includes(term))
    .map(([, alias]) => alias.panel));
  const sections = SETTINGS.map(group => ({...group, rows: group.rows.filter(row =>
    (!local || localPanels.has(row.id)) && (paid || !requiresSubscription(row.id)) && (!term || (row.kind.type === 'panel' && matchingAliases.has(row.kind.panel))
      || [group.title, row.label, row.keywords].join(' ').toLocaleLowerCase().includes(term)))}))
    .filter(group => group.rows.length);
  return <section className="settings settings-index" aria-labelledby="settings-title">
    <div className="back-header"><BackButton label="Close settings" onClick={onExit}/><h1 id="settings-title">Settings</h1></div>
    <div className="settings-scroll" tabIndex={0}>
      <div className="settings-header">
        <SearchField label="Search settings" value={query} onChange={setQuery} placeholder="Search settings"/>
      </div>
      {!term && <nav className="settings-jump" aria-label="Jump to category">
        {([['Preferences','Display'], ['Automation & AI','Rules'], ['Security & Privacy','Privacy'], ['Help & About','Help']] as const).filter(([title]) => sections.some(section => section.title === title)).map(([title,label]) =>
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
  const {capabilities,local} = useWorkspaceData();
  const paid = useSubscription();
  switch (id) {
    case 'appearance': return <AppearancePanel/>;
    case 'language-region': return <RegionPanel/>;
    case 'notifications': return <NotificationsPanel demoActive={demoActive} onOpenAutomation={() => onOpen({view: 'automation'})}/>;
    case 'invoice-defaults': return <InvoiceDefaults demoActive={demoActive} onOpen={onOpen} onSignIn={onSignIn}/>;
    case 'data': return <DataStorage user={user} owner={draftOwner} onSignIn={onSignIn} onOpen={onOpen} onClear={() => setAllowHelp(false)}/>;
    case 'help-about': return <HelpAbout onOpen={onOpen}/>;
    case 'automation': return <><button type="button" className="button secondary" onClick={() => onOpen({view:'automation'})}>Open Automation</button><AutomationStudio/></>;
    case 'automation-history': return demoActive ? <DemoAutomationHistory/> : <RecurringDraftHistory key={user?.id} user={user} onSignIn={onSignIn}/>;
    case 'connected': return <Connected user={demoActive ? null : user} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'email-gmail': case 'email-outlook': return <EmailProvider provider={id === 'email-gmail' ? 'gmail' : 'outlook'}
      user={demoActive ? null : user} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'profile': return <Profile user={user} onSignIn={onSignIn}/>;
    case 'business': return <BusinessProfiles userId={user?.id ?? null} onSignIn={onSignIn}/>;
    case 'plan': return <><Info rows={fixtureWorkspace ? [['Workspace mode', 'Draft workspace'], ['Saved drafts', user ? 'Available in Invoices' : 'Sign-in required'], ['Billing', 'No paid plan is offered in this build']] :
      [['Current plan',paid?'Premium':'Free'],['Accounts on this device',paid?'Up to 3':'1'],['Invoices',paid?'Download and share':'Download only'],['Storage',paid?'Device and cloud':'Device only']]}/>
      <div className="card panel-card"><h2>Vayad Premium</h2><p>Preview invoice designs and explore the planned features. No purchase is available.</p>
        <div className="button-row"><button type="button" className="button primary" onClick={() => onOpen({view: 'premium'})}>See Vayad Premium</button></div></div></>;
    case 'privacy': return local ? <div className="panel-stack">
      <Info rows={[['Local mode','Drafts and contacts are saved in this browser. Anyone who uses it can view them.'],
        ['Your account','Signing in opens a separate workspace. Local records stay on this device.']]}/>
      <button className="button secondary" onClick={()=>onOpen({view:'settings',section:'data'})}>Manage local data</button>
      <button className="button secondary" onClick={()=>onOpen({view:'settings',section:'privacy-policy'})}>Privacy Policy</button>
    </div> : !paid ? <><Info rows={[['Storage','Drafts and contacts are cleared when you log out.'],['Local weather','Optional until reload or logout.']]} />
      <PrivacyRequests user={user} onSignIn={onSignIn}/>
      {capabilities?.draft_privacy_configured && <PersonalExport key={user?.id} user={user} onSignIn={onSignIn} onOpen={onOpen}/>}</> : <div className="panel-stack">
      <Info rows={[["Cloud records", "Restricted to your authorized workspace"], ["Drafts on this device", "Stored in this browser for your current account"], ["AI data sharing", allowHelp?"Preset help questions only":"Off"]]}/>
      <section className="settings-group" aria-labelledby="security-links"><h2 id="security-links">Account security</h2>
        <ul className="card grouped">
          <LinkRow icon={KeyRound} title="Two-factor authentication" sub="Add a second step when you sign in" onClick={() => onOpen({view: 'settings', section: 'mfa'})}/>
          <LinkRow icon={Smartphone} title="Active sessions" sub="Review and sign out devices" onClick={() => onOpen({view: 'settings', section: 'sessions'})}/>
          <LinkRow icon={Sparkles} title="AI data sharing" sub={allowHelp ? 'Preset help questions only' : 'Off'} onClick={() => onOpen({view: 'settings', section: 'ai'})}/>
          <li className="grouped-row muted"><span className="grouped-icon"><Icon as={Lock} size={19}/></span><span className="grouped-label">App lock<small>Requires the mobile app</small></span><Badge>Unavailable</Badge></li>
          <li className="grouped-row muted"><span className="grouped-icon"><Icon as={ScanFace} size={19}/></span><span className="grouped-label">Face ID / Fingerprint<small>Requires the mobile app</small></span><Badge>Unavailable</Badge></li>
          <LinkRow icon={UserX} title="Delete account" sub="Queue a review. Nothing is deleted automatically." onClick={() => onOpen({view: 'settings', section: 'delete'})}/>
        </ul></section>
      <PrivacyRequests user={user} onSignIn={onSignIn}/></div>;
    case 'ai': return <section className="card panel-card">
      <h2>Aries help</h2>
      <p>Draft requests stay out of the AI model. Vayad calculates totals on the server.</p>
      <ul className="toggle-list"><li><span>Allow generic AI help</span><Toggle label="Allow generic AI help" checked={allowHelp}
        disabled={!user || demoActive || capabilities?.ai_assistant !== true} onChange={setAllowHelp}/></li></ul>
      <p>With permission, Aries can send three preset questions about drafts, template previews and printing to OpenRouter through its configured zero-retention route. Free-form text, client details and invoice amounts are excluded.</p>
      <p className="fine-print">{!user || demoActive ? 'Sign in to a personal workspace to check availability.' :
        capabilities?.ai_assistant !== true ? 'AI help is unavailable. Built-in help still works.' : 'This choice resets when you reload or switch accounts.'}</p>
    </section>;
    case 'sessions': return <AccountSessions user={user} onSignIn={onSignIn}/>;
    case 'mfa': return <AccountMfa user={user} onSignIn={onSignIn}/>;
    case 'delete': return <PrivacyRequests user={user} onSignIn={onSignIn} deletionOnly/>;
    case 'terms-of-service': case 'privacy-policy': case 'retention': return <Policy id={id}/>;
    case 'recurring':
      if (user && (demoActive || draftOwner !== user.id)) {
        return <p className="card panel-card">Switch to your personal workspace to manage recurring drafts.</p>;
      }
      return <RecurringDrafts key={`${user?.id}:${recurringSourceId ?? ''}`} user={user} recurringSourceId={recurringSourceId} onSignIn={onSignIn}/>;
    default: return <p className="card panel-card">This page has moved. Open Settings to find it.</p>;
  }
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
