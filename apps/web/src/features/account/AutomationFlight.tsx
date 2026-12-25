import {useEffect, useRef} from 'react';
import {CalendarClock, FileText, Send, Users} from 'lucide-react';
import {Icon} from '../../components/ui/primitives';
import {useMediaQuery} from '../../lib/media';
import {usePreferences} from '../../lib/preferences';
import {fly, LEGS} from './flight';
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
  const playing = !reduced && !preferences.reduceMotion;
  const drawing = useRef<HTMLDivElement>(null);
  useEffect(() => playing && drawing.current ? fly(drawing.current) : undefined, [playing]);

  return <figure className="automation-flight">
    <figcaption>How automation works</figcaption>
    <div className="flight-stages" ref={drawing}>
      <div className="flight-course" aria-hidden="true">
        <svg className="flight-thread" viewBox="0 0 320 104" fill="none" strokeLinecap="round"><path d={LEGS.map(leg => leg.path).join('')}/></svg>
        {playing && [0, 1, 2, 3, 4].map(dot => <i key={dot} className="flight-dot"/>)}
        <div className="flight-paper">
          {/* The yellow underside and the gold fold lie a little lower than the wings, so a turn shows both. */}
          <svg viewBox="-20 -14 40 28"><path d="M16 2.6L-14 14L-6 4.4L-14-8L16 2.6Z" fill="#e5c83b"/><path d="M16 0L-5-1.45L-9 .6L-5 1.45Z" fill="#c49c1d"/></svg>
          <svg viewBox="-20 -14 40 28"><path d="M16 0L-13-11L-5-1.45Z" fill="#fff"/><path d="M16 0L-13 11L-5 1.45Z" fill="#e0e4ee"/></svg>
        </div>
      </div>
      <ol>
        {stops.map(({name, glyph}) => <li key={name}>
          <span><Icon as={glyph} size={19}/><b className="flight-lit" aria-hidden="true"><Icon as={glyph} size={19}/></b></span>{name}
        </li>)}
      </ol>
    </div>
  </figure>;
}
