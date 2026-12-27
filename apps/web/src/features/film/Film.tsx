import {ChevronLeft, Volume2, VolumeX} from 'lucide-react';
import {useEffect, useRef, useState, type CSSProperties} from 'react';
import {Icon} from '../../components/ui/primitives';
import {PauseSoft, PlaySoft} from '../../components/ui/SoftIcons';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import {FilmStage} from './FilmStage';
import {endOf, SCENES} from './scenes';
import {rememberFilm} from './seen';
import {useBlackBar} from './useBlackBar';
import {useFilm} from './useFilm';
import {useSoundtrack} from './useSoundtrack';
import {SceneText, SpokenWords} from './Words';
import './film.css';
import './leaf.css';

/** Vayad's introduction: one shot of forty-five seconds with music and a narrator, shown once to someone new. */
export default function Film({leaving, onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(rememberFilm, []);
  useBlackBar(!leaving);
  const [prefs] = usePreferences();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const [moves] = useState(!reduced && !prefs.reduceMotion);
  const reel = useRef<HTMLElement>(null);
  // The page behind is out of reach, so a keyboard and a screen reader start here.
  useEffect(() => reel.current?.focus({preventScroll: true}), []);
  const {index, scene, mode, hidden, last, now, start, next, back, pause, play, press, onScene, onLast} = useFilm(reel, moves, onEnd);
  const quiet = leaving || hidden || mode === 'still' && moves;
  const sound = useSoundtrack({mode, scene, quiet, now});
  const [starting, setStarting] = useState(false);
  const begin = async (withSound: boolean) => { setStarting(true); await sound.turn(withSound); start(); };
  const waiting = mode === 'waiting', stands = mode === 'held' || mode === 'still', heard = sound.on && !quiet;
  return <section ref={reel} tabIndex={-1} className="film" aria-label="Introduction to Vayad" data-scene={scene.id} data-mode={mode} data-moves={moves || undefined} data-leaving={leaving || undefined} inert={leaving}>
    <div className="film-house" aria-hidden="true"/>
    <div className="film-top">
      <ol className="film-progress" data-clock aria-label={`Scene ${index + 1} of ${SCENES.length}`}>
        {SCENES.map((one, at) => <li key={one.id} data-seen={at < index || undefined}>
          <i style={{'--at': `${one.start}s`, '--take': `${endOf(one) - one.start}s`} as CSSProperties} onAnimationStart={() => onScene(at)} onAnimationEnd={at === SCENES.length - 1 ? onLast : undefined}/>
        </li>)}
      </ol>
      <button type="button" className="film-skip" onClick={onEnd}>Skip</button>
    </div>
    <div className="film-view" {...press}><FilmStage/></div>
    <div className="film-copy">
      <SpokenWords/>
      {waiting && <div className="film-text film-hello"><h1>Welcome to Vayad</h1><p>A 45-second film about your work, and being paid for it.</p></div>}
      {/* A screen reader hears each scene only when the person moves the film themselves and the narrator is quiet. */}
      <div className="film-now" aria-live={stands && !heard ? 'polite' : 'off'}>{!waiting && <SceneText key={scene.id} scene={scene}/>}</div>
    </div>
    <div className="film-controls">
      {waiting ? <>
        <button type="button" className="film-quiet" disabled={starting} onClick={() => void begin(false)}>Without sound</button>
        <button type="button" className="film-next" aria-busy={starting} disabled={starting} onClick={() => void begin(true)}><Volume2 size={21} aria-hidden="true"/>Play with sound</button>
      </> : <>
        {moves && <button type="button" className="film-round" aria-label={stands ? 'Play' : 'Pause'} onClick={stands ? play : pause}>{stands ? <PlaySoft size={22}/> : <PauseSoft size={22}/>}</button>}
        <button type="button" className="film-round film-back" aria-label="Previous scene" disabled={index === 0} onClick={back}><Icon as={ChevronLeft} size={22}/></button>
        <button type="button" className="film-round film-sound" aria-label={sound.on ? 'Turn sound off' : 'Turn sound on'} onClick={() => void sound.turn(!sound.on)}><Icon as={sound.on ? Volume2 : VolumeX} size={23}/></button>
        <button type="button" className="film-next" onClick={next}>{last ? 'Get started' : 'Next'}</button>
      </>}
    </div>
  </section>;
}
