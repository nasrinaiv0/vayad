import {lazy, Suspense, useCallback, useEffect, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';
import {usePreferences} from '../../lib/preferences';
import {BootBrand} from '../intro/Intro';
import {foxReady} from './fox';
import {filmDue} from './seen';

/** As long as the closing iris in film.css. */
const LEAVE_MS = 620;

/** Reports a film that couldn't be downloaded as finished, so it never stands between a person and the app. */
const Film = lazy(() => Promise.all([import('./Film'), foxReady()]).then(([film]) => film, () => ({default: MissingFilm})));
function MissingFilm({onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(onEnd, [onEnd]);
  return <></>;
}

type Phase = 'playing' | 'leaving' | 'done';

/** The film above everything else. `onReveal` is when the page beneath should be there, `onDone` when the film has gone. */
export function FilmOverlay({onReveal, onDone}: {onReveal?: () => void; onDone: () => void}) {
  const [leaving, setLeaving] = useState(false);
  const end = useCallback(() => { setLeaving(true); onReveal?.(); }, [onReveal]);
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
  return createPortal(<Suspense fallback={<div className="boot film-wait"><BootBrand/></div>}><Film leaving={leaving} onEnd={end}/></Suspense>, document.body);
}

/** Shows the film before `children` the first time Vayad opens on this device. */
export function FilmGate({active = true, children}: {active?: boolean; children: ReactNode}) {
  const [prefs] = usePreferences();
  const [phase, setPhase] = useState<Phase>(() => active && filmDue(prefs.intro) ? 'playing' : 'done');
  const reveal = useCallback(() => setPhase('leaving'), []);
  const done = useCallback(() => setPhase('done'), []);
  return <>{phase !== 'playing' && children}{phase !== 'done' && <FilmOverlay onReveal={reveal} onDone={done}/>}</>;
}
