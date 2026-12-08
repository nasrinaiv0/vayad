import {lazy, Suspense, useCallback, useEffect, useState} from 'react';
import {usePreferences} from '../../lib/preferences';

/** The scene and its channel logos load only when the intro will actually play. */
const IntroScene = lazy(() => import('./IntroScene'));
const SEEN_KEY = 'vayad.intro.seen';
let shownThisLoad = false;

function alreadySeen(): boolean {
  if (shownThisLoad) return true;
  try { return sessionStorage.getItem(SEEN_KEY) === '1'; } catch { return false; }
}

/** Startup intro gate: plays once per browser session when Settings › Motion & sound allows it. */
export function Intro() {
  const [prefs] = usePreferences();
  const [playing, setPlaying] = useState(() => prefs.intro && !alreadySeen());
  const done = useCallback(() => setPlaying(false), []);

  // The session's first load decides; later loads in the same session never play it.
  useEffect(() => {
    shownThisLoad = true;
    try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* the in-memory flag still applies */ }
  }, []);

  if (!playing) return null;
  // A plain cover holds the screen for the moment the scene's chunk takes to arrive.
  return <Suspense fallback={<div className="intro-cover" aria-hidden="true"/>}><IntroScene onDone={done}/></Suspense>;
}
