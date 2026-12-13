import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {usePreferences} from '../../lib/preferences';

/** The scene and its channel logos load only when the intro will actually play. */
function SkipUnavailableScene({onDone}: {onDone: () => void}) {
  useEffect(onDone, [onDone]);
  return <></>;
}
const IntroScene = lazy(() => import('./IntroScene').catch(() => ({default: SkipUnavailableScene})));
const SEEN_KEY = 'vayad.intro.seen';
let shownThisLoad = false;

function markSeen() {
  shownThisLoad = true;
  try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* the in-memory flag still applies */ }
}

/**
 * The intro greets people arriving in the app. Someone who first lands on the public page has
 * already seen Vayad, so entering the app from there must not cover it (or eat their first key).
 */
export function suppressIntro() {
  markSeen();
}

function alreadySeen(): boolean {
  if (shownThisLoad) return true;
  try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

/** Startup intro gate: plays once per browser session when Settings › Motion & sound allows it. */
export function Intro() {
  const [prefs] = usePreferences();
  const [playing, setPlaying] = useState(() => prefs.intro && !prefs.reduceMotion && !alreadySeen());
  const done = useCallback(() => setPlaying(false), []);

  // The session's first load decides; later loads in the same session never play it.
  useEffect(markSeen, []);

  if (!playing) return null;
  return <Suspense fallback={<Cover onDone={done}/>}><IntroScene onDone={done}/></Suspense>;
}

function Cover({onDone}: {onDone: () => void}) {
  useEffect(() => {
    const skip = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();
      onDone();
    };
    window.addEventListener('keydown', skip, true);
    const timeout = window.setTimeout(onDone, 2500);
    return () => { window.removeEventListener('keydown', skip, true); window.clearTimeout(timeout); };
  }, [onDone]);
  return <button className="intro-cover" type="button" onClick={onDone} aria-label="Skip opening animation">
    <img width="64" height="64" src="/branding/original/stores/google-play-512.png" alt=""/>
    <strong>Vayad</strong><span>Tap to skip</span>
  </button>;
}
