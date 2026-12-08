import type {SessionHealth} from '../../features/account/privateWorkspace';

/** Shown instead of a generic error when the auth provider says sign-in or two-factor is needed. */
export function SessionPrompt({health, onSignIn}: {health: Exclude<SessionHealth, 'ok'>; onSignIn: () => void}) {
  return <div className="empty" role="alert">
    <h3>{health === 'session' ? 'Sign in again' : 'Confirm it’s you'}</h3>
    <p>{health === 'session' ? 'Your session ended or was signed out on another device. Sign in to continue. Nothing was changed.'
      : 'This account uses two-factor authentication. Confirm your sign-in to continue. Nothing was changed.'}</p>
    <button type="button" className="button secondary" onClick={onSignIn}>Sign in</button>
  </div>;
}
