import {useEffect, useId, useRef, type CSSProperties} from 'react';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import {FilmStage} from './FilmStage';
import {endOf, SCENES} from './scenes';
import {rememberFilm} from './seen';
import {useBlackBar} from './useBlackBar';
import {useFilm} from './useFilm';
import {SceneText, SpokenWords} from './Words';
import './film.css';
import './leaf.css';

/** Play the introduction immediately, with no controls over the picture. */
export default function Film({leaving, onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(() => { if (!leaving) rememberFilm(); }, [leaving]);
  useBlackBar(!leaving);
  const [prefs] = usePreferences();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const moves = !reduced && !prefs.reduceMotion;
  const reel = useRef<HTMLElement>(null);
  const help = useId();
  useEffect(() => reel.current?.focus({preventScroll: true}), []);
  const {index, scene, mode, paused, sound, press} = useFilm(reel, moves, leaving, onEnd);
  const pointer = useMediaQuery('(hover: hover) and (pointer: fine)');
  const tap = pointer ? 'Click' : 'Tap';
  const hint = paused ? tap + ' to resume' : sound.needsTap ? tap + ' for sound' : tap + ' to pause';
  return <section ref={reel} tabIndex={-1} className="film" aria-label="Introduction to Vayad" aria-describedby={help}
    aria-keyshortcuts="Space Enter ArrowLeft ArrowRight Escape M" data-scene={scene.id} data-mode={mode}
    data-moves={moves || undefined} data-leaving={leaving || undefined} inert={leaving} {...press}>
    <div className="film-house" aria-hidden="true"/>
    <div className="film-top">
      <div className="film-progress" data-clock role="progressbar"
        aria-valuemin={1} aria-valuemax={SCENES.length} aria-valuenow={index + 1}
        aria-label={`Vayad introduction, scene ${index + 1} of ${SCENES.length}`}>
        {SCENES.map((one, at) => <span key={one.id} data-seen={at < index || undefined}>
          <i style={{'--at': `${one.start}s`, '--take': `${endOf(one) - one.start}s`} as CSSProperties}/>
        </span>)}
      </div>
    </div>
    <div className="film-view"><FilmStage/></div>
    <div className="film-copy">
      <SpokenWords/>
      <div className="film-now" aria-live={sound.quiet || paused ? 'polite' : 'off'}>
        <SceneText key={scene.id} scene={scene}/>
      </div>
    </div>
    <div className="film-hint" aria-hidden="true" data-show={index === 0 || paused || sound.needsTap || undefined}>
      {hint} · {pointer ? 'Esc' : 'Swipe up'} to skip
    </div>
    <span id={help} hidden>Swipe up or press Escape to skip. Swipe left or right or use the arrow keys to change scenes.
      Activate or press Enter to {sound.needsTap && !paused ? 'enable sound' : paused ? 'resume' : 'pause'}. Space pauses or resumes. M changes sound.</span>
  </section>;
}
