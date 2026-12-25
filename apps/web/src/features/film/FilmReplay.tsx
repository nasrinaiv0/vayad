import {Clapperboard} from 'lucide-react';
import {useCallback, useRef, useState} from 'react';
import {Icon} from '../../components/ui/primitives';
import {FilmOverlay} from './FilmGate';

/** Plays the introduction again, then hands focus back to the button that started it. */
export function FilmReplay() {
  const button = useRef<HTMLButtonElement>(null);
  const [playing, setPlaying] = useState(false);
  const done = useCallback(() => { setPlaying(false); button.current?.focus({preventScroll: true}); }, []);
  return <>
    <button ref={button} type="button" className="button secondary" onClick={() => setPlaying(true)}><Icon as={Clapperboard} size={16}/> Watch the introduction</button>
    {playing && <FilmOverlay onDone={done}/>}
  </>;
}
