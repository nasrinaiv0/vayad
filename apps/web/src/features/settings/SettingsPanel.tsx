import {lazy, Suspense} from 'react';
import type {User} from '@supabase/supabase-js';
import {PanelSkeleton} from '../../components/ui/Skeletons';
import {navigate, type Route} from '../../lib/router';
import {HelpCenter} from '../help/HelpCenter';
import {PaymentMethodsPanel} from '../payments/PaymentMethodsPanel';
import {AccountMfa} from './AccountMfa';
import {AccountSessions} from './AccountSessions';
import {AppearancePanel} from './AppearancePanel';
import {AutomationHistory, AutomationPanel} from './AutomationPanel';
import {BusinessProfiles} from './BusinessProfiles';
import {DataStorage} from './DataPanels';
import {InvoiceDefaults} from './InvoiceDefaults';
import {NotificationsPanel} from './NotificationsPanel';
import {Policy} from './Policies';
import {PrivacyPanel} from './PrivacyPanel';
import {PrivacyRequests} from './PrivacyRequests';
import {ProfilePanel} from './ProfilePanel';
import {Connected, EmailProvider} from './ProviderPanels';
import {RecurringDrafts} from './RecurringDrafts';
import {RegionPanel} from './RegionPanel';
import type {PanelId} from './settingsCatalog';
import {HelpAbout} from './SupportPanels';
import {TermsPolicies} from './TermsPolicies';

const AutomationStudio = lazy(() => import('../automation/AutomationStudio').then(m => ({default: m.AutomationStudio})));
const MessageAppsPanel = lazy(() => import('../channels/MessageAppsPanel').then(m => ({default: m.MessageAppsPanel})));
const OwnerConsole = lazy(() => import('../console/OwnerConsole'));

export interface PanelProps {
  allowHelp: boolean; setAllowHelp: (allowed: boolean) => void;
  user: User | null; demoActive: boolean; draftOwner: string; recurringSourceId?: string | undefined;
  onOpen: (route: Route) => void; onSignIn: () => void;
}

export function SettingsPanel({id, allowHelp, setAllowHelp, user, demoActive, draftOwner, recurringSourceId, onOpen, onSignIn}: PanelProps & {id: PanelId}) {
  // Sample data has no real account behind it, so account services stay closed there.
  const account = demoActive ? null : user;
  switch (id) {
    case 'profile': return <ProfilePanel user={user} demoActive={demoActive} onOpen={onOpen} onSignIn={onSignIn}/>;
    case 'business': return <BusinessProfiles userId={user?.id ?? null} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'methods': return <PaymentMethodsPanel onOpen={onOpen}/>;
    case 'terms-policies': return <TermsPolicies/>;
    case 'invoice-defaults': return <InvoiceDefaults demoActive={demoActive} onOpen={onOpen}/>;
    case 'connected': return <Connected user={account} onOpen={onOpen} onSignIn={onSignIn}/>;
    case 'message-apps': return <Suspense fallback={<PanelSkeleton label="Loading your apps" rows={4}/>}><MessageAppsPanel user={account} onSignIn={onSignIn}/></Suspense>;
    case 'email-gmail': case 'email-outlook':
      return <EmailProvider provider={id === 'email-gmail' ? 'gmail' : 'outlook'} user={account} onSignIn={onSignIn} onOpen={onOpen}/>;
    case 'routines': return <AutomationPanel account={account} allowHelp={allowHelp} setAllowHelp={setAllowHelp} onOpen={onOpen}/>;
    case 'automation': return <>
      <div><button type="button" className="button secondary" onClick={() => onOpen({view: 'automation'})}>Open Automation</button></div><AutomationStudio/></>;
    case 'automation-history': return <AutomationHistory user={user} demoActive={demoActive} onSignIn={onSignIn}/>;
    case 'recurring':
      if (user && (demoActive || draftOwner !== user.id)) return <p className="card panel-card">Open your personal workspace to manage recurring invoices.</p>;
      return <RecurringDrafts key={`${user?.id}:${recurringSourceId ?? ''}`} user={user} recurringSourceId={recurringSourceId} onSignIn={onSignIn}/>;
    case 'appearance': return <AppearancePanel/>;
    case 'language-region': return <RegionPanel/>;
    case 'notifications': return <NotificationsPanel demoActive={demoActive} onOpenAutomation={() => onOpen({view: 'automation'})}/>;
    case 'mfa': return <AccountMfa user={user} onSignIn={onSignIn}/>;
    case 'sessions': return <AccountSessions user={user} onSignIn={onSignIn}/>;
    case 'privacy': return <PrivacyPanel user={user} demoActive={demoActive} allowHelp={allowHelp} onOpen={onOpen} onSignIn={onSignIn}/>;
    case 'data': return <DataStorage user={user} owner={draftOwner} onSignIn={onSignIn} onOpen={onOpen} onClear={() => setAllowHelp(false)}/>;
    case 'delete': return <PrivacyRequests user={user} onSignIn={onSignIn} deletionOnly/>;
    case 'help': return <HelpCenter onOpen={onOpen}/>;
    case 'help-about': return <HelpAbout onOpen={onOpen}/>;
    case 'terms-of-service': case 'privacy-policy': case 'retention':
      return <Policy id={id} onSelect={section => navigate({view: 'settings', section}, {replace: true, retainOrigin: true})}/>;
    case 'console': return <Suspense fallback={<PanelSkeleton label="Opening the console" rows={4}/>}>
      <OwnerConsole user={account} onSignIn={onSignIn} onTwoFactor={() => onOpen({view: 'settings', section: 'mfa'})}/></Suspense>;
    default: return <p className="card panel-card">This page has moved. Open Settings to find it.</p>;
  }
}
