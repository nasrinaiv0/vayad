import {useId, type ReactNode} from 'react';
import {LockKeyhole} from 'lucide-react';
import {Icon} from './primitives';

/**
 * The one signed-out state for private panels: what signing in unlocks, why, and a single primary
 * action. When this build has no account service, it says so instead of offering a dead button.
 */
export function SignInPrompt({title, children, onSignIn, available = true}: {
  title: string; children: ReactNode; onSignIn: () => void; available?: boolean;
}) {
  const id = useId();
  return <section className="card panel-card signin-prompt" aria-labelledby={id}>
    <span className="signin-prompt-icon" aria-hidden="true"><Icon as={LockKeyhole} size={20}/></span>
    <div className="signin-prompt-copy"><h2 id={id}>{title}</h2><p>{children}</p></div>
    {available ? <div className="button-row"><button type="button" className="button primary" onClick={onSignIn}>Sign in</button></div>
      : <p className="fine-print">Account services aren’t available in this build.</p>}
  </section>;
}
