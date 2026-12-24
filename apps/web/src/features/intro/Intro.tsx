import {BrandMark} from '../../components/ui/BrandMark';
import {DispatchMark} from '../../components/ui/DispatchMark';
import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';

// Keep the optional illustration and its motion off the normal launch path.
const IntroScene = lazy(() => import('./IntroScene').catch(() => ({default: () => <></>})));
const SEEN_KEY = 'vayad.intro.seen';
let shownThisLoad = false;

function alreadySeen(): boolean {
  if (shownThisLoad) return true;
  try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

function markSeen() {
  shownThisLoad = true;
  try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* the in-memory flag still applies */ }
}

/**
 * Decide once for this workspace visit. The app renders in place of the intro after dismissal.
 * `skip` is true while the public page is shown: someone who arrived there has already seen
 * Vayad, so entering the app must not replay the intro (audit CX18).
 */
export function useIntro(enabled: boolean, skip = false) {
  const [prefs] = usePreferences();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [pending, setPending] = useState(() => !alreadySeen());
  const done = useCallback(() => setPending(false), []);
  const allowed = prefs.intro && !prefs.reduceMotion && !reduced;

  useEffect(() => {
    if (!pending || (!enabled && !skip)) return;
    markSeen();
    if (skip || !allowed) done();
  }, [enabled, skip, pending, allowed, done]);

  return {playing: enabled && pending && allowed, done};
}

/** Match the static index.html status so the wordmark stays put across startup phases. */
export function BootBrand({flight = false}: {flight?: boolean}) {
  return <div className="boot-brand" role="status">
    <div className="boot-name">
      <BrandMark size={64} className="boot-logo"/>
      <strong><span className="visually-hidden">Opening </span>Vayad</strong>
    </div>
    <span className="boot-track" aria-hidden="true">{flight && <DispatchMark mode="flight"/>}</span>
  </div>;
}

export function Boot() {
  return <main className="boot"><BootBrand/></main>;
}

export function Intro({onDone}: {onDone: () => void}) {
  useEffect(() => {
    const skip = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      onDone();
    };
    window.addEventListener('keydown', skip, true);
    // One deadline for both the fallback and the scene. A slow illustration never delays entry.
    const timeout = window.setTimeout(onDone, 1350);
    return () => { window.removeEventListener('keydown', skip, true); window.clearTimeout(timeout); };
  }, [onDone]);

  // Skip on click, not pointerdown, so the same tap cannot reach a control on the next page.
  return <main className="boot intro" onClick={onDone}>
    <Suspense fallback={null}><IntroScene/></Suspense>
    <BootBrand flight/>
    <button className="intro-skip" type="button" aria-label="Skip opening animation">Skip</button>
  </main>;
}
