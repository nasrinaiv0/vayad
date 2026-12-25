import {ChevronLeft, Volume2, VolumeX} from 'lucide-react';
import {useCallback, useEffect, useRef, type CSSProperties} from 'react';
import {Icon} from '../../components/ui/primitives';
import {PauseSoft, PlaySoft} from '../../components/ui/SoftIcons';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import {FilmStage} from './FilmStage';
import {SCENES, type Scene} from './scenes';
import {rememberFilm} from './seen';
import {useBlackBar} from './useBlackBar';
import {useFilm} from './useFilm';
import {useNarration} from './useNarration';
import './film.css';
import './leaf.css';

/** The quiet after a sentence before the next scene, in seconds. */
const BREATH = .5;

function Words({of: scene}: {of: Scene}) {
  return <><h1>{scene.title}</h1><p>{scene.premium && <span className="film-tag">Premium</span>}{scene.text}</p></>;
}

/** Vayad's introduction: five short scenes on a dark stage, played once for someone new. */
export default function Film({leaving, onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(rememberFilm, []);
  useBlackBar(!leaving);
  const {index, from, still, last, paused, hidden, next, back, press, play, pause} = useFilm(onEnd);
  const scene = SCENES[index] ?? SCENES[0], before = SCENES[from] ?? SCENES[0];
  const [prefs] = usePreferences();
  const moves = !useMediaQuery('(prefers-reduced-motion: reduce)') && !prefs.reduceMotion;

  /** The scene's bar is its clock. It slows down when a sentence needs longer than the picture, so nobody is cut off. */
  const bar = useRef<HTMLElement>(null);
  const pace = useCallback((left: number) => {
    const clock = bar.current?.getAnimations()[0], end = Number(clock?.effect?.getComputedTiming().endTime);
    if (clock) clock.updatePlaybackRate(left > 0 ? Math.min(1, (end - Number(clock.currentTime)) / ((left + BREATH) * 1000)) : 1);
  }, []);
  // Still scenes have no pause, so there only leaving the page or the film stops the voice.
  const quiet = leaving || hidden || paused && moves;
  const sound = useNarration({scene: scene.id, quiet, pace});
  const listen = () => { sound.toggle(); if (!sound.on) play(); };
  const held = paused || hidden, reading = sound.on && !quiet;
  return <section className="film" aria-label="Introduction to Vayad" data-scene={scene.id} data-held={held || undefined} data-still={still || undefined} data-leaving={leaving || undefined} inert={leaving}>
    <div className="film-house" aria-hidden="true"/>
    <div className="film-top">
      <ol className="film-progress" aria-label={`Scene ${index + 1} of ${SCENES.length}`}>
        {SCENES.map((one, at) => <li key={one.id} data-seen={at < index || undefined} data-now={at === index || undefined}>
          {at === index && <i key={one.id} ref={bar} style={{'--take': `${one.seconds}s`} as CSSProperties} onAnimationEnd={next}/>}
        </li>)}
      </ol>
      <button type="button" className="film-skip" onClick={onEnd}>Skip</button>
    </div>
    <div className="film-view" {...press}><FilmStage scene={scene.id} from={before.id}/></div>
    {/* A screen reader hears each scene only when the person moves the film themselves and the narrator is quiet. */}
    <div className="film-copy" aria-live={(held || !moves) && !reading ? 'polite' : 'off'}>
      {SCENES.map(one => <div key={one.id} className="film-words" aria-hidden="true" data-gone={one === before && one !== scene || undefined}><Words of={one}/></div>)}
      <div key={'now-' + scene.id} className="film-words"><Words of={scene}/></div>
    </div>
    <div className="film-controls">
      <button type="button" className="film-round film-pause" aria-label={paused ? 'Play' : 'Pause'} onClick={paused ? play : pause}>{paused ? <PlaySoft size={22}/> : <PauseSoft size={22}/>}</button>
      <button type="button" className="film-round film-back" aria-label="Previous scene" disabled={index === 0} onClick={back}><Icon as={ChevronLeft} size={22}/></button>
      <button type="button" className="film-round film-sound" aria-label={sound.on ? 'Turn sound off' : 'Turn sound on'} onClick={listen}><Icon as={sound.on ? Volume2 : VolumeX} size={23}/></button>
      <button type="button" className="film-next" onClick={next}>{last ? 'Get started' : 'Next'}</button>
    </div>
  </section>;
}
