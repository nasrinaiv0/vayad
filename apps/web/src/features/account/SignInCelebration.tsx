import {FoxChase} from '../../components/ui/FoxChase';
import {createContext, useContext, useEffect, useState, type ReactNode, type RefCallback} from 'react';
import {createPortal} from 'react-dom';

/** Duration of the inline sign-in confirmation. */
const SHOW_MS = 1400;

// Setup loads lazily. Move the same timed confirmation into its header when it
// arrives, without starting another timer or covering the controls with a toast.
const Target = createContext<RefCallback<HTMLDivElement> | null>(null);

export function SignInFeedback({active, children}: {active: boolean; children: ReactNode}) {
  // The target starts undefined and becomes null when setup closes. This
  // prevents an early Skip from replaying the confirmation over Home.
  const [target, setTarget] = useState<HTMLDivElement | null>();
  const showing = active && target !== null;
  return <Target.Provider value={showing ? setTarget : null}>
    {showing && <SignInCelebration target={target ?? null}/>}
    {children}
  </Target.Provider>;
}

export function SetupProgress({step, count}: {step: number; count: number}) {
  const target = useContext(Target);
  return <div className="ob-progress" ref={target}>
    <ol className="onboarding-steps" aria-label={`Step ${step} of ${count}`}>
      {Array.from({length: count}, (_, i) => <li key={i} className={i < step ? 'done' : ''}/>)}
    </ol>
  </div>;
}

/** Mounted only after the server has verified the account and any required authenticator. */
function SignInCelebration({target}: {target: HTMLDivElement | null}) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const timer = window.setTimeout(() => setVisible(false), SHOW_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const message = <div className={'signin-celebration' + (visible ? '' : ' leaving')} aria-hidden={!visible} role="status" aria-live="polite">
    <div className="signin-celebration-card">
      {visible && !target && <FoxChase moment="success"/>}
      <svg className="otp-done" viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r="24" pathLength="1"/><path d="M15 27l7 7 15-16" pathLength="1"/></svg>
      {/* In setup's bar it stands between two buttons, where a third line would push them down. */}
      <strong>{target ? 'Signed in' : "You're signed in"}</strong>
    </div>
  </div>;
  return target ? createPortal(message, target) : message;
}
