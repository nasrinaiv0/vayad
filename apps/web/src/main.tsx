import {StrictMode} from 'react';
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
import {DraftProvider} from './lib/draft';
import {ProfileProvider} from './lib/profile';
import {useApplyPreferences} from './lib/preferences';
import {WorkspaceDataProvider} from './lib/workspace';

/** Remounts all private state when the signed-in account changes, so nothing leaks across accounts. */
function Root() {
  useApplyPreferences();
  const {user, challengeFor} = useWorkspaceIdentity();
  if (challengeFor) return <AuthenticatorChallenge key={challengeFor}/>;
  const owner = user?.id ?? 'guest';
  return <ToastProvider>
    <WorkspaceDataProvider>
      <DraftProvider key={owner} owner={owner}>
        <ProfileProvider key={owner} owner={owner} user={user}>
          <App key={owner} user={user}/>
        </ProfileProvider>
      </DraftProvider>
    </WorkspaceDataProvider>
    {/* Outside the per-account remount, so the sign-in success moment survives it. */}
    <SignInCelebration/>
  </ToastProvider>;
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(<StrictMode><Root/></StrictMode>);
