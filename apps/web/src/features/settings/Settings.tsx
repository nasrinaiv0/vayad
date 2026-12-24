import {BackHeader} from './BackHeader';
import {requiresSubscription,useSubscription} from '../../lib/entitlement';
import {PlanRequired} from '../device/DeviceWorkspace';
import {deviceSlot} from '../account/deviceAccounts';
import {signOut} from '../account/privateWorkspace';
import {goBack, navigate, previousView} from '../../lib/router';
import {Dialog} from '../../components/ui/Dialog';
import {lazy, Suspense, useEffect, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {ChevronLeft, CircleHelp, Smartphone, KeyRound, UserX, Sparkles, Building, Gauge} from 'lucide-react';
import {EmptyState, Icon, SearchField, Toggle} from '../../components/ui/primitives';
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
import {assertPersonalSession} from '../../lib/personalRecords';
import {Block, PolicyLinks, LinkRow} from './SettingsParts';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {consoleEntry} from '../console/consoleData';

const AutomationStudio = lazy(() => import('../automation/AutomationStudio').then(m => ({default:m.AutomationStudio})));
const LeftoverMailboxes = lazy(() => import('../mailboxes/MyMailboxes').then(m => ({default: m.LeftoverMailboxes})));
const OwnerConsole = lazy(() => import('../console/OwnerConsole'));
const CollectionHistory = lazy(() => import('../automation/CollectionHistory'));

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
  const ownsVayad = useOwnsVayad(user?.id);
  const requested = section === 'lock' || section === 'biometric' ? 'privacy' : isPanel(section) ? section : null;
  // Merged pages keep working: the old id opens its parent and scrolls to the matching block.
  const alias = requested ? PANEL_ALIAS[requested] : undefined;
  const panel = alias?.panel ?? requested;
  const anchor = alias?.anchor;
  useEffect(() => {
    if (!anchor) return;
    const heading = document.getElementById('sec-title-' + anchor);
    heading?.scrollIntoView({block: 'start'});
    heading?.focus({preventScroll: true});
  }, [anchor, panel]);
  const parent = panel ? PANEL_PARENT[panel] : undefined;
  const source = previousView();
  const backLabel = source && source !== 'settings' ? 'Back to ' + source.replace('-', ' ')
    : parent ? 'Back to ' + PANEL_TITLE[parent] : 'Back to settings';
  if (panel) {
    return <section className={'settings' + (panel === 'automation' ? ' settings-wide' : '')} aria-labelledby="panel-title">
      <BackHeader>
        <BackButton label={backLabel} onClick={() => goBack({view: 'settings', section: parent ?? null})}/>
        {/* Provider pages carry their name in a hero card, like the app's other detail pages. */}
        <h1 id="panel-title" className={parent ? 'visually-hidden' : undefined}>{PANEL_TITLE[panel]}</h1>
      </BackHeader>
      <div className="settings-scroll" tabIndex={0}>
        <div className="panel-body">{!paid && (requiresSubscription(requested) || requiresSubscription(panel))
          ? <PlanRequired title={requested ? PANEL_TITLE[requested] : 'Premium'} onCompare={()=>onOpen({view:'premium'})}/>
          : <Panel allowHelp={allowHelp} setAllowHelp={setAllowHelp} id={panel} user={user} demoActive={demoActive} draftOwner={draftOwner} recurringSourceId={recurringSourceId} onOpen={onOpen} onSignIn={onSignIn}/>}</div>
      </div>
    </section>;
  }
  const term = query.trim().toLocaleLowerCase();
  const matchingAliases = new Set((term ? Object.entries(PANEL_ALIAS) : [])
    .filter(([key]) => isPanel(key) && (paid || !requiresSubscription(key)) && PANEL_TITLE[key].toLocaleLowerCase().includes(term))
    .map(([, alias]) => alias.panel));
  const sections = SETTINGS.map(group => ({...group, rows: group.rows.filter(row => {
    if (!paid && requiresSubscription(row.id)) return false;
    if (!term) return !row.nested && (row.id !== 'notifications' || demoActive);
    return (row.kind.type === 'panel' && matchingAliases.has(row.kind.panel)) ||
      [group.title, row.label, row.keywords].join(' ').toLocaleLowerCase().includes(term);
  })})).filter(group => group.rows.length);
  const showConsole = ownsVayad && 'owner console accounts access ai requests'.includes(term);
  return <section className="settings settings-index" aria-labelledby="settings-title">
    <BackHeader><BackButton label="Close settings" onClick={onExit}/><h1 id="settings-title">Settings</h1>
      <span className="workspace-mode">{demoActive ? 'Demo' : paid ? 'Premium' : 'Free'}</span>
      <button type="button" className="icon-button" aria-label="Help" onClick={() => {
        setQuery('');
        requestAnimationFrame(() => {
          const target = document.querySelector<HTMLButtonElement>('[data-setting="help-about"]');
          target?.focus({preventScroll:true});
          target?.scrollIntoView({block:'center'});
        });
      }}><Icon as={CircleHelp} size={20}/></button></BackHeader>
    <div className="settings-scroll" tabIndex={0}>
      <div className="settings-header">
        <SearchField label="Search settings" value={query} onChange={setQuery} placeholder="Search settings"/>
      </div>
      {sections.length === 0 && !showConsole && <EmptyState level={2} live title={`No settings match “${query}”`} action={<button type="button" className="button secondary" onClick={() => setQuery('')}>Clear search</button>}>Try a shorter word.</EmptyState>}
      <div className={'settings-columns' + (!paid && !term ? ' personal-settings' : '')}>
        {sections.map(s => <section key={s.title} className="settings-group" aria-labelledby={groupId(s.title)}>
          <h2 tabIndex={-1} id={groupId(s.title)}>{s.title}</h2>
          <ul className="card grouped">{s.rows.map(row => <SettingItem key={row.id} row={row} onOpen={onOpen} summary={!term}/>)}</ul>
        </section>)}
        {showConsole && <section className="settings-group" aria-labelledby="settings-owner">
          <h2 tabIndex={-1} id="settings-owner">Owner</h2>
          <ul className="card grouped"><LinkRow icon={Gauge} title="Owner console" onClick={() => onOpen({view: 'settings', section: 'console'})}/></ul>
        </section>}
      </div>
      {!term && <div className="settings-footer" id="settings-help-about" tabIndex={-1}>
        <PolicyLinks onOpen={onOpen}/>
      </div>}
    </div>
  </section>;
}

/** Only an owner signed in with two-factor sees the entry. The console checks again on every request. */
function useOwnsVayad(userId: string | undefined): boolean {
  const [owner, setOwner] = useState<string | null>(null);
  useEffect(() => {
    if (!userId) return;
    const controller = new AbortController();
    consoleEntry(userId, controller.signal)
      .then(open => { if (!controller.signal.aborted) setOwner(open ? userId : null); })
      .catch(() => { if (!controller.signal.aborted) setOwner(null); });
    return () => controller.abort();
  }, [userId]);
  return userId !== undefined && owner === userId;
}

function BackButton({label, onClick}: {label: string; onClick: () => void}) {
  return <button type="button" className="icon-button settings-back" aria-label={label} onClick={onClick}><Icon as={ChevronLeft} size={23}/></button>;
}

function SettingItem({row, onOpen, summary = false}: {row: SettingRow; onOpen: (route: Route) => void; summary?: boolean}) {
  const [prefs] = usePreferences();
  const kind = row.kind;
  const value = !summary ? null : row.id === 'appearance' ? {system:'System',light:'Light',dark:'Dark'}[prefs.theme]
    : row.id === 'language-region' ? prefs.country + ' · ' + prefs.homeCurrency
    : row.id === 'invoice-defaults' ? prefs.paymentTermsDays + ' days' : null;
  const content = <><span className="grouped-icon"><Icon as={row.icon} size={19}/></span>
    <span className="grouped-label">{row.label}</span>
    {value && <span className="settings-value" aria-hidden="true">{value}</span>}</>;
  const go = () => row.id === 'automation' ? onOpen({view:'automation'}) : kind.type === 'link' ? onOpen({view: kind.to})
    : onOpen({view: 'settings', section: kind.panel});
  return <li className="grouped-row-wrap"><button type="button" data-setting={row.id} className={'grouped-row' + (row.danger ? ' danger' : '')} onClick={go}>{content}</button></li>;
}

function Panel({allowHelp, setAllowHelp, id, user, demoActive, draftOwner, recurringSourceId, onOpen, onSignIn}: HelpPreferences & {
  id: PanelId; user: User | null; demoActive: boolean; draftOwner: string; onOpen: (route: Route) => void; onSignIn: () => void;
  recurringSourceId?: string | undefined;
}) {
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  switch (id) {
    case 'appearance': return <AppearancePanel/>;
    case 'language-region': return <RegionPanel/>;
    case 'notifications': return <NotificationsPanel demoActive={demoActive} onOpenAutomation={() => onOpen({view: 'automation'})}/>;
    case 'invoice-defaults': return <InvoiceDefaults demoActive={demoActive} onOpen={onOpen}/>;
    case 'data': return <DataStorage user={user} owner={draftOwner} onSignIn={onSignIn} onOpen={onOpen} onClear={() => setAllowHelp(false)}/>;
    case 'help-about': return <HelpAbout onOpen={onOpen}/>;
    case 'routines': return <div className="panel-stack">
      <ul className="card grouped">{SETTING_ROWS.filter(row => ['recurring','automation','history','ai'].includes(row.id)).map(row =>
        <SettingItem key={row.id} row={row} onOpen={onOpen}/>)}</ul>
      <p className="fine-print">Preview follow-ups and review scheduled drafts. Vayad won’t send an email from a preview.</p>
    </div>;
    case 'automation': return <><button type="button" className="button secondary" onClick={() => onOpen({view:'automation'})}>Open Automation</button><AutomationStudio/></>;
    case 'automation-history': {
      if(demoActive)return <DemoAutomationHistory/>;
      const drafts=<RecurringDraftHistory key={user?.id} user={user} onSignIn={onSignIn}/>;
      return user && capabilities?.group_collection_sandbox_configured
        ? <Suspense fallback={<p role="status">Opening history…</p>}>
            <CollectionHistory key={user.id} owner={user.id}>{drafts}</CollectionHistory>
          </Suspense>
        : drafts;
    }
    case 'connected': return <Connected user={demoActive ? null : user} onOpen={onOpen} onSignIn={onSignIn}/>;
    case 'email-gmail': case 'email-outlook': return <EmailProvider provider={id === 'email-gmail' ? 'gmail' : 'outlook'}
      user={demoActive ? null : user} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'profile': return <div className="panel-stack">
      <Profile key={user?.id} user={user} onSignIn={onSignIn}/>
      {paid && <ul className="card grouped"><LinkRow icon={Building} title="Business profiles" sub="Currency, payment terms and time zone" onClick={() => onOpen({view:'settings', section:'business'})}/></ul>}
      <Block anchor="plan" title="Plan & usage">
        <div className="card panel-card">
          <dl className="facts">
            <div><dt>Plan</dt><dd>{demoActive ? 'Demo' : paid ? 'Premium' : 'Free'}</dd></div>
            <div><dt>Drafts</dt><dd>{demoActive ? 'Sample workspace' : paid ? 'Device and private workspace' : 'On this device until logout'}</dd></div>
            {!demoActive && <div><dt>Account limit</dt><dd>{paid ? '3 on this device' : '1 on this device'}</dd></div>}
          </dl>
          {(!paid || fixtureWorkspace) && <div className="button-row">
            <button type="button" className="button secondary" onClick={() => onOpen({view: 'premium'})}>See Vayad Premium</button>
            <span className="fine-print">Preview only. Purchases are unavailable.</span>
          </div>}
        </div>
      </Block>
    </div>;
    case 'business': return <BusinessProfiles userId={user?.id ?? null} onSignIn={onSignIn}/>;
    case 'privacy': return <div className="panel-stack">
      <section className="settings-group" aria-labelledby="security-links"><h2 id="security-links">Account security</h2>
        <ul className="card grouped">
          <LinkRow icon={KeyRound} title="Two-factor authentication" sub="Add a second step when you sign in" onClick={() => onOpen({view: 'settings', section: 'mfa'})}/>
          <LinkRow icon={Smartphone} title="Active sessions" sub="Review and sign out devices" onClick={() => onOpen({view: 'settings', section: 'sessions'})}/>
          {paid && <LinkRow icon={Sparkles} title="AI data sharing" sub={allowHelp ? 'Preset help questions only' : 'Off'} onClick={() => onOpen({view: 'settings', section: 'ai'})}/>}
          <LinkRow icon={UserX} title="Delete account" sub="Request deletion and track its progress." onClick={() => onOpen({view: 'settings', section: 'delete'})}/>
        </ul></section>
      {!paid && !demoActive && user && capabilities?.mailboxes_configured && <Suspense fallback={null}><LeftoverMailboxes key={user.id} owner={user.id}/></Suspense>}
      <PrivacyRequests user={user} onSignIn={onSignIn}/>
      {user && <PersonalExport key={user.id} user={user} onSignIn={onSignIn} onOpen={onOpen} inPrivacy/>}
      <p className="fine-print">{paid ? 'Private records are limited to your authorized workspace.' : 'Signing out clears drafts and contacts from this device.'} Use your device passcode to protect local data.</p>
    </div>;
    case 'ai': return <section className="card panel-card">
      <h2>Aries</h2>
      <p>Aries designs invoice templates and page backgrounds. It sends the look you describe, your business category and design colors, and only when you choose Create designs or Add a background.</p>
      <p>Draft requests stay out of the AI model. Vayad calculates totals on the server.</p>
      <ul className="toggle-list"><li><span>Allow generic AI help</span><Toggle label="Allow generic AI help" checked={allowHelp}
        disabled={!user || demoActive || capabilities?.ai_assistant !== true} onChange={setAllowHelp}/></li></ul>
      <p>With permission, Aries can send three preset questions about drafts, template previews and printing to OpenRouter through its configured zero-retention route. Free-form text, client details and invoice amounts are excluded.</p>
      <p className="fine-print">{!user || demoActive ? 'Sign in to a personal workspace to check availability.' :
        capabilities?.ai_assistant !== true ? 'AI help is unavailable. Built-in help still works.' : 'This choice resets when you reload or switch accounts.'}</p>
    </section>;
    case 'console': return <Suspense fallback={<PanelSkeleton label="Opening the console" rows={4}/>}>
      <OwnerConsole user={demoActive ? null : user} onSignIn={onSignIn} onTwoFactor={() => onOpen({view: 'settings', section: 'mfa'})}/></Suspense>;
    case 'sessions': return <AccountSessions user={user} onSignIn={onSignIn}/>;
    case 'mfa': return <AccountMfa user={user} onSignIn={onSignIn}/>;
    case 'delete': return <PrivacyRequests user={user} onSignIn={onSignIn} deletionOnly/>;
    case 'terms-of-service': case 'privacy-policy': case 'retention': return <Policy id={id}
      onSelect={section => navigate({view:'settings',section}, {replace:true, retainOrigin:true})}/>;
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
    if (!workspace || !user || busy) return;
    setBusy(true);
    setMessage('');
    try {
      const signal = new AbortController().signal;
      await assertPersonalSession(user.id, signal);
      const {error, data} = await workspace.auth.updateUser({data: {display_name: name.trim()}});
      await assertPersonalSession(user.id, signal);
      if (data.user?.id !== user.id) throw new Error('Account changed');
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
