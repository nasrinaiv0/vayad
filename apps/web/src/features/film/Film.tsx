import {ChevronLeft} from 'lucide-react';
import {useEffect, type CSSProperties} from 'react';
import {Icon} from '../../components/ui/primitives';
import {PauseSoft, PlaySoft} from '../../components/ui/SoftIcons';
import {FilmStage} from './FilmStage';
import {SCENES, type Scene} from './scenes';
import {rememberFilm} from './seen';
import {useFilm} from './useFilm';
import './film.css';
import './leaf.css';

function Words({of: scene}: {of: Scene}) {
  return <><h1>{scene.title}</h1><p>{scene.premium && <span className="film-tag">Premium</span>}{scene.text}</p></>;
}

/** Vayad's introduction: five short scenes on a dark stage, played once for someone new. */
export default function Film({leaving, onEnd}: {leaving: boolean; onEnd: () => void}) {
  useEffect(rememberFilm, []);
  const {index, from, still, last, hold, next, back, press, toggle} = useFilm(onEnd);
  const scene = SCENES[index] ?? SCENES[0], before = SCENES[from] ?? SCENES[0];
  const held = hold !== 'none';
  return <section className="film" aria-label="Introduction to Vayad" data-scene={scene.id} data-held={held || undefined} data-still={still || undefined} data-leaving={leaving || undefined} inert={leaving}>
    <div className="film-house" aria-hidden="true"/>
    <div className="film-top">
      <ol className="film-progress" aria-label={`Scene ${index + 1} of ${SCENES.length}`}>
        {SCENES.map((one, at) => <li key={one.id} data-seen={at < index || undefined} data-now={at === index || undefined}>
          {at === index && <i key={one.id} style={{'--take': `${one.seconds}s`} as CSSProperties} onAnimationEnd={next}/>}
        </li>)}
      </ol>
      <button type="button" className="film-skip" onClick={onEnd}>Skip</button>
    </div>
    <div className="film-view" {...press}><FilmStage scene={scene.id} from={before.id}/></div>
    {/* A screen reader hears each scene only when the person moves the film themselves. */}
    <div className="film-copy" aria-live={held ? 'polite' : 'off'}>
      {SCENES.map(one => <div key={one.id} className="film-words" aria-hidden="true" data-gone={one === before && one !== scene || undefined}><Words of={one}/></div>)}
      <div key={'now-' + scene.id} className="film-words"><Words of={scene}/></div>
    </div>
    <div className="film-controls">
      <button type="button" className="film-round film-pause" aria-label={held ? 'Play' : 'Pause'} onClick={toggle}>{held ? <PlaySoft size={22}/> : <PauseSoft size={22}/>}</button>
      <button type="button" className="film-round film-back" aria-label="Previous scene" disabled={index === 0} onClick={back}><Icon as={ChevronLeft} size={22}/></button>
      <button type="button" className="film-next" onClick={next}>{last ? 'Get started' : 'Next'}</button>
    </div>
  </section>;
}
