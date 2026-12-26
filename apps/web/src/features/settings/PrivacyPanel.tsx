import {lazy, Suspense} from 'react';
import type {User} from '@supabase/supabase-js';
import {Shield, UserX} from 'lucide-react';
import {AriesGlyph} from '../../components/ui/AriesBotIcon';
import {useSubscription} from '../../lib/entitlement';
import type {Route} from '../../lib/router';
import {useWorkspaceData} from '../../lib/workspace';
import {PersonalExport} from './DataCopies';
import {PrivacyRequests} from './PrivacyRequests';
import {Block, LinkRow} from './SettingsParts';

const LeftoverMailboxes = lazy(() => import('../mailboxes/MyMailboxes').then(m => ({default: m.LeftoverMailboxes})));

/** What a person can do about their own data: take a copy, ask us for something, or change a choice. */
export function PrivacyPanel({user, demoActive, allowHelp, onOpen, onSignIn}: {
  user: User | null; demoActive: boolean; allowHelp: boolean; onOpen: (route: Route) => void; onSignIn: () => void;
}) {
  const {capabilities} = useWorkspaceData();
  const paid = useSubscription();
  return <div className="panel-stack">
    {user && <PersonalExport key={user.id} user={user} onSignIn={onSignIn} onOpen={onOpen} inPrivacy/>}
    <Block anchor="requests" title="Ask us"><PrivacyRequests user={user} onSignIn={onSignIn}/></Block>
    {!paid && !demoActive && user && capabilities?.mailboxes_configured &&
      <Suspense fallback={null}><LeftoverMailboxes key={user.id} owner={user.id}/></Suspense>}
    <Block anchor="choices" title="Your choices">
      <ul className="card grouped">
        {paid && <LinkRow icon={AriesGlyph} title="Aries and AI" sub={allowHelp ? 'AI answers are on' : 'AI answers are off'} onClick={() => onOpen({view: 'settings', section: 'ai'})}/>}
        <LinkRow icon={Shield} title="Privacy Policy" sub="What we collect and why" onClick={() => onOpen({view: 'settings', section: 'privacy-policy'})}/>
        <LinkRow icon={UserX} title="Delete account" sub="Ask us to erase your account" danger onClick={() => onOpen({view: 'settings', section: 'delete'})}/>
      </ul>
      <p className="fine-print">{paid ? 'Your private records open only in your own account. ' : 'Your invoice and contacts leave this device when you log out. '}Lock your device with a passcode to protect what is on it.</p>
    </Block>
  </div>;
}
