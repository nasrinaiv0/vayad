import {useEffect, useRef, useState} from 'react';
import {CalendarClock, FileText, Pause, Play, Send, Users} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import type {createFlight} from './threeFlight';
import './automation-flight.css';

const stops = [
  {name: 'Schedule', glyph: CalendarClock},
  {name: 'Invoice template', glyph: FileText},
  {name: 'Client', glyph: Users},
  {name: 'Email preview', glyph: Send},
];

/** A product illustration only. Verification, email and scheduling never depend on the loop. */
export function AutomationFlight() {
  const [preferences] = usePreferences();
  const reduced = useMediaQuery('(prefers-reduced-motion: reduce)');
  const autoPlay = !(reduced || preferences.reduceMotion);
  const [playing, setPlaying] = useState(autoPlay);
  const [active, setActive] = useState(-1);
  const [failed, setFailed] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const flight = useRef<ReturnType<typeof createFlight> | null>(null);
  const requested = useRef(playing);
  useEffect(() => { setPlaying(autoPlay); }, [autoPlay]);
  useEffect(() => {
    requested.current = playing;
    flight.current?.setPlaying(playing);
  }, [playing]);
  useEffect(() => {
    let cancelled = false;
    void import('./threeFlight').then(({createFlight}) => {
      if (cancelled || !host.current) return;
      flight.current = createFlight(host.current, setActive);
      flight.current.setPlaying(requested.current);
    }).catch(() => { if (!cancelled) setFailed(true); });
    return () => {
      cancelled = true;
      flight.current?.destroy();
      flight.current = null;
    };
  }, []);

  return <figure className="automation-flight">
    <figcaption>
      <span>How automation works</span>
      {!failed && <button className="flight-toggle" type="button" aria-label={(playing ? 'Pause' : 'Play') + ' automation animation'}
        onClick={() => setPlaying(!playing)}>
        <Icon as={playing ? Pause : Play} size={15}/>
      </button>}
    </figcaption>
    <div className="flight-stages">
      {!failed && <div className="flight-course" ref={host} aria-hidden="true">
        <svg className="flight-thread" fill="none" strokeLinecap="round"><path/><path/></svg>
      </div>}
      <ol>
        {stops.map(({name,glyph},i) => <li key={name} data-active={i === active}><span><Icon as={glyph} size={19}/></span>{name}</li>)}
      </ol>
    </div>
  </figure>;
}
