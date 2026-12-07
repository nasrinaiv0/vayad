import {useEffect, useState} from 'react';

/** How long the success moment stays before it fades (the exit is CSS, ~220 ms). */
const SHOW_MS = 1400;
const listeners = new Set<() => void>();

/**
 * Called once a sign-in code is accepted. The app remounts per account the moment the session
 * starts (nothing may carry over between accounts), which removes the sign-in dialog, so the success
 * moment is played here, at the root, outside that remount.
 */
export function celebrateSignIn(): void {
  listeners.forEach(listener => listener());
}

export function SignInCelebration() {
  const [shown, setShown] = useState(0);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const show = () => { setShown(n => n + 1); setVisible(true); };
    listeners.add(show);
    return () => { listeners.delete(show); };
  }, []);

  useEffect(() => {
    if (!visible) return undefined;
    const timer = window.setTimeout(() => setVisible(false), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, [visible, shown]);

  if (!shown) return null;
  return <div className={'signin-celebration' + (visible ? '' : ' leaving')} key={shown} role="status" aria-live="polite">
    <div className="signin-celebration-card">
      <svg className="otp-done" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" pathLength="1"/><path d="M15 27l7 7 15-16" pathLength="1"/></svg>
      <span className="signin-celebration-dots" aria-hidden="true">{[0, 1, 2, 3, 4, 5].map(i => <i key={i} style={{animationDelay: `${i * 55}ms`}}/>)}</span>
      <strong>You're signed in</strong>
    </div>
  </div>;
}
