import {FoxChase} from '../../components/ui/FoxChase';
import {useEffect, useState} from 'react';

/** Duration of the inline sign-in confirmation. */
const SHOW_MS = 1400;

/** Mounted only after the server has verified the account and any required authenticator. */
export function SignInCelebration() {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  return <div className={'signin-celebration' + (visible ? '' : ' leaving')} aria-hidden={!visible} role="status" aria-live="polite">
    <div className="signin-celebration-card">
      {visible && <FoxChase moment="success"/>}
      <svg className="otp-done" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" pathLength="1"/><path d="M15 27l7 7 15-16" pathLength="1"/></svg>
      <strong>You're signed in</strong>
    </div>
  </div>;
}
