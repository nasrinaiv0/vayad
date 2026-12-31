import {lazy, Suspense, useCallback, useEffect, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {useBackLayer} from '../../lib/phoneBack';
import {usePreferences} from '../../lib/preferences';
import {BootBrand} from '../intro/Intro';
import {foxReady} from './fox';
import {filmDue} from './seen';
import {preloadSound} from './soundtrack';

/** As long as the closing iris in film.css. */
const LEAVE_MS = 620;

/** Reports a film that couldn't be downloaded as finished, so it never stands between a person and the app. */
const Film = lazy(() => {
  void preloadSound();
  return Promise.all([import('./Film'), foxReady()]).then(([film]) => film, () => ({default: MissingFilm}));
});
function MissingFilm({onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(onEnd, [onEnd]);
  return <></>;
}

// A request that never resolves is different from a failed import. Leave the
// welcome page reachable without marking an unseen film as watched.
function LoadingFilm({onEnd}: {onEnd: () => void}) {
  useEffect(() => {
    const timer = window.setTimeout(onEnd, 8000);
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onEnd(); };
    window.addEventListener('keydown', escape);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('keydown', escape);
    };
  }, [onEnd]);
  return <div className="boot film-wait"><BootBrand/></div>;
}

type Phase = 'playing' | 'leaving' | 'done';

/** The film above everything else. `onReveal` is when the page beneath should be there, `onDone` when the film has gone. */
export function FilmOverlay({onReveal, onDone}: {onReveal?: () => void; onDone: () => void}) {
  const [leaving, setLeaving] = useState(false);
  const end = useCallback(() => { if (!leaving) { setLeaving(true); onReveal?.(); } }, [leaving, onReveal]);
  useBackLayer(end);
  useEffect(() => {
    if (!leaving) return undefined;
    const timer = window.setTimeout(onDone, LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, onDone]);
  // Everything behind the film stays out of reach until the film starts to leave.
  useEffect(() => {
    const root = document.getElementById('root');
    if (!root || leaving) return undefined;
    root.inert = true;
    return () => { root.inert = false; };
  }, [leaving]);
  return createPortal(<Suspense fallback={<LoadingFilm onEnd={end}/>}><Film leaving={leaving} onEnd={end}/></Suspense>, document.body);
}

/** Shows the film before `children` the first time Vayad opens on this device. */
export function FilmGate({active = true, children}: {active?: boolean; children: ReactNode}) {
  const [prefs] = usePreferences();
  const [phase, setPhase] = useState<Phase>(() => active && filmDue(prefs.intro) ? 'playing' : 'done');
  const reveal = useCallback(() => setPhase('leaving'), []);
  const done = useCallback(() => setPhase('done'), []);
  return <>{phase !== 'playing' && children}{phase !== 'done' && <FilmOverlay onReveal={reveal} onDone={done}/>}</>;
}
