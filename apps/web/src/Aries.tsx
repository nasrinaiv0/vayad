import {useEffect, useRef} from 'react';
import {usePreferences} from './lib/preferences';
import {mountMascot, type Motion} from '../../../src/mascot';

type Mascot = ReturnType<typeof mountMascot>;

/** The approved Aries rig. `motion` plays once each time it (or `replay`) changes; idle loops. */
export function Aries({motion = 'welcome', replay = 0, className = ''}: {motion?: Motion; replay?: number; className?: string}) {
  const [prefs] = usePreferences();
  const host = useRef<HTMLDivElement>(null);
  const mascot = useRef<Mascot | null>(null);
  useEffect(() => {
    if (!host.current) return undefined;
    const instance = mountMascot(host.current);
    mascot.current = instance;
    return () => { instance.dispose(); mascot.current = null; };
  }, []);
  useEffect(() => { mascot.current?.reduce(prefs.reduceMotion); }, [prefs.reduceMotion]);
  useEffect(() => { mascot.current?.play(motion); }, [motion, replay]);
  return <div ref={host} className={('aries ' + className).trim()}/>;
}
