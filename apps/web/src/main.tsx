import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import '@fontsource-variable/geist';
import '@fontsource-variable/geist-mono';
import './styles/tokens.css';
import './styles/base.css';
import './styles/shell.css';
import './styles/components.css';
import './styles/views.css';
import {App} from './app/App';
import {useWorkspaceUser} from './features/account/privateWorkspace';
import {DraftProvider} from './lib/draft';
import {useApplyPreferences} from './lib/preferences';
import {WorkspaceDataProvider} from './lib/workspace';

/** Remounts all private state when the signed-in account changes, so nothing leaks across accounts. */
function Root() {
  useApplyPreferences();
  const user = useWorkspaceUser();
  const owner = user?.id ?? 'guest';
  return <WorkspaceDataProvider>
    <DraftProvider key={owner} owner={owner}>
      <App key={owner} user={user}/>
    </DraftProvider>
  </WorkspaceDataProvider>;
}

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');
createRoot(root).render(<StrictMode><Root/></StrictMode>);
