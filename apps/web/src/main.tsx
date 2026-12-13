import {StrictMode, useState} from 'react';
import type {User} from '@supabase/supabase-js';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/nunito';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/views.css';
import './styles/motion.css';
import {App} from './app/App';
import {ToastProvider} from './components/ui/Toast';
import {useWorkspaceIdentity} from './features/account/privateWorkspace';
import {AuthenticatorChallenge} from './features/account/AuthenticatorChallenge';
import {SignInCelebration} from './features/account/SignInCelebration';
import type {WorkspaceChoice} from './features/account/AccountDialog';
import {demoDraftOwner, DraftProvider} from './lib/draft';
import {ProfileProvider} from './lib/profile';
import {useApplyPreferences} from './lib/preferences';
import {useWorkspaceData, WorkspaceDataProvider} from './lib/workspace';
import {captureMailReturn} from './features/mail/mailReturn';

function AccountWorkspace({owner, user, identityResolved}: {owner: string; user: User | null; identityResolved: boolean}) {
  const {state} = useWorkspaceData();
  const demoAvailable = state.status !== 'empty';
  const [choice, setChoice] = useState<WorkspaceChoice>(user ? 'personal' : 'demo');
  const demoActive = choice === 'demo' && demoAvailable;
  const draftOwner = user && demoActive ? demoDraftOwner(owner) : owner;
  return <ProfileProvider owner={owner} user={user}>
    <DraftProvider key={draftOwner} owner={draftOwner}>
      <App user={user} identityResolved={identityResolved} demoActive={demoActive} demoAvailable={demoAvailable} draftOwner={draftOwner} onSwitch={setChoice}/>
    </DraftProvider>
  </ProfileProvider>;
}

/** Remounts all private state when the signed-in account changes, so nothing leaks across accounts. */
function Root() {
  useApplyPreferences();
  const {user, challengeFor, resolved} = useWorkspaceIdentity();
  if (challengeFor) return <AuthenticatorChallenge key={challengeFor}/>;
  const owner = user?.id ?? 'guest';
  return <ToastProvider>
    <WorkspaceDataProvider>
      <AccountWorkspace key={owner} owner={owner} user={user} identityResolved={resolved}/>
    </WorkspaceDataProvider>
    {/* Outside the per-account remount, so the sign-in success moment survives it. */}
    <SignInCelebration/>
  </ToastProvider>;
}

// Remove a provider's one-time code from the address bar before anything renders.
captureMailReturn();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(<StrictMode><Root/></StrictMode>);
